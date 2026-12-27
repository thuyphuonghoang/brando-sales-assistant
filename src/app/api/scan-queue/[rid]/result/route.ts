import { z } from "zod";
import { RUNNER } from "@/lib/runner";
import { parseScanResult } from "@/lib/scan";
import type { ScanResult } from "@/lib/types";
import { HttpError, requireUser } from "@/server/auth";
import { adminDb } from "@/server/firebase-admin";
import { loadCatalog } from "@/server/google/sheets";
import { handle } from "@/server/http";
import { logActivity } from "@/server/mail";
import { loadRunningScan, saveRunnerState } from "@/server/scan";

const Body = z.object({
  text: z.string().min(2).max(100_000),
  /** false = chỉ kiểm khuôn, chưa lưu (nút "Kiểm khối kết quả"). */
  save: z.boolean().optional().default(true),
  /** true = Claude trên PC tự nộp ở trang /runner: sale phải xác nhận đúng thương hiệu rồi mới dùng. */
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

  const now = Date.now();
  const scan: ScanResult = { ...parsed.result, team: request.serviceTeam, requestId: rid, pastedAt: now, pastedBy: user.uid, pastedByName: user.displayName, auto: body.auto };
  const db = adminDb();
  const batch = db.batch();
  batch.update(db.collection("clients").doc(client.id), { scan, updatedAt: now });
  batch.update(db.collection("scanQueue").doc(rid), { status: "done", finishedAt: now, note: parsed.warnings.length ? parsed.warnings.join(" ") : null });
  // Khối gốc người chạy dán, chỉ admin xem (qua /api/admin/flow/...), để đối chiếu với số đã lưu.
  batch.set(db.collection("clients").doc(client.id).collection("scanRuns").doc(rid), {
    raw: body.text,
    pastedAt: now,
    pastedBy: user.uid,
    pastedByName: user.displayName,
  });
  await batch.commit();
  if (body.auto) await saveRunnerState({ lastDoneAt: now, nextCheckAt: now + RUNNER.afterDoneMs });
  await logActivity(client.id, user.uid, user.displayName, `${body.auto ? "Claude trên PC nộp kết quả" : "Dán kết quả Claude quét"}: ${counts.values} chỉ số, ${counts.unknown} mục không rõ`);
  return { ok: true, saved: true, warnings: parsed.warnings, ...counts };
});
