import { z } from "zod";
import { HttpError, requireUser } from "@/server/auth";
import { adminDb } from "@/server/firebase-admin";
import { handle } from "@/server/http";

const Body = z.object({
  role: z.enum(["sales", "lead", "admin"]).optional(),
  teamId: z.string().min(1).max(60).optional(),
  serviceTeam: z.enum(["agency", "x"]).optional(),
  active: z.boolean().optional(),
  approved: z.boolean().optional(),
});

export const PATCH = handle(async (req: Request, ctx: RouteContext<"/api/admin/users/[uid]">) => {
  const me = await requireUser(["admin"]);
  const { uid } = await ctx.params;
  const body = Body.parse(await req.json());
  if (uid === me.uid && (body.approved === false || body.active === false || (body.role && body.role !== "admin"))) {
    throw new HttpError(400, "Không thể tự khoá, huỷ duyệt hoặc hạ quyền chính mình");
  }
  const patch: Record<string, unknown> = { ...body };
  if (body.approved !== undefined) {
    patch.approvedBy = body.approved ? me.uid : null;
    patch.approvedAt = body.approved ? Date.now() : null;
  }
  await adminDb().collection("users").doc(uid).update(patch);
  return { ok: true };
});
