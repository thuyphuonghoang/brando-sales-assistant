import { buildQuestionPrompt, RUNNER } from "@/lib/runner";
import { canRun, lastProgress, queueOrder } from "@/lib/scan-queue";
import type { Client, ScanRequest } from "@/lib/types";
import { HttpError, requireUser } from "@/server/auth";
import { adminDb } from "@/server/firebase-admin";
import { handle } from "@/server/http";
import { logActivity } from "@/server/mail";
import { loadScanConfig, saveRunnerState } from "@/server/scan";
import { handOut, type AgentDone, type AgentJob } from "@/server/scan-agents";

export type RunnerCheck =
  | { state: "idle" | "paused" | "busy"; nextCheckAt: number }
  | { state: "job"; request: Pick<ScanRequest, "id" | "kind" | "clientName">; agents?: undefined; prompt: string }
  | AgentJob
  | AgentDone;

// Claude trên PC bấm "Xem Hàng chờ" ở trang /runner. Một lần gọi vừa ghi dấu "PC còn chạy", vừa nhận yêu cầu cũ nhất.
// Yêu cầu quét được giao theo từng agent (src/lib/scan-agents.ts), câu hỏi thêm thì giao một lệnh.
// Đang làm dở (trang bị tải lại) thì trả lại đúng yêu cầu đó; quá 2 giờ không có tiến triển thì đóng là không quét được để hàng chờ đi tiếp.
export const POST = handle(async (): Promise<RunnerCheck> => {
  const user = await requireUser();
  if (!canRun(user)) throw new HttpError(403, "Chỉ tài khoản người chạy hoặc admin dùng được trang này");
  const db = adminDb();
  const col = db.collection("scanQueue");
  const config = await loadScanConfig();
  const now = Date.now();
  const rest = async (state: "idle" | "paused" | "busy") => {
    const nextCheckAt = now + RUNNER.idleMs;
    await saveRunnerState({ lastCheckAt: now, nextCheckAt });
    return { state, nextCheckAt };
  };
  if (config.runnerPaused) return rest("paused");

  const picked = await db.runTransaction(async (tx) => {
    const snap = await tx.get(col.where("status", "in", ["waiting", "running"]));
    const open = queueOrder(snap.docs.map((d) => ({ ...(d.data() as ScanRequest), id: d.id })));
    const running = open.find((r) => r.status === "running");
    const stuck = !!running && now - (lastProgress(running) ?? now) > RUNNER.stuckMs;
    const mine = running?.runnerId === user.uid;
    // PC vừa bật lại sau khi dừng lâu: làm tiếp các agent còn thiếu, không bỏ số các agent trước đã đọc.
    if (running && (!stuck || (mine && running.agents?.length))) return mine ? { r: running, fresh: false } : "busy";
    if (running) tx.update(col.doc(running.id), { status: "failed", finishedAt: now, note: "Quá 2 giờ chưa có kết quả, PC có thể đã dừng giữa chừng" });
    const next = open.find((r) => r.status === "waiting");
    if (!next) return null;
    tx.update(col.doc(next.id), {
      status: "running",
      startedAt: now,
      runnerId: user.uid,
      runnerName: user.displayName,
      note: null,
      promptCopiedAt: now,
      promptPaused: config.pausedPlatforms,
      agents: null,
      progressAt: now,
    });
    return { r: next, fresh: true };
  });
  if (picked === "busy") return rest("busy");
  if (!picked) return rest("idle");

  const { r, fresh } = picked;
  const c = await db.collection("clients").doc(r.clientId).get();
  if (!c.exists) {
    await col.doc(r.id).update({ status: "failed", finishedAt: now, note: "Hồ sơ khách đã bị xoá" });
    return rest("idle");
  }
  const client = { ...(c.data() as Client), id: c.id };
  await saveRunnerState({ lastCheckAt: now });
  if (fresh) await logActivity(client.id, user.uid, user.displayName, "Claude trên PC nhận yêu cầu");
  if (r.kind === "scan") return handOut(user, r.id, true);
  const prompt = buildQuestionPrompt(client, r, config.pausedPlatforms);
  return { state: "job", request: { id: r.id, kind: r.kind, clientName: r.clientName }, prompt };
});
