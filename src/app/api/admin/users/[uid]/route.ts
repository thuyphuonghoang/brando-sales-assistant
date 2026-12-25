import { z } from "zod";
import { HttpError, requireUser } from "@/server/auth";
import { adminDb } from "@/server/firebase-admin";
import { handle } from "@/server/http";
import { canLeadReview } from "@/lib/approval";
import type { AppUser } from "@/lib/types";

const Body = z.object({
  role: z.enum(["sales", "lead", "admin"]).optional(),
  teamId: z.string().min(1).max(60).optional(),
  serviceTeam: z.enum(["agency", "x"]).optional(),
  active: z.boolean().optional(),
  approved: z.boolean().optional(),
  /** Người chạy cố định của Hàng chờ quét. */
  runner: z.boolean().optional(),
});

// Admin: đổi vai trò, nhóm, team, khoá / duyệt bất kỳ tài khoản nào.
// Trưởng nhóm: chỉ duyệt hoặc từ chối tài khoản đang chờ duyệt của team mình (góp ý Team X: duyệt qua người quản lý
// trực tiếp thay vì chờ một người duyệt chung). Tài khoản trưởng nhóm duyệt được đưa vào nhóm và team của trưởng nhóm.
export const PATCH = handle(async (req: Request, ctx: RouteContext<"/api/admin/users/[uid]">) => {
  const me = await requireUser(["admin", "lead"]);
  const { uid } = await ctx.params;
  const body = Body.parse(await req.json());
  if (uid === me.uid && (body.approved === false || body.active === false || (body.role && body.role !== me.role))) {
    throw new HttpError(400, "Không thể tự khoá, huỷ duyệt hoặc đổi quyền chính mình");
  }
  const ref = adminDb().collection("users").doc(uid);

  if (me.role === "lead") {
    const keys = Object.keys(body);
    const approve = keys.length === 2 && body.approved === true && body.active === true;
    const reject = keys.length === 1 && body.active === false;
    if (!approve && !reject) throw new HttpError(403, "Trưởng nhóm chỉ được duyệt hoặc từ chối tài khoản đang chờ duyệt");
    const snap = await ref.get();
    if (!snap.exists) throw new HttpError(404, "Không tìm thấy tài khoản");
    const target = snap.data() as AppUser;
    if (!canLeadReview(me, target)) {
      throw new HttpError(403, "Tài khoản này không chờ duyệt hoặc không thuộc team của bạn");
    }
    const patch: Record<string, unknown> = approve
      ? {
          approved: true,
          active: true,
          approvedBy: me.uid,
          approvedAt: Date.now(),
          teamId: me.teamId,
          ...(target.serviceTeam || !me.serviceTeam ? {} : { serviceTeam: me.serviceTeam }),
        }
      : { active: false };
    await ref.update(patch);
    return { ok: true };
  }

  const patch: Record<string, unknown> = { ...body };
  if (body.approved !== undefined) {
    patch.approvedBy = body.approved ? me.uid : null;
    patch.approvedAt = body.approved ? Date.now() : null;
  }
  await ref.update(patch);
  return { ok: true };
});
