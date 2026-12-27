import "server-only";
import { canRun, isOpen } from "@/lib/scan-queue";
import type { AppUser, Client, RunnerState, ScanConfig, ScanRequest } from "@/lib/types";
import { HttpError, loadClientTeam } from "./auth";
import { adminDb } from "./firebase-admin";
import { logActivity } from "./mail";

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
