import { buildScanPrompt } from "@/lib/scan";
import { requireUser } from "@/server/auth";
import { loadCatalog } from "@/server/google/sheets";
import { handle } from "@/server/http";
import { loadRunningScan, loadScanConfig } from "@/server/scan";

// Mẫu lệnh cho Claude in Chrome: tên, ngành, link các kênh và checklist tiêu chí của team sale gửi yêu cầu.
// Nền tảng đang tạm ngừng (config/scan) được dặn không mở.
export const GET = handle(async (_req: Request, ctx: RouteContext<"/api/scan-queue/[rid]/prompt">) => {
  const user = await requireUser();
  const { rid } = await ctx.params;
  const { request, client } = await loadRunningScan(user, rid);
  const [{ criteria }, config] = await Promise.all([loadCatalog(request.serviceTeam), loadScanConfig()]);
  return { prompt: buildScanPrompt(client, criteria, request.serviceTeam, config.pausedPlatforms), criteria: criteria.length, paused: config.pausedPlatforms };
});
