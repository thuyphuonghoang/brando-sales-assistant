import { z } from "zod";
import { loadClientFor, requireUser } from "@/server/auth";
import { handle } from "@/server/http";
import { enqueueScan } from "@/server/scan";

const Body = z.discriminatedUnion("kind", [
  z.object({ kind: z.literal("scan") }),
  z.object({ kind: z.literal("question"), question: z.string().trim().min(3).max(1000) }),
]);

// Sale gửi yêu cầu vào Hàng chờ: quét hiện trạng các kênh của khách, hoặc một câu hỏi thêm về khách.
// Claude trên PC công ty tự nhận theo nhịp ở trang /runner; người chạy vẫn làm tay được ở trang /queue.
export const POST = handle(async (req: Request, ctx: RouteContext<"/api/clients/[id]/scan">) => {
  const user = await requireUser();
  const { id } = await ctx.params;
  const client = await loadClientFor(user, id);
  const body = Body.parse(await req.json());
  return { id: await enqueueScan(user, client, body.kind === "question" ? body.question : undefined) };
});
