import "server-only";
import { RUNNER } from "@/lib/runner";
import {
  agentLabel, criteriaFor, discoverPrompt, emptyPart, MAX_TRIES, mergeParts, nextReady, parseAgentResult, pausesWhenBlocked, planAgents, platformPrompt, skipReason, summaryPrompt,
  type AgentKey, type ScanPart, type ScanParts,
} from "@/lib/scan-agents";
import type { ScanPlatform } from "@/lib/scan";
import { evaluateCriteria } from "@/lib/standard";
import type { AppUser, Client, Criterion, ScanAgent, ScanRequest, ScanResult } from "@/lib/types";
import { HttpError } from "./auth";
import { adminDb } from "./firebase-admin";
import { loadCatalog } from "./google/sheets";
import { logActivity } from "./mail";
import { loadRunningScan, loadScanConfig, raiseAlert, saveRunnerState, saveScan } from "./scan";

export type AgentJob = {
  state: "job";
  request: Pick<ScanRequest, "id" | "kind" | "clientName">;
  /** Các agent đang được giao; có nhiều agent thì chạy cùng lúc. */
  agents: { key: string; label: string; prompt: string }[];
  finished: number;
  total: number;
};
/** Mọi agent đã xong. error = không agent nào đọc được số nên yêu cầu bị đóng là không quét được. */
export type AgentDone = { state: "done"; clientName: string; error?: string };

const runRef = (r: ScanRequest) => adminDb().collection("clients").doc(r.clientId).collection("scanRuns").doc(r.id);
const partsOf = (snap: FirebaseFirestore.DocumentSnapshot) => (snap.data()?.parts ?? {}) as ScanParts;

async function criteriaOf(request: ScanRequest): Promise<Criterion[]> {
  const { criteria } = await loadCatalog(request.serviceTeam);
  if (!criteria.length) throw new HttpError(503, "Chưa có tiêu chí của team này. Admin bấm “Đồng bộ lại” ở trang Quản trị.");
  return criteria;
}

/**
 * Giao mọi agent được phép chạy lúc này và trả lại lệnh của cả các agent đang chạy; hết agent thì gộp kết quả và đóng yêu cầu.
 * resume = mở lại từ Hàng chờ: agent đang chạy coi như bị bỏ dở và được giao lại, tính thêm một lần.
 */
export async function handOut(user: AppUser, rid: string, resume: boolean): Promise<AgentJob | AgentDone> {
  const { request, client } = await loadRunningScan(user, rid);
  const [criteria, config] = await Promise.all([criteriaOf(request), loadScanConfig()]);
  const paused = config.pausedPlatforms;
  const db = adminDb();
  const ref = db.collection("scanQueue").doc(rid);
  const now = Date.now();

  const { agents, parts } = await db.runTransaction(async (tx) => {
    const [snap, run] = [await tx.get(ref), await tx.get(runRef(request))];
    const r = snap.data() as ScanRequest;
    if (r.status !== "running") throw new HttpError(409, "Yêu cầu đã đổi trạng thái, xem lại Hàng chờ");
    const agents: ScanAgent[] = r.agents ?? planAgents(criteria);
    const parts: ScanParts = r.agents ? partsOf(run) : {};
    const close = (a: ScanAgent, state: "failed" | "skipped", note: string) => {
      Object.assign(a, { state, note, finishedAt: now });
      const part = emptyPart(a.key, criteria, note);
      parts[a.key] = state === "failed" ? { ...part, warnings: [`Agent ${agentLabel(a.key)}: ${note}.`] } : part;
    };
    for (const a of resume ? agents.filter((x) => x.state === "running") : []) {
      if ((a.tries ?? 0) >= MAX_TRIES) close(a, "failed", `Đã giao ${MAX_TRIES} lần mà không có kết quả`);
      else a.tries = (a.tries ?? 0) + 1;
    }
    for (let key = nextReady(agents, config.oneByOne); key; key = nextReady(agents, config.oneByOne)) {
      const a = agents.find((x) => x.key === key)!;
      const skip =
        key === "summary"
          ? Object.keys(mergeParts(parts).values).length ? null : "Chưa có số nào để nhận định"
          : key === "discover" ? null : skipReason(key, client, parts.discover?.channels ?? null, paused);
      if (skip) close(a, "skipped", skip);
      else Object.assign(a, { state: "running", startedAt: now, tries: 1 });
    }
    tx.update(ref, { agents, progressAt: now });
    tx.set(runRef(request), { parts });
    return { agents, parts };
  });

  const running = agents.filter((a) => a.state === "running");
  if (!running.length) return finish(user, request, client, agents, parts);
  const found = parts.discover?.channels ?? null;
  const promptOf = (key: AgentKey) =>
    key === "discover"
      ? discoverPrompt(client, request.serviceTeam, paused)
      : key === "summary"
        ? summaryPrompt(client, request.serviceTeam, evaluateCriteria(criteria, { ...client, scan: draft(parts, request) }), parts)
        : platformPrompt(key as ScanPlatform, client, criteria, request.serviceTeam, found, paused);
  await saveRunnerState({ lastCheckAt: now });
  return {
    state: "job",
    request: { id: rid, kind: request.kind, clientName: request.clientName },
    agents: running.map((a) => ({ key: a.key, label: agentLabel(a.key), prompt: promptOf(a.key as AgentKey) })),
    finished: agents.filter((a) => a.state !== "running" && a.state !== "waiting").length,
    total: agents.length,
  };
}

function draft(parts: ScanParts, request: ScanRequest): ScanResult {
  const m = mergeParts(parts);
  const { values, unknown, summary, problems, needsConfirm } = m;
  return { values, unknown, summary, problems, needsConfirm, team: request.serviceTeam, requestId: request.id, pastedAt: 0, pastedBy: "", pastedByName: "" };
}

async function finish(user: AppUser, request: ScanRequest, client: Client, agents: ScanAgent[], parts: ScanParts): Promise<AgentDone> {
  const { warnings, raw, ...result } = mergeParts(parts);
  if (!Object.keys(result.values).length) {
    // Không ghi đè kết quả quét lần trước bằng một kết quả trống.
    const why = agents.filter((a) => a.note && a.key !== "summary").map((a) => `${agentLabel(a.key)}: ${a.note}`);
    const error = `Không agent nào đọc được số. ${why.join(". ")}`.trim();
    const now = Date.now();
    await adminDb().collection("scanQueue").doc(request.id).update({ status: "failed", finishedAt: now, note: error });
    await saveRunnerState({ lastDoneAt: now, nextCheckAt: now + RUNNER.afterDoneMs });
    await logActivity(client.id, user.uid, user.displayName, "Claude trên PC báo không quét được");
    return { state: "done", clientName: client.name, error };
  }
  await saveScan(user, request, { result, warnings, raw, auto: true });
  return { state: "done", clientName: client.name };
}

/** Nhận kết quả (hoặc lý do không làm được) của agent đang chạy, rồi giao các agent được phép chạy tiếp. Sai khuôn thì trả lỗi để Claude sửa. */
export async function submitAgent(
  user: AppUser,
  rid: string,
  key: string,
  body: { text: string } | { fail: string },
): Promise<{ errors: string[] } | (AgentJob | AgentDone)> {
  const { request, client } = await loadRunningScan(user, rid);
  if (!request.agents?.some((a) => a.key === key && a.state === "running")) throw new HttpError(409, `Agent ${agentLabel(key)} không còn được giao. Bấm Xem Hàng chờ để lấy lệnh mới.`);
  const criteria = await criteriaOf(request);

  let part: ScanPart;
  let patch: Partial<ScanAgent>;
  let blocked: string | undefined;
  if ("fail" in body) {
    part = { ...emptyPart(key, criteria, body.fail), warnings: [`Agent ${agentLabel(key)}: ${body.fail}`] };
    patch = { state: "failed", note: body.fail };
  } else {
    const p = parseAgentResult(key as AgentKey, body.text, criteria, client.name);
    if (!p.ok) return { errors: p.errors };
    blocked = p.blocked;
    part = blocked ? { ...p.part, warnings: [...p.part.warnings, `${agentLabel(key)} chặn: ${blocked}`] } : p.part;
    const none = criteriaFor(key, criteria).length > 0 && !Object.keys(part.values ?? {}).length;
    patch = { state: blocked && none ? "failed" : "done", info: p.info, note: blocked ? `Nền tảng chặn: ${blocked}` : null };
  }

  const db = adminDb();
  const ref = db.collection("scanQueue").doc(rid);
  const now = Date.now();
  await db.runTransaction(async (tx) => {
    const [snap, run] = [await tx.get(ref), await tx.get(runRef(request))];
    const r = snap.data() as ScanRequest;
    const a = r.agents?.find((x) => x.key === key);
    if (r.status !== "running" || a?.state !== "running") throw new HttpError(409, "Kết quả của agent này đã được nhận. Bấm Xem Hàng chờ.");
    Object.assign(a, patch, { finishedAt: now });
    tx.update(ref, { agents: r.agents, progressAt: now });
    tx.set(runRef(request), { parts: { ...partsOf(run), [key]: part } });
  });
  // Như skill quy định: nền tảng chặn thì ngừng cho mọi khách sau tới khi admin bật lại.
  if (blocked && pausesWhenBlocked(key)) await raiseAlert(user, { kind: "risk", platform: key, note: blocked });
  return handOut(user, rid, false);
}
