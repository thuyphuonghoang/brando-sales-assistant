import { z } from "zod";
import { HttpError, requireUser } from "@/server/auth";
import { adminDb } from "@/server/firebase-admin";
import { handle } from "@/server/http";

const Body = z.object({ serviceTeam: z.enum(["agency", "x"]) });

// Sales tự chọn team (Agency / Team X) lần đầu sau khi đăng nhập. Đã chọn rồi thì chỉ admin đổi được (trang Quản trị).
export const POST = handle(async (req: Request) => {
  const user = await requireUser();
  const { serviceTeam } = Body.parse(await req.json());
  if (user.serviceTeam && user.serviceTeam !== serviceTeam && user.role !== "admin") {
    throw new HttpError(403, "Bạn đã chọn team. Nhờ admin đổi team ở trang Quản trị.");
  }
  await adminDb().collection("users").doc(user.uid).update({ serviceTeam });
  return { ok: true };
});
