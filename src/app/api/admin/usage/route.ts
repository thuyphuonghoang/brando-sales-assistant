import { PAID_SERVICES } from "@/lib/usage";
import { requireUser } from "@/server/auth";
import { handle } from "@/server/http";
import { usageStatus } from "@/server/usage";

/** Lượt miễn phí đã dùng của các dịch vụ gắn thẻ (chỉ admin). */
export const GET = handle(async () => {
  await requireUser(["admin"]);
  return { items: await Promise.all(PAID_SERVICES.map((s) => usageStatus(s.id))) };
});
