import { z } from "zod";
import { parseScanResult } from "@/lib/scan";
import { HttpError, requireUser } from "@/server/auth";
import { loadCatalog } from "@/server/google/sheets";
import { handle } from "@/server/http";
import { loadRunningScan, saveScan } from "@/server/scan";

const Body = z.object({
  text: z.string().min(2).max(100_000),
  /** false = chỉ kiểm khuôn, chưa lưu (nút "Kiểm khối kết quả"). */
  save: z.boolean().optional().default(true),
  /** true = Claude tự nộp cả khối một lượt, không qua từng agent: sale phải xác nhận đúng thương hiệu rồi mới dùng. */
  auto: z.boolean().optional().default(false),
});

// Người chạy dán khối JSON Claude trả về. Web kiểm khuôn; hợp lệ thì lưu vào clients/{id}.scan, đóng yêu cầu,
// và tab Research chấm lại Bộ chuẩn ngay (số Claude quét có nhãn "Claude quét", sales vẫn sửa được).
export const POST = handle(async (req: Request, ctx: RouteContext<"/api/scan-queue/[rid]/result">) => {
  const user = await requireUser();
  const { rid } = await ctx.params;
  const body = Body.parse(await req.json());
  const { request, client } = await loadRunningScan(user, rid);
  const { criteria } = await loadCatalog(request.serviceTeam);
  if (criteria.length === 0) throw new HttpError(503, "Chưa có tiêu chí của team này. Admin bấm “Đồng bộ lại” ở trang Quản trị.");

  const parsed = parseScanResult(body.text, criteria, client.name);
  if (!parsed.ok) return Response.json({ error: "Khối kết quả chưa đúng khuôn", errors: parsed.errors }, { status: 400 });
  const counts = { values: Object.keys(parsed.result.values).length, unknown: Object.keys(parsed.result.unknown).length };
  if (!body.save) return { ok: true, saved: false, warnings: parsed.warnings, ...counts };

  await saveScan(user, request, { result: parsed.result, warnings: parsed.warnings, raw: body.text, auto: body.auto });
  return { ok: true, saved: true, warnings: parsed.warnings, ...counts };
});
