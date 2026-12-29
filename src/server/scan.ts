import "server-only";
import { FieldValue } from "firebase-admin/firestore";
import { RUNNER } from "@/lib/runner";
import { SCAN_PLATFORMS } from "@/lib/scan";
import { canRun, isOpen } from "@/lib/scan-queue";
import type { AppUser, Client, RunnerState, ScanConfig, ScanRequest, ScanResult } from "@/lib/types";
import { HttpError, loadClientTeam } from "./auth";
import { adminDb } from "./firebase-admin";
import { logActivity, sendMail } from "./mail";

/**
 * Yêu cầu quét đang chạy và hồ sơ khách của nó, cho người chạy cố định. Người chạy không cần là người phụ trách khách:
 * server chỉ đưa cho họ phần cần cho lệnh quét (tên, ngành, link) và nhận lại khối kết quả.
 */
export async function loadRunningScan(user: AppUser, rid: string): Promise<{ request: ScanRequest; client: Client }> {
  if (!canRun(user)) throw new HttpError(403, "Chỉ người chạy cố định hoặc admin làm được thao tác này");
  const db = adminDb();
  const snap = await db.collection("scanQueue").doc(rid).get();
  if (!snap.exists) throw new HttpError(404, "Không tìm thấy yêu cầu");
  const request = { ...(snap.data() as ScanRequest), id: snap.id };
  if (request.kind !== "scan") throw new HttpError(400, "Đây là câu hỏi thêm, không phải yêu cầu quét");
  if (request.status !== "running") throw new HttpError(409, "Bấm Nhận yêu cầu trước khi quét");
  const c = await db.collection("clients").doc(request.clientId).get();
  if (!c.exists) throw new HttpError(404, "Hồ sơ khách đã bị xoá");
  return { request, client: { ...(c.data() as Client), id: c.id } };
}

/** Đưa một yêu cầu vào Hàng chờ: quét các kênh, hoặc một câu hỏi thêm. Mỗi khách chỉ có một yêu cầu quét đang mở. */
export async function enqueueScan(user: AppUser, client: Client, question?: string): Promise<string> {
  const db = adminDb();
  if (!question) {
    const same = await db.collection("scanQueue").where("clientId", "==", client.id).get();
    const open = same.docs.map((d) => d.data() as ScanRequest).find((r) => r.kind === "scan" && isOpen(r));
    if (open) throw new HttpError(409, `Khách này đã có yêu cầu quét ${open.status === "running" ? "đang quét" : "đang chờ"}`);
  }
  const doc: Omit<ScanRequest, "id"> = {
    kind: question ? "question" : "scan",
    clientId: client.id,
    clientName: client.name,
    serviceTeam: await loadClientTeam(client, user),
    ...(question ? { question } : {}),
    status: "waiting",
    requestedBy: user.uid,
    requestedByName: user.displayName,
    createdAt: Date.now(),
    startedAt: null,
    finishedAt: null,
    runnerId: null,
    runnerName: null,
    note: null,
  };
  const ref = await db.collection("scanQueue").add(doc);
  await logActivity(client.id, user.uid, user.displayName, question ? "Gửi câu hỏi thêm vào Hàng chờ" : "Gửi yêu cầu quét các kênh vào Hàng chờ");
  return ref.id;
}

/** Ghi dấu vết Claude trên PC (config/runner) để trang của sale biết PC còn chạy. */
export async function saveRunnerState(patch: RunnerState): Promise<void> {
  await adminDb().collection("config").doc("runner").set(patch, { merge: true });
}

/** Công tắc của Hàng chờ quét. Chưa có document thì không nền tảng nào tạm ngừng. */
export async function loadScanConfig(): Promise<ScanConfig> {
  const snap = await adminDb().collection("config").doc("scan").get();
  const d = (snap.data() ?? {}) as Partial<ScanConfig>;
  return { ...d, pausedPlatforms: d.pausedPlatforms ?? [] };
}

/** Email của admin đang hoạt động: nơi nhận cảnh báo từ người chạy. */
export async function adminRecipients(): Promise<string[]> {
  const snap = await adminDb().collection("users").where("role", "==", "admin").get();
  return snap.docs
    .map((d) => d.data() as AppUser)
    .filter((u) => u.active && u.approved !== false && u.email)
    .map((u) => u.email);
}

/** Lưu kết quả quét vào hồ sơ khách và đóng yêu cầu. auto = Claude trên PC tự nộp, sale phải xác nhận rồi mới dùng. */
export async function saveScan(
  user: AppUser,
  request: ScanRequest,
  o: { result: Omit<ScanResult, "team" | "requestId" | "pastedAt" | "pastedBy" | "pastedByName">; warnings: string[]; raw: string; auto: boolean },
): Promise<void> {
  const now = Date.now();
  const by = { pastedAt: now, pastedBy: user.uid, pastedByName: user.displayName };
  const scan: ScanResult = { ...o.result, team: request.serviceTeam, requestId: request.id, ...by, auto: o.auto };
  const db = adminDb();
  const client = db.collection("clients").doc(request.clientId);
  const batch = db.batch();
  batch.update(client, { scan, updatedAt: now });
  batch.update(db.collection("scanQueue").doc(request.id), { status: "done", finishedAt: now, note: o.warnings.length ? o.warnings.join(" ") : null });
  // Khối gốc Claude trả về, chỉ admin xem (qua /api/admin/flow/...), để đối chiếu với số đã lưu.
  batch.set(client.collection("scanRuns").doc(request.id), { raw: o.raw, ...by });
  await batch.commit();
  if (o.auto) await saveRunnerState({ lastDoneAt: now, nextCheckAt: now + RUNNER.afterDoneMs });
  await logActivity(
    request.clientId,
    user.uid,
    user.displayName,
    `${o.auto ? "Claude trên PC nộp kết quả" : "Dán kết quả Claude quét"}: ${Object.keys(scan.values).length} chỉ số, ${Object.keys(scan.unknown).length} mục không rõ`,
  );
}

/** Báo admin sắp chạm giới hạn, hoặc một nền tảng chặn. Rủi ro kèm nền tảng thì tạm ngừng nền tảng đó tới khi admin bật lại. */
export async function raiseAlert(user: AppUser, body: { kind: "limit" | "risk"; platform?: string; note: string }): Promise<{ paused: boolean; mailed: number }> {
  const label = SCAN_PLATFORMS.find((p) => p.key === body.platform)?.label;
  const pause = body.kind === "risk" && !!body.platform;

  if (pause) {
    await adminDb().collection("config").doc("scan").set(
      { pausedPlatforms: FieldValue.arrayUnion(body.platform), updatedAt: Date.now(), updatedBy: user.uid },
      { merge: true },
    );
  }
  await adminDb().collection("scanAlerts").add({ ...body, by: user.uid, byName: user.displayName, paused: pause, at: Date.now() });

  const subject = body.kind === "limit" ? "Claude trên PC quét sắp chạm giới hạn dùng" : `Rủi ro khi quét${label ? `: ${label}` : ""}`;
  const lines = [
    `${user.displayName} báo từ Hàng chờ quét lúc ${new Date().toLocaleString("vi-VN", { timeZone: "Asia/Ho_Chi_Minh" })}.`,
    body.kind === "limit"
      ? "Tài khoản Claude của người chạy sắp chạm giới hạn dùng. Các yêu cầu sau có thể phải chờ tới khi giới hạn mở lại."
      : `${label ? `${label} đã được tạm ngừng cho mọi yêu cầu sau. ` : ""}Kiểm tra tài khoản quét trên PC trước khi bật lại ở trang Quản trị.`,
    ...(body.note ? [`Ghi chú: ${body.note}`] : []),
  ];
  const to = await adminRecipients();
  await sendMail(to, subject, lines, pause ? "/admin" : "/queue");
  return { paused: pause, mailed: to.length };
}
