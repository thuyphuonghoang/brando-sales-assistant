import { HttpError, requireUser } from "@/server/auth";
import { adminDb } from "@/server/firebase-admin";
import { handle } from "@/server/http";

// Khối gốc người chạy đã dán cho một yêu cầu quét (chỉ admin), để đối chiếu với số app đã lưu.
export const GET = handle(async (_req: Request, ctx: RouteContext<"/api/admin/flow/[cid]/[rid]">) => {
  await requireUser(["admin"]);
  const { cid, rid } = await ctx.params;
  const snap = await adminDb().collection("clients").doc(cid).collection("scanRuns").doc(rid).get();
  if (!snap.exists) throw new HttpError(404, "App không có khối gốc của lần quét này (chỉ lưu từ khi có trang Luồng dữ liệu)");
  return { raw: String(snap.data()?.raw ?? "") };
});
