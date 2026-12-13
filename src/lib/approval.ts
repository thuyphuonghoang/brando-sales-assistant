import { isApproved, type AppUser } from "./types";

/**
 * Trưởng nhóm được duyệt / từ chối một tài khoản khi tài khoản đó đang chờ duyệt (còn hoạt động, chưa duyệt),
 * không phải admin, và cùng team dịch vụ với trưởng nhóm (tài khoản chưa chọn team thì trưởng nhóm nào cũng duyệt được).
 * Admin duyệt được mọi tài khoản.
 */
export function canLeadReview(
  lead: Pick<AppUser, "role" | "serviceTeam">,
  target: Pick<AppUser, "role" | "active" | "approved" | "serviceTeam">,
): boolean {
  if (lead.role === "admin") return true;
  if (lead.role !== "lead") return false;
  if (!target.active || isApproved(target) || target.role === "admin") return false;
  return !target.serviceTeam || !lead.serviceTeam || target.serviceTeam === lead.serviceTeam;
}
