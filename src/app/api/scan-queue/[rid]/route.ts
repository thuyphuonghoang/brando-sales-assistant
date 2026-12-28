import { z } from "zod";
import { RUNNER } from "@/lib/runner";
import { canCancel, canMove, canRun } from "@/lib/scan-queue";
import type { ScanRequest, ScanStatus } from "@/lib/types";
import { HttpError, requireUser } from "@/server/auth";
import { adminDb } from "@/server/firebase-admin";
import { handle } from "@/server/http";
import { logActivity } from "@/server/mail";
import { saveRunnerState } from "@/server/scan";

const Body = z.discriminatedUnion("action", [
  z.object({ action: z.literal("start") }),
  z.object({ action: z.literal("cancel") }),
  z.object({ action: z.literal("requeue") }),
  z.object({ action: z.literal("fail"), note: z.string().trim().min(3).max(1000), auto: z.boolean().optional() }),
  z.object({ action: z.literal("answer"), answer: z.string().trim().min(1).max(4000), auto: z.boolean().optional() }),
]);

const TARGET: Record<z.infer<typeof Body>["action"], ScanStatus> = {
  start: "running",
  cancel: "cancelled",
  requeue: "waiting",
  fail: "failed",
  answer: "done",
};

// Thao tác trên một yêu cầu của Hàng chờ. Người chạy cố định (hoặc admin): nhận, trả lời câu hỏi, báo không quét được,
// đưa lại vào hàng. Người gửi (hoặc admin): huỷ yêu cầu còn chờ. Kết quả quét được dán ở /api/scan-queue/[rid]/result.
export const POST = handle(async (req: Request, ctx: RouteContext<"/api/scan-queue/[rid]">) => {
  const user = await requireUser();
  const { rid } = await ctx.params;
  const body = Body.parse(await req.json());
  const db = adminDb();
  const ref = db.collection("scanQueue").doc(rid);

  const r = await db.runTransaction(async (tx) => {
    const snap = await tx.get(ref);
    if (!snap.exists) throw new HttpError(404, "Không tìm thấy yêu cầu");
    const r = { ...(snap.data() as ScanRequest), id: snap.id };
    const to = TARGET[body.action];

    if (body.action === "cancel") {
      if (!canCancel(user, r)) throw new HttpError(403, "Chỉ người gửi hoặc admin huỷ được yêu cầu còn chờ");
    } else if (!canRun(user)) {
      throw new HttpError(403, "Chỉ người chạy cố định hoặc admin làm được thao tác này");
    }
    if (!canMove(r.status, to)) throw new HttpError(409, "Yêu cầu đã đổi trạng thái, tải lại trang");
    if (body.action === "answer" && r.kind !== "question") throw new HttpError(400, "Yêu cầu quét được đóng bằng cách dán khối kết quả");

    if (body.action === "start") {
      // Một người chạy, một PC: chỉ quét một yêu cầu tại một thời điểm.
      const running = await tx.get(db.collection("scanQueue").where("status", "==", "running").limit(1));
      const other = running.docs.find((d) => d.id !== rid);
      if (other) throw new HttpError(409, `Đang quét "${(other.data() as ScanRequest).clientName}". Làm xong yêu cầu đó rồi nhận tiếp.`);
    }

    const now = Date.now();
    const patch: Record<string, unknown> = { status: to };
    if (body.action === "start") Object.assign(patch, { startedAt: now, runnerId: user.uid, runnerName: user.displayName, note: null, promptCopiedAt: null, promptPaused: null, agents: null, progressAt: null });
    if (body.action === "requeue") Object.assign(patch, { startedAt: null, runnerId: null, runnerName: null, promptCopiedAt: null, promptPaused: null, agents: null, progressAt: null });
    if (body.action === "fail") Object.assign(patch, { finishedAt: now, note: body.note });
    if (body.action === "answer") Object.assign(patch, { finishedAt: now, answer: body.answer });
    if (body.action === "cancel") Object.assign(patch, { finishedAt: now });
    tx.update(ref, patch);
    return r;
  });

  // Claude trên PC xong một yêu cầu: 1 phút sau xem Hàng chờ tiếp.
  if ("auto" in body && body.auto) await saveRunnerState({ lastDoneAt: Date.now(), nextCheckAt: Date.now() + RUNNER.afterDoneMs });

  const what: Record<string, string> = {
    start: "Người chạy bắt đầu quét",
    cancel: "Huỷ yêu cầu trong Hàng chờ",
    requeue: "Đưa yêu cầu về lại Hàng chờ",
    fail: "Người chạy báo không quét được",
    answer: "Người chạy trả lời câu hỏi thêm",
  };
  await logActivity(r.clientId, user.uid, user.displayName, what[body.action]);
  return { ok: true };
});
