// Hàng chờ quét: thứ tự và quyền thao tác. Thuần logic, dùng chung server + client.
// Một người chạy cố định làm lần lượt từng yêu cầu theo thời gian gửi (cũ trước).
import type { AppUser, ScanRequest, ScanStatus } from "./types";

export const OPEN_STATUSES: ScanStatus[] = ["waiting", "running"];

export function isOpen(r: Pick<ScanRequest, "status">): boolean {
  return OPEN_STATUSES.includes(r.status);
}

/** Yêu cầu đang mở, đang quét lên đầu, sau đó theo thời gian gửi. */
export function queueOrder<T extends Pick<ScanRequest, "status" | "createdAt">>(rs: T[]): T[] {
  return rs
    .filter(isOpen)
    .sort((a, b) => (a.status === b.status ? a.createdAt - b.createdAt : a.status === "running" ? -1 : 1));
}

/** Mốc có tiến triển gần nhất của yêu cầu đang quét: agent vừa giao hoặc vừa nộp, không có thì lúc nhận. */
export function lastProgress(r: Pick<ScanRequest, "startedAt" | "progressAt">): number | null {
  return r.progressAt ?? r.startedAt ?? null;
}

/** Số thứ tự trong hàng chờ, tính từ 1 (đang quét = 1). null khi yêu cầu không còn trong hàng. */
export function positionOf<T extends Pick<ScanRequest, "id" | "status" | "createdAt">>(rs: T[], id: string): number | null {
  const i = queueOrder(rs).findIndex((r) => r.id === id);
  return i < 0 ? null : i + 1;
}

/** Người chạy cố định hoặc admin được nhận, trả lời, báo lỗi yêu cầu. */
export function canRun(u: Pick<AppUser, "role" | "runner">): boolean {
  return u.role === "admin" || u.runner === true;
}

/** Người gửi hoặc admin được huỷ yêu cầu còn chờ. */
export function canCancel(u: Pick<AppUser, "uid" | "role">, r: Pick<ScanRequest, "requestedBy" | "status">): boolean {
  return r.status === "waiting" && (u.role === "admin" || u.uid === r.requestedBy);
}

/** Chuyển trạng thái hợp lệ. Chỉ một yêu cầu được "đang quét" tại một thời điểm (kiểm ở server). */
export function canMove(from: ScanStatus, to: ScanStatus): boolean {
  const next: Record<ScanStatus, ScanStatus[]> = {
    waiting: ["running", "cancelled"],
    running: ["done", "failed", "waiting"],
    done: [],
    failed: ["waiting"],
    cancelled: [],
  };
  return next[from].includes(to);
}
