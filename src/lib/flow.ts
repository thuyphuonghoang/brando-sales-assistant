// Trang Luồng dữ liệu (admin): từng khách đang ở bước nào, từ lúc sale gửi yêu cầu tới báo giá. Thuần logic.
import { SCAN_PLATFORMS, scanPending } from "./scan";
import { agentLabel } from "./scan-agents";
import { lastProgress } from "./scan-queue";
import { QUOTE_STATUS_LABELS, SERVICE_TEAM_LABELS, type Client, type CriterionResult, type QuoteStatus, type ScanRequest, type ServiceTeam } from "./types";

const MIN = 60_000;
/** Quá các mốc này thì trang cảnh báo. */
export const FLOW_LIMITS = {
  /** Không ai đang quét mà yêu cầu vẫn chờ: Claude trên PC (5 phút xem một lần) đáng lẽ đã nhận. */
  waitingFreeMs: 30 * MIN,
  /** Vẫn đang quét khách khác. */
  waitingMs: 4 * 60 * MIN,
  /** Bằng RUNNER.stuckMs: quá mốc này lượt quét coi là hỏng. */
  scanMs: 2 * 60 * MIN,
  /** Nhận tay ở Hàng chờ nhưng chưa lấy lệnh. */
  copyMs: 15 * MIN,
  /** Kết quả chờ sale xác nhận đúng thương hiệu. */
  checkMs: 24 * 60 * MIN,
};

export type FlowStepState = "done" | "doing" | "todo" | "problem";
export interface FlowStep {
  key: "sent" | "picked" | "scanning" | "result" | "checked" | "scored" | "quoted";
  label: string;
  state: FlowStepState;
  at?: number | null;
  detail?: string;
}
export interface FlowQuote {
  clientId: string;
  version: number;
  status: QuoteStatus;
  createdAt: number;
}
export interface FlowRow {
  client: Client;
  team: ServiceTeam;
  request: ScanRequest | null;
  steps: FlowStep[];
  warnings: string[];
  /** Mốc gần nhất trong luồng, để xếp thứ tự. */
  lastAt: number;
}

/** Lần quét cũ có thể ghi nền tảng nay đã bỏ khỏi danh sách quét. */
export const platformLabel = (key: string) => SCAN_PLATFORMS.find((p) => p.key === key)?.label ?? (key === "tripadvisor" ? "Tripadvisor" : key);

export function duration(ms: number): string {
  const m = Math.max(0, Math.floor(ms / MIN));
  if (m < 60) return `${m} phút`;
  const h = Math.floor(m / 60);
  return h < 48 ? `${h} giờ` : `${Math.floor(h / 24)} ngày`;
}

/** Claude trên PC tự nhận ở trang /runner: nhận việc và lấy lệnh là cùng một lần gọi. Nhận tay thì lấy lệnh sau, hoặc chưa lấy. */
export function pickedByClaude(r: Pick<ScanRequest, "startedAt" | "promptCopiedAt">): boolean {
  return !!r.startedAt && r.promptCopiedAt === r.startedAt;
}

/** Yêu cầu quét mới nhất của từng khách; yêu cầu đã huỷ và câu hỏi thêm không tính. */
export function latestScans(queue: ScanRequest[]): Map<string, ScanRequest> {
  const out = new Map<string, ScanRequest>();
  for (const r of queue) {
    if (r.kind !== "scan" || r.status === "cancelled") continue;
    const cur = out.get(r.clientId);
    if (!cur || r.createdAt > cur.createdAt) out.set(r.clientId, r);
  }
  return out;
}

export function buildFlowRow(input: {
  client: Client;
  team: ServiceTeam;
  request: ScanRequest | null;
  results: CriterionResult[];
  quote: FlowQuote | null;
  /** Đang có yêu cầu (của khách bất kỳ) được quét, nên yêu cầu khác phải chờ. */
  busy: boolean;
  now: number;
}): FlowRow {
  const { client, team, request: r, results, quote, busy, now } = input;
  const scan = client.scan ?? null;
  const warnings: string[] = [];
  const running = r?.status === "running";
  const failed = r?.status === "failed";
  // Kết quả của chính yêu cầu này; kết quả của lần quét trước không làm bước Gửi kết quả thành "xong".
  const pasted = r ? r.status === "done" : !!scan;

  const sent: FlowStep = r
    ? { key: "sent", label: "Gửi yêu cầu", state: "done", at: r.createdAt, detail: r.requestedByName }
    : { key: "sent", label: "Gửi yêu cầu", state: scan ? "done" : "todo" };

  const waitedMs = r?.status === "waiting" ? now - r.createdAt : 0;
  const waitingLong = waitedMs > (busy ? FLOW_LIMITS.waitingMs : FLOW_LIMITS.waitingFreeMs);
  if (waitingLong) warnings.push(`Đã chờ ${duration(waitedMs)} mà Claude trên PC chưa nhận.`);
  const own = scan && (!r || scan.requestId === r.id) ? scan : null;
  const byClaude = r ? pickedByClaude(r) : !!own?.auto;
  const picked: FlowStep = {
    key: "picked",
    label: "Nhận việc",
    state: r?.status === "waiting" ? (waitingLong ? "problem" : "doing") : r || scan ? "done" : "todo",
    at: r?.startedAt,
    detail: r?.status === "waiting" ? "Chờ Claude nhận" : byClaude ? "Claude trên PC" : r?.runnerName ? `${r.runnerName} nhận tay` : undefined,
  };

  const runMs = running ? now - (r.startedAt ?? now) : 0;
  const idleMs = running ? now - (lastProgress(r) ?? now) : 0;
  const stuck = idleMs > FLOW_LIMITS.scanMs;
  const agents = (running && r.agents) || [];
  const active = agents.filter((a) => a.state === "running");
  const finished = agents.filter((a) => a.state !== "running" && a.state !== "waiting").length;
  const noPrompt = running && !r.promptCopiedAt && runMs > FLOW_LIMITS.copyMs;
  if (stuck) warnings.push(`${r!.agents?.length ? `Đã ${duration(idleMs)} không agent nào nộp thêm kết quả` : `Đã nhận ${duration(idleMs)} mà chưa có kết quả`}. Vào Hàng chờ, bấm "Đưa lại vào hàng" để Claude nhận lại.`);
  else if (noPrompt) warnings.push(`${r.runnerName ?? "Người chạy"} nhận tay ${duration(runMs)} trước nhưng chưa lấy lệnh cho Claude.`);
  if (failed) warnings.push(`Không quét được: ${r.note || "không ghi lý do"}`);
  const paused = r?.promptPaused ?? [];
  const scanning: FlowStep = {
    key: "scanning",
    label: running ? "Đang quét" : "Quét các kênh",
    state: failed || stuck || noPrompt ? "problem" : running ? "doing" : pasted ? "done" : "todo",
    at: failed ? r.finishedAt : null,
    detail: failed
      ? "Không quét được"
      : [running ? `Đã ${duration(runMs)}` : "", active.length ? `Agent ${active.map((a) => agentLabel(a.key)).join(", ")} (xong ${finished}/${agents.length})` : "", paused.length ? `Bỏ qua: ${paused.map(platformLabel).join(", ")}` : ""].filter(Boolean).join(". ") || undefined,
  };

  if (r?.status === "done" && r.note) warnings.push(r.note);
  const result: FlowStep = {
    key: "result",
    label: "Gửi kết quả",
    state: pasted ? "done" : "todo",
    at: pasted ? (own?.pastedAt ?? r?.finishedAt) : null,
    detail: own
      ? `${own.auto ? "Claude tự gửi" : `${own.pastedByName} dán`}: ${Object.keys(own.values).length} chỉ số, ${Object.keys(own.unknown).length} không đọc được`
      : undefined,
  };

  const pending = !!own && scanPending(client);
  const checkLate = pending && now - own.pastedAt > FLOW_LIMITS.checkMs;
  if (checkLate) warnings.push(`Kết quả đã chờ sale kiểm ${duration(now - own.pastedAt)}.`);
  const checked: FlowStep = {
    key: "checked",
    label: "Sale kiểm",
    state: checkLate ? "problem" : pending ? "doing" : own ? "done" : "todo",
    detail: pending ? "Chờ sale xác nhận đúng thương hiệu" : own ? (client.business?.scanConfirmed === own.requestId ? "Đã xác nhận" : "Không cần xác nhận") : undefined,
  };

  const scorable = results.filter((x) => x.scored !== false);
  const known = scorable.filter((x) => x.level !== "Không rõ").length;
  const wrongTeam = !!scan && scan.team !== team;
  if (wrongTeam) {
    warnings.push(`Kết quả quét theo tiêu chí ${SERVICE_TEAM_LABELS[scan.team]} nhưng khách thuộc ${SERVICE_TEAM_LABELS[team]}. Cần quét lại.`);
  }
  if (scan && !scorable.length) warnings.push(`Chưa có tiêu chí ${SERVICE_TEAM_LABELS[team]} để chấm. Bấm "Đồng bộ lại" ở trang Quản trị.`);
  const scored: FlowStep = {
    key: "scored",
    label: "Web chấm",
    state: !scan ? "todo" : wrongTeam || !scorable.length ? "problem" : pending ? "todo" : "done",
    detail: scan ? `${known}/${scorable.length} tiêu chí có mức${pending ? ", dùng sau khi sale kiểm" : own ? "" : " (từ lần quét trước)"}` : undefined,
  };

  const quoted: FlowStep = {
    key: "quoted",
    label: "Báo giá",
    state: quote ? "done" : "todo",
    at: quote?.createdAt,
    detail: quote ? `v${quote.version}: ${QUOTE_STATUS_LABELS[quote.status]}` : undefined,
  };

  const steps = [sent, picked, scanning, result, checked, scored, quoted];
  return { client, team, request: r, steps, warnings, lastAt: Math.max(client.createdAt, ...steps.map((s) => s.at ?? 0)) };
}

/** Khách có cảnh báo lên đầu, sau đó tới khách có diễn biến mới nhất. */
export function sortFlow(rows: FlowRow[]): FlowRow[] {
  return [...rows].sort((a, b) => Number(b.warnings.length > 0) - Number(a.warnings.length > 0) || b.lastAt - a.lastAt);
}
