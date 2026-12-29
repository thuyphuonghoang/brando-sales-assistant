import { z } from "zod";
import { requireUser } from "@/server/auth";
import { handle } from "@/server/http";
import { submitAgent } from "@/server/scan-agents";

const Body = z.union([
  z.object({ agent: z.string().min(1).max(30), text: z.string().min(2).max(40_000) }),
  z.object({ agent: z.string().min(1).max(30), fail: z.string().trim().min(3).max(1000) }),
]);

// Claude trên PC nộp kết quả của một sub agent ở trang /runner. App kiểm khuôn, lưu phần đó rồi trả luôn lệnh của các agent
// đang và sắp chạy; agent cuối xong thì gộp thành kết quả quét của khách.
export const POST = handle(async (req: Request, ctx: RouteContext<"/api/scan-queue/[rid]/agent">) => {
  const user = await requireUser();
  const { rid } = await ctx.params;
  const { agent, ...body } = Body.parse(await req.json());
  const r = await submitAgent(user, rid, agent, body);
  if ("errors" in r) return Response.json({ error: "Kết quả chưa đúng khuôn", errors: r.errors }, { status: 400 });
  return r;
});
