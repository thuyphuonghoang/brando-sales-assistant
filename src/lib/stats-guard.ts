// Kiểm soát số liệu trong nhận định AI: chỉ những con số có trong thư viện STATS_SHEET
// (được truyền vào prompt) mới được phép xuất hiện. Câu nào chứa số lạ sẽ bị loại bỏ.
import type { Assessment, StatItem, StatRef } from "./types";

const NUMBER_RE = /\d+(?:[.,]\d+)*/g;

/** Chuẩn hoá một token số thành chuỗi chữ số ("1.200" → "1200", "4,5" → "45"). */
function digits(token: string): string {
  return token.replace(/\D/g, "");
}

export function allowedNumberSet(stats: StatItem[]): Set<string> {
  const set = new Set<string>();
  for (const s of stats) {
    for (const src of [s.value, s.stat_text]) {
      for (const m of String(src ?? "").matchAll(NUMBER_RE)) set.add(digits(m[0]));
    }
  }
  return set;
}

/** Số trong cụm cố định của phương pháp (vd. "4T") không tính là số liệu. */
function isMethodToken(text: string, index: number, token: string): boolean {
  const after = text.slice(index + token.length, index + token.length + 1);
  return token === "4" && after === "T";
}

export function findDisallowedNumbers(text: string, allowed: Set<string>): string[] {
  const bad: string[] = [];
  for (const m of text.matchAll(NUMBER_RE)) {
    if (isMethodToken(text, m.index ?? 0, m[0])) continue;
    if (!allowed.has(digits(m[0]))) bad.push(m[0]);
  }
  return bad;
}

function splitSentences(text: string): string[] {
  return text.split(/(?<=[.!?…])\s+|\n+/).filter((s) => s.trim() !== "");
}

/** Loại các câu chứa số không có trong thư viện. Trả về text đã lọc và số câu bị loại. */
export function sanitizeText(text: string, allowed: Set<string>): { text: string; removed: number } {
  if (!text) return { text: "Không rõ", removed: 0 };
  let removed = 0;
  const kept = splitSentences(text).filter((s) => {
    const ok = findDisallowedNumbers(s, allowed).length === 0;
    if (!ok) removed++;
    return ok;
  });
  const out = kept.join(" ").trim();
  return { text: out || "Không rõ", removed };
}

/**
 * Áp dụng kiểm soát số liệu cho toàn bộ nhận định:
 * - mọi chuỗi văn bản do AI viết đi qua sanitizeText;
 * - statIds không có trong thư viện bị bỏ;
 * - danh sách `stats` (kèm nguồn) được dựng lại từ thư viện, không lấy từ AI.
 */
export function enforceStatsLibrary(
  a: Assessment,
  library: StatItem[],
  opts: {
    /**
     * Căn cứ của bảng chấm điểm là số đo nội bộ (không hiện ở /present): cho phép thêm các số này
     * (số đo thu thập, sales nhập). "any" = không lọc căn cứ (bản sales tự sửa).
     */
    evidenceNumbers?: Iterable<string> | "any";
  } = {},
): Assessment {
  const allowed = allowedNumberSet(library);
  const evidenceAllowed = new Set(allowed);
  if (opts.evidenceNumbers && opts.evidenceNumbers !== "any") {
    for (const t of opts.evidenceNumbers) for (const m of String(t).matchAll(NUMBER_RE)) evidenceAllowed.add(digits(m[0]));
  }
  const byId = new Map(library.map((s) => [s.id, s]));
  let removed = 0;
  const clean = (t: string) => {
    const r = sanitizeText(t ?? "", allowed);
    removed += r.removed;
    return r.text;
  };

  const usedIds = new Set<string>();
  const problems = a.problems.map((p) => {
    const statIds = (p.statIds ?? []).filter((id) => byId.has(id));
    statIds.forEach((id) => usedIds.add(id));
    return { ...p, title: clean(p.title), detail: clean(p.detail), statIds };
  });
  for (const s of a.stats ?? []) if (byId.has(s.statId)) usedIds.add(s.statId);

  const stats: StatRef[] = [...usedIds].map((id) => {
    const s = byId.get(id)!;
    return { statId: s.id, text: s.stat_text, source_name: s.source_name, source_url: s.source_url, year: s.year };
  });

  return {
    ...a,
    scorecard: a.scorecard.map((r) => {
      if (opts.evidenceNumbers === "any") return { ...r, evidence: r.evidence?.trim() || "Không rõ" };
      const c = sanitizeText(r.evidence ?? "", evidenceAllowed);
      removed += c.removed;
      return { ...r, evidence: c.text };
    }),
    competitorComparison: clean(a.competitorComparison),
    funnelReason: clean(a.funnelReason),
    problems,
    opportunities: a.opportunities.map(clean),
    pitch4T: {
      tacDung: clean(a.pitch4T.tacDung),
      tuongXung: clean(a.pitch4T.tuongXung),
      tinTuong: clean(a.pitch4T.tinTuong),
      tangTruong: clean(a.pitch4T.tangTruong),
    },
    objections: a.objections.map((o) => ({ objection: clean(o.objection), response: clean(o.response) })),
    stats,
    removedSentences: removed,
  };
}

/** Điểm hiện diện 0..100 theo trọng số. Mục "Không rõ" tính như chưa đạt (không được bỏ qua, kẻo điểm ảo 100/100). */
export function scoreFromScorecard(rows: Assessment["scorecard"]): number {
  const total = rows.reduce((s, r) => s + (r.weight || 0), 0);
  if (total === 0) return 0;
  const got = rows.filter((r) => r.result === "Đạt").reduce((s, r) => s + (r.weight || 0), 0);
  return Math.round((got / total) * 100);
}

/** Số mục đã chấm được (Đạt hoặc Chưa đạt) trên tổng số mục. */
export function scoredCount(rows: Assessment["scorecard"]): { known: number; total: number } {
  return { known: rows.filter((r) => r.result !== "Không rõ").length, total: rows.length };
}
