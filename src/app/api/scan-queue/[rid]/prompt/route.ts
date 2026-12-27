import { buildScanPrompt } from "@/lib/scan";
import { scanCriteria } from "@/lib/scan-guide";
import { requireUser } from "@/server/auth";
import { loadCatalog } from "@/server/google/sheets";
import { adminDb } from "@/server/firebase-admin";
import { handle } from "@/server/http";
import { logActivity } from "@/server/mail";
import { loadRunningScan, loadScanConfig } from "@/server/scan";

// Mẫu lệnh cho Claude in Chrome: tên, ngành, link các kênh và checklist tiêu chí của team sale gửi yêu cầu.
// Nền tảng đang tạm ngừng (config/scan) được dặn không mở. Ghi lại lúc lấy lệnh để admin theo dõi ở trang Luồng dữ liệu.
export const POST = handle(async (_req: Request, ctx: RouteContext<"/api/scan-queue/[rid]/prompt">) => {
  const user = await requireUser();
  const { rid } = await ctx.params;
  const { request, client } = await loadRunningScan(user, rid);
  const [{ criteria }, config] = await Promise.all([loadCatalog(request.serviceTeam), loadScanConfig()]);
  await adminDb().collection("scanQueue").doc(rid).update({ promptCopiedAt: Date.now(), promptPaused: config.pausedPlatforms });
  await logActivity(client.id, user.uid, user.displayName, "Sao chép lệnh quét cho Claude");
  return { prompt: buildScanPrompt(client, criteria, request.serviceTeam, config.pausedPlatforms), criteria: scanCriteria(criteria).length, paused: config.pausedPlatforms };
});
