// Trang Luồng dữ liệu (admin): từng khách đang ở bước nào, từ lúc sale gửi yêu cầu tới báo giá. Thuần logic.
import { SCAN_PLATFORMS } from "./scan";
import { QUOTE_STATUS_LABELS, SERVICE_TEAM_LABELS, type Client, type CriterionResult, type QuoteStatus, type ScanRequest, type ServiceTeam } from "./types";

const MIN = 60_000;
/** Quá các mốc này thì trang cảnh báo. */
export const FLOW_LIMITS = { waitingMs: 4 * 60 * MIN, copyMs: 15 * MIN, resultMs: 2 * 60 * MIN };

export type FlowStepState = "done" | "doing" | "todo" | "problem";
export interface FlowStep {
  key: "sent" | "picked" | "copied" | "pasted" | "scored" | "quoted";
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
  now: number;
}): FlowRow {
  const { client, team, request: r, results, quote, now } = input;
  const scan = client.scan ?? null;
  const warnings: string[] = [];
  const running = r?.status === "running";
  const failed = r?.status === "failed";
  // Kết quả của chính yêu cầu này; kết quả của lần quét trước không làm bước Dán thành "xong".
  const pasted = r ? r.status === "done" : !!scan;

  const sent: FlowStep = r
    ? { key: "sent", label: "Gửi yêu cầu", state: "done", at: r.createdAt, detail: r.requestedByName }
    : { key: "sent", label: "Gửi yêu cầu", state: scan ? "done" : "todo" };

  const waitingLong = r?.status === "waiting" && now - r.createdAt > FLOW_LIMITS.waitingMs;
  if (waitingLong) warnings.push(`Đã chờ ${duration(now - r.createdAt)} mà chưa ai nhận.`);
  const picked: FlowStep = {
    key: "picked",
    label: "Người chạy nhận",
    state: r?.status === "waiting" ? (waitingLong ? "problem" : "doing") : r || scan ? "done" : "todo",
    at: r?.startedAt,
    detail: r?.status === "waiting" ? "Đang chờ" : (r?.runnerName ?? undefined),
  };

  const startedAt = r?.startedAt ?? now;
  const copyLate = running && !r.promptCopiedAt && now - startedAt > FLOW_LIMITS.copyMs;
  if (copyLate) warnings.push(`Đã nhận ${duration(now - startedAt)} nhưng app chưa ghi nhận việc sao chép lệnh cho Claude.`);
  const paused = r?.promptPaused ?? [];
  const copied: FlowStep = {
    key: "copied",
    label: "Sao chép lệnh",
    state: r?.promptCopiedAt || pasted ? "done" : copyLate ? "problem" : running ? "doing" : "todo",
    at: r?.promptCopiedAt,
    detail: r?.promptCopiedAt
      ? paused.length
        ? `Lệnh bỏ qua: ${paused.map(platformLabel).join(", ")}`
        : "Lệnh gồm đủ các kênh"
      : pasted
        ? "Không có ghi nhận"
        : undefined,
  };

  const resultLate = running && !!r.promptCopiedAt && now - r.promptCopiedAt > FLOW_LIMITS.resultMs;
  if (resultLate) warnings.push(`Đã sao chép lệnh ${duration(now - r.promptCopiedAt!)} mà chưa có kết quả dán về.`);
  if (failed) warnings.push(`Không quét được: ${r.note || "không ghi lý do"}`);
  if (r?.status === "done" && r.note) warnings.push(r.note);
  const own = scan && (!r || scan.requestId === r.id) ? scan : null;
  const pastedStep: FlowStep = {
    key: "pasted",
    label: "Dán kết quả",
    state: failed || resultLate ? "problem" : pasted ? "done" : running && r.promptCopiedAt ? "doing" : "todo",
    at: pasted ? (own?.pastedAt ?? r?.finishedAt) : failed ? r.finishedAt : null,
    detail: own
      ? `${own.pastedByName}: ${Object.keys(own.values).length} chỉ số, ${Object.keys(own.unknown).length} không đọc được`
      : failed
        ? "Không quét được"
        : undefined,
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
    state: !scan ? "todo" : wrongTeam || !scorable.length ? "problem" : "done",
    detail: scan ? `${known}/${scorable.length} tiêu chí có mức${pasted ? "" : " (từ lần quét trước)"}` : undefined,
  };

  const quoted: FlowStep = {
    key: "quoted",
    label: "Báo giá",
    state: quote ? "done" : "todo",
    at: quote?.createdAt,
    detail: quote ? `v${quote.version}: ${QUOTE_STATUS_LABELS[quote.status]}` : undefined,
  };

  const steps = [sent, picked, copied, pastedStep, scored, quoted];
  return { client, team, request: r, steps, warnings, lastAt: Math.max(client.createdAt, ...steps.map((s) => s.at ?? 0)) };
}

/** Khách có cảnh báo lên đầu, sau đó tới khách có diễn biến mới nhất. */
export function sortFlow(rows: FlowRow[]): FlowRow[] {
  return [...rows].sort((a, b) => Number(b.warnings.length > 0) - Number(a.warnings.length > 0) || b.lastAt - a.lastAt);
}
