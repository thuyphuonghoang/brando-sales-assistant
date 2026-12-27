import { z } from "zod";
import { parseScanResult } from "@/lib/scan";
import { laneOf, scopeCriteria } from "@/lib/scan-scope";
import type { ScanResult } from "@/lib/types";
import { HttpError, requireUser } from "@/server/auth";
import { adminDb } from "@/server/firebase-admin";
import { loadCatalog } from "@/server/google/sheets";
import { handle } from "@/server/http";
import { logActivity } from "@/server/mail";
import { loadRunningScan, saveScan } from "@/server/scan";

const Body = z.object({
  text: z.string().min(2).max(100_000),
  /** false = chỉ kiểm khuôn, chưa lưu (nút "Kiểm khối kết quả"). */
  save: z.boolean().optional().default(true),
});

// Dán khối JSON Claude trả về. Web kiểm khuôn rồi:
// - phần người chạy quét: gộp vào clients/{id}.scan, đóng yêu cầu, tab Research chấm lại Bộ chuẩn ngay;
// - phần website Claude tự quét: để ở clients/{id}.scanPending, yêu cầu sang "Chờ kiểm", chưa chấm điểm cho tới khi sale
//   bấm "Dùng số này" (/api/scan-queue/[rid]/review).
export const POST = handle(async (req: Request, ctx: RouteContext<"/api/scan-queue/[rid]/result">) => {
  const user = await requireUser();
  const { rid } = await ctx.params;
  const body = Body.parse(await req.json());
  const { request, client } = await loadRunningScan(user, rid);
  const criteria = scopeCriteria((await loadCatalog(request.serviceTeam)).criteria, request.scope);
  if (criteria.length === 0) throw new HttpError(503, "Chưa có tiêu chí của team này. Admin bấm “Đồng bộ lại” ở trang Quản trị.");

  const parsed = parseScanResult(body.text, criteria, client.name, request.scope);
  if (!parsed.ok) return Response.json({ error: "Khối kết quả chưa đúng khuôn", errors: parsed.errors }, { status: 400 });
  const counts = { values: Object.keys(parsed.result.values).length, unknown: Object.keys(parsed.result.unknown).length };
  if (!body.save) return { ok: true, saved: false, warnings: parsed.warnings, ...counts };

  const now = Date.now();
  const scan: ScanResult = { ...parsed.result, team: request.serviceTeam, requestId: rid, pastedAt: now, pastedBy: user.uid, pastedByName: user.displayName };
  const db = adminDb();
  const note = parsed.warnings.length ? parsed.warnings.join(" ") : null;
  const review = laneOf(request) === "auto";
  await db.runTransaction(async (tx) => {
    const ref = db.collection("scanQueue").doc(rid);
    // Đọc lại trong transaction: hai lượt chạy cùng dán một yêu cầu thì chỉ lượt đầu được lưu.
    if ((await tx.get(ref)).data()?.status !== "running") throw new HttpError(409, "Yêu cầu đã đổi trạng thái, tải lại trang");
    if (review) tx.update(db.collection("clients").doc(client.id), { [`scanPending.${rid}`]: scan, updatedAt: now });
    else await saveScan(tx, client.id, scan, request.scope);
    tx.update(ref, { status: review ? "review" : "done", finishedAt: now, note });
  });
  await logActivity(
    client.id,
    user.uid,
    user.displayName,
    `${review ? "Claude quét xong website, chờ kiểm" : "Dán kết quả Claude quét"}: ${counts.values} chỉ số, ${counts.unknown} mục không rõ`,
  );
  return { ok: true, saved: true, review, warnings: parsed.warnings, ...counts };
});
