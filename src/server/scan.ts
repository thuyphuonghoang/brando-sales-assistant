import "server-only";
import type { Transaction } from "firebase-admin/firestore";
import { canRun } from "@/lib/scan-queue";
import { mergeScan } from "@/lib/scan-scope";
import type { AppUser, Client, ScanConfig, ScanPart, ScanRequest, ScanResult, ScanScope } from "@/lib/types";
import { HttpError } from "./auth";
import { adminDb } from "./firebase-admin";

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

/** Gộp kết quả một phần vào clients/{id}.scan. Đọc trước, ghi sau: gọi trước mọi lệnh ghi khác trong transaction. */
export async function saveScan(
  tx: Transaction,
  clientId: string,
  next: ScanResult,
  scope: ScanScope | null | undefined,
  checked?: Pick<ScanPart, "checkedAt" | "checkedByName">,
  extra: Record<string, unknown> = {},
): Promise<void> {
  const ref = adminDb().collection("clients").doc(clientId);
  const snap = await tx.get(ref);
  if (!snap.exists) throw new HttpError(404, "Hồ sơ khách đã bị xoá");
  tx.update(ref, { scan: mergeScan((snap.data() as Client).scan, next, scope, checked), updatedAt: Date.now(), ...extra });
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
