import { buildScanPrompt } from "@/lib/scan";
import { requireUser } from "@/server/auth";
import { loadCatalog } from "@/server/google/sheets";
import { handle } from "@/server/http";
import { loadRunningScan } from "@/server/scan";

// Mẫu lệnh cho Claude in Chrome: tên, ngành, link các kênh và checklist tiêu chí của team sale gửi yêu cầu.
export const GET = handle(async (_req: Request, ctx: RouteContext<"/api/scan-queue/[rid]/prompt">) => {
  const user = await requireUser();
  const { rid } = await ctx.params;
  const { request, client } = await loadRunningScan(user, rid);
  const { criteria } = await loadCatalog(request.serviceTeam);
  return { prompt: buildScanPrompt(client, criteria, request.serviceTeam), criteria: criteria.length };
});
