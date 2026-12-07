import { z } from "zod";
import { getSessionUser, HttpError } from "@/server/auth";
import { adminDb } from "@/server/firebase-admin";
import { handle } from "@/server/http";

const Body = z.object({ serviceTeam: z.enum(["agency", "x"]) });

// Sales tự chọn team (Agency / Team X) ngay sau lần đăng nhập đầu, kể cả khi đang chờ duyệt (chỉ ghi team của chính mình).
// Đã chọn rồi thì chỉ admin đổi được (trang Quản trị).
export const POST = handle(async (req: Request) => {
  const user = await getSessionUser();
  if (!user) throw new HttpError(401, "Chưa đăng nhập hoặc phiên đã hết hạn");
  if (!user.active) throw new HttpError(403, "Tài khoản đã bị khoá");
  const { serviceTeam } = Body.parse(await req.json());
  if (user.serviceTeam && user.serviceTeam !== serviceTeam && user.role !== "admin") {
    throw new HttpError(403, "Bạn đã chọn team. Nhờ admin đổi team ở trang Quản trị.");
  }
  await adminDb().collection("users").doc(user.uid).update({ serviceTeam });
  return { ok: true };
});
