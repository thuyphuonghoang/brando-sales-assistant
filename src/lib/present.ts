// Dữ liệu cho chế độ trình bày (/present). Dùng whitelist: chỉ chép các field được phép,
// KHÔNG bao giờ spread object gốc — để ghi chú nội bộ, gợi ý câu nói, phản đối, bình luận
// không thể lọt ra HTML.
import { applyMeasured, measuredNumbers } from "./scorecard";
import { defaultIndustries } from "./sheets-parse";
import { scanPending } from "./scan";
import { evaluateCriteria } from "./standard";
import { allowedNumberSet, findDisallowedNumbers, sanitizeText, scoreFromScorecard } from "./stats-guard";
import { clientFlow, type FlowCatalog } from "./client-flow";
import { goalLabel } from "./goals";
import { SOLUTION_PARTS } from "./solution";
import type { AssessmentDoc, Client, ServiceTeam, StatItem } from "./types";

export interface PresentationData {
  clientName: string;
  industry: string;
  score: number | null;
  scorecard: { label: string; result: string }[];
  place: { rating?: number; reviewCount?: number; photoCount?: number; category?: string } | null;
  competitors: { name: string; rating?: number; reviewCount?: number; photoCount?: number }[];
  competitorComparison: string;
  /** Bài giải pháp của Bước 4, mỗi phần nhiều dòng. Rỗng khi sale chưa chọn mục tiêu. */
  goal: string | null;
  solution: { label: string; lines: string[] }[];
  problems: { title: string; detail: string }[];
  opportunities: string[];
  stats: { text: string; source_name: string; source_url: string; year: number | string }[];
}

type PresentCatalog = FlowCatalog & { stats: StatItem[]; team: ServiceTeam };

/**
 * Bài giải pháp sale trình bày. Câu app soạn giữ nguyên (số lấy từ số đo và Bộ chuẩn); câu sale tự thêm mà có số không
 * nằm trong số đo, Bộ chuẩn hay thư viện STATS thì bỏ, để không trình bày số chưa có nguồn.
 */
function solutionFor(client: Client, catalog: PresentCatalog): Pick<PresentationData, "goal" | "solution"> {
  const { goal, drafted, results } = clientFlow(client, catalog.team, catalog);
  if (!goal || !drafted) return { goal: null, solution: [] };
  const known = [...Object.values(drafted), ...measuredNumbers(results)].map((value) => ({ value, stat_text: "" }) as StatItem);
  const allowed = allowedNumberSet([...catalog.stats, ...known]);
  const own = client.business?.solution ?? {};
  return {
    goal: goalLabel(goal),
    solution: SOLUTION_PARTS.map(({ key, label }) => ({
      label,
      lines: (own[key]?.trim() || drafted[key])
        .split("\n")
        // Bỏ dấu đầu dòng và số thứ tự: trang trình bày tự đánh dấu.
        .map((l) => l.replace(/^\s*(?:[-•]|\d{1,2}[.)])\s+/, "").trim())
        .filter((l) => l && findDisallowedNumbers(l, allowed).length === 0),
    })).filter((p) => p.lines.length > 0),
  };
}

/**
 * Khách chưa có nhận định Gemini nhưng đã có kết quả Claude quét: điểm chấm từ Bộ chuẩn, vấn đề lấy từ khối kết quả.
 * Chỉ giữ câu có số nằm trong thư viện STATS hoặc trong chính số đo của khách. Nhận định ngắn, mục cần xác nhận và lý do
 * không đọc được là ghi chú nội bộ, không đưa ra đây.
 */
function fromScan(client: Client, catalog: PresentCatalog): Pick<PresentationData, "score" | "scorecard" | "problems"> {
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
  catalog?: PresentCatalog,
): PresentationData {
  const a = assessment ? (assessment.edited ?? assessment.ai) : null;
  const scan = !a && client.scan && !scanPending(client) && catalog ? fromScan(client, catalog) : null;
  const plan = catalog && !scanPending(client) ? solutionFor(client, catalog) : { goal: null, solution: [] };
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
    ...plan,
    problems: a ? a.problems.map((p) => ({ title: p.title, detail: p.detail })) : plan.solution.length ? [] : (scan?.problems ?? []),
    opportunities: a ? [...a.opportunities] : [],
    stats: a
      ? a.stats.map((s) => ({ text: s.text, source_name: s.source_name, source_url: s.source_url, year: s.year }))
      : [],
  };
}
