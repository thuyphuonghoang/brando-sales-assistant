import "server-only";
import { RUNNER } from "@/lib/runner";
import {
  agentLabel, criteriaFor, discoverPrompt, emptyPart, MAX_TRIES, mergeParts, parseAgentResult, pausesWhenBlocked, planAgents, platformPrompt, skipReason, summaryPrompt,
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
  /** Agent đang được giao, thứ mấy trên tổng số. */
  agent: { key: string; label: string; index: number; total: number };
  prompt: string;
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

/** Giao agent kế tiếp của một yêu cầu đang quét; hết agent thì gộp kết quả và đóng yêu cầu. */
export async function nextAgent(user: AppUser, rid: string): Promise<AgentJob | AgentDone> {
  const { request, client } = await loadRunningScan(user, rid);
  const [criteria, config] = await Promise.all([criteriaOf(request), loadScanConfig()]);
  const paused = config.pausedPlatforms;
  const db = adminDb();
  const ref = db.collection("scanQueue").doc(rid);
  const now = Date.now();

  const { agents, parts, at } = await db.runTransaction(async (tx) => {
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
    let at = -1;
    for (const [i, a] of agents.entries()) {
      if (a.state !== "waiting" && a.state !== "running") continue;
      if (a.state === "running" && (a.tries ?? 0) >= MAX_TRIES) {
        close(a, "failed", `Đã giao ${MAX_TRIES} lần mà không có kết quả`);
        continue;
      }
      const skip =
        a.key === "summary"
          ? Object.keys(mergeParts(parts).values).length ? null : "Chưa có số nào để nhận định"
          : a.key === "discover" ? null : skipReason(a.key, client, parts.discover?.channels ?? null, paused);
      if (skip) {
        close(a, "skipped", skip);
        continue;
      }
      Object.assign(a, { state: "running", startedAt: a.startedAt ?? now, tries: (a.tries ?? 0) + 1 });
      at = i;
      break;
    }
    tx.update(ref, { agents, progressAt: now });
    tx.set(runRef(request), { parts });
    return { agents, parts, at };
  });

  if (at < 0) return finish(user, request, client, agents, parts);
  const key = agents[at].key as AgentKey;
  const found = parts.discover?.channels ?? null;
  const prompt =
    key === "discover"
      ? discoverPrompt(client, request.serviceTeam, paused)
      : key === "summary"
        ? summaryPrompt(client, request.serviceTeam, evaluateCriteria(criteria, { ...client, scan: draft(parts, request) }), parts)
        : platformPrompt(key as ScanPlatform, client, criteria, request.serviceTeam, found, paused);
  await saveRunnerState({ lastCheckAt: now });
  return {
    state: "job",
    request: { id: rid, kind: request.kind, clientName: request.clientName },
    agent: { key, label: agentLabel(key), index: at + 1, total: agents.length },
    prompt,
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

/** Nhận kết quả (hoặc lý do không làm được) của agent đang chạy, rồi giao agent kế tiếp. Sai khuôn thì trả lỗi để Claude sửa. */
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
  return nextAgent(user, rid);
}
