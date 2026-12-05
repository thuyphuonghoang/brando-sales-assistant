import { handle } from "@/server/http";
import { logActivity } from "@/server/mail";
import { fileResponse, loadQuoteFor } from "@/server/quote-load";
import { renderQuoteXlsx } from "@/server/quote-xlsx";

// Tải báo giá dạng Excel (.xlsx) theo nhận diện BRANDO để gửi khách.
export const GET = handle(async (_req: Request, ctx: RouteContext<"/api/clients/[id]/quotes/[qid]/xlsx">) => {
  const { id, qid } = await ctx.params;
  const { user, client, q } = await loadQuoteFor(id, qid);
  const body = await renderQuoteXlsx(q);
  await logActivity(id, user.uid, user.displayName, `Tải Excel báo giá v${q.version} cho ${client.name}`);
  return fileResponse(body, q, "xlsx");
});
