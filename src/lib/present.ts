// Dữ liệu cho chế độ trình bày (/present). Dùng whitelist: chỉ chép các field được phép,
// KHÔNG bao giờ spread object gốc — để ghi chú nội bộ, gợi ý câu nói, phản đối, bình luận
// không thể lọt ra HTML.
import { applyMeasured, measuredNumbers } from "./scorecard";
import { defaultIndustries } from "./sheets-parse";
import { evaluateCriteria } from "./standard";
import { allowedNumberSet, sanitizeText, scoreFromScorecard } from "./stats-guard";
import type { AssessmentDoc, Client, Criterion, StatItem } from "./types";

export interface PresentationData {
  clientName: string;
  industry: string;
  score: number | null;
  scorecard: { label: string; result: string }[];
  place: { rating?: number; reviewCount?: number; photoCount?: number; category?: string } | null;
  competitors: { name: string; rating?: number; reviewCount?: number; photoCount?: number }[];
  competitorComparison: string;
  problems: { title: string; detail: string }[];
  opportunities: string[];
  stats: { text: string; source_name: string; source_url: string; year: number | string }[];
}

/**
 * Khách chưa có nhận định Gemini nhưng đã có kết quả Claude quét: điểm chấm từ Bộ chuẩn, vấn đề lấy từ khối kết quả.
 * Chỉ giữ câu có số nằm trong thư viện STATS hoặc trong chính số đo của khách. Nhận định ngắn, mục cần xác nhận và lý do
 * không đọc được là ghi chú nội bộ, không đưa ra đây.
 */
function fromScan(client: Client, catalog: { criteria: Criterion[]; stats: StatItem[] }): Pick<PresentationData, "score" | "scorecard" | "problems"> {
  const measured = evaluateCriteria(catalog.criteria, client);
  const checklist = catalog.criteria.length ? (defaultIndustries(catalog.criteria)[0]?.checklist ?? []) : [];
  const rows = applyMeasured(
    checklist.map((c) => ({ item_code: c.item_code, label: c.label, weight: c.weight, result: "Không rõ" as const, evidence: "" })),
    measured,
  );
  const allowed = allowedNumberSet([...catalog.stats, ...measuredNumbers(measured).map((value) => ({ value, stat_text: "" }) as StatItem)]);
  const clean = (t: string) => sanitizeText(t, allowed).text;
  return {
    score: rows.length ? scoreFromScorecard(rows) : null,
    scorecard: rows.map((r) => ({ label: r.label, result: r.result })),
    problems: (client.scan?.problems ?? [])
      .map((p) => ({ title: clean(p.problem), detail: clean(p.solution) }))
      .filter((p) => p.title !== "Không rõ")
      .map((p) => ({ ...p, detail: p.detail === "Không rõ" ? "" : p.detail })),
  };
}

export function toPresentation(
  client: Client,
  assessment: AssessmentDoc | null,
  catalog?: { criteria: Criterion[]; stats: StatItem[] },
): PresentationData {
  const a = assessment ? (assessment.edited ?? assessment.ai) : null;
  const scan = !a && client.scan && catalog ? fromScan(client, catalog) : null;
  return {
    clientName: client.name,
    industry: client.industry,
    score: a ? scoreFromScorecard(a.scorecard) : (scan?.score ?? null),
    scorecard: a ? a.scorecard.map((r) => ({ label: r.label, result: r.result })) : (scan?.scorecard ?? []),
    place: client.place
      ? {
          rating: client.place.rating,
          reviewCount: client.place.reviewCount,
          photoCount: client.place.photoCount,
          category: client.place.category,
        }
      : null,
    competitors: (client.competitors ?? []).map((c) => ({
      name: c.name,
      rating: c.rating,
      reviewCount: c.reviewCount,
      photoCount: c.photoCount,
    })),
    competitorComparison: a?.competitorComparison ?? "Không rõ",
    problems: a ? a.problems.map((p) => ({ title: p.title, detail: p.detail })) : (scan?.problems ?? []),
    opportunities: a ? [...a.opportunities] : [],
    stats: a
      ? a.stats.map((s) => ({ text: s.text, source_name: s.source_name, source_url: s.source_url, year: s.year }))
      : [],
  };
}
