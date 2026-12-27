// Anh Hoàng chốt 28/12: không vào Ahrefs, Semrush và không hiện các chỉ số lấy từ đó, kể cả ô nhập tay.
// Lọc ngay lúc đọc Bộ chuẩn (loadCatalog, useCatalog) nên lệnh quét, bảng điểm, nhận diện case, trợ lý và trang trình bày
// đều không còn. Sheet giữ nguyên; muốn dùng lại thì bỏ mã khỏi danh sách này.
import type { CaseDef, Criterion } from "./types";

export const HIDDEN_CRITERIA = new Set(["SEO-DR", "SEO-AS", "SEO-TRAFFIC", "SEO-BACKLINK", "SEO-BL-RATIO"]);

/** Bỏ các vế nhắc tới chỉ số đã ẩn: "Web yếu (DR dưới 10), traffic thấp, dưới 100 bài" → "Web yếu, dưới 100 bài". */
function dropClauses(text: string | undefined, metric: RegExp): string | undefined {
  if (!text || !metric.test(text)) return text;
  return text
    .replace(/\s*\(([^)]*)\)/g, (all, inner: string) => (metric.test(inner) ? "" : all))
    .split(/(?<=\.)\s+/)
    .map((sentence) => {
      const kept = sentence
        .replace(/\.$/, "")
        .split("; ")
        .map((part) => part.split(", ").filter((x) => !metric.test(x)).join(", "))
        .filter(Boolean)
        .join("; ");
      return kept && kept[0].toUpperCase() + kept.slice(1) + (sentence.endsWith(".") ? "." : "");
    })
    .filter(Boolean)
    .join(" ");
}

export function visibleCatalog(criteria: Criterion[], cases: CaseDef[]): { criteria: Criterion[]; cases: CaseDef[] } {
  return {
    criteria: criteria
      .filter((c) => !HIDDEN_CRITERIA.has(c.code))
      .map((c) => (/ahrefs|semrush/i.test(c.how) ? { ...c, how: c.how.replace(/ (hoặc|hay) (Ahrefs|Semrush)/gi, "") } : c)),
    cases: cases.map((c) => ({
      ...c,
      signals: c.signals.split(";").map((x) => x.trim()).filter((x) => x && !HIDDEN_CRITERIA.has(x.split(/[\s=<>]/)[0])).join("; "),
      situation: dropClauses(c.situation, /\b(DR|AS)\b|[Tt]raffic/),
      // Kết quả kỳ vọng vẫn được nói về traffic, chỉ bỏ DR và AS vì không còn đo.
      result: dropClauses(c.result, /\b(DR|AS)\b/),
      ...(c.variants ? { variants: c.variants.map((v) => ({ ...v, result: dropClauses(v.result, /\b(DR|AS)\b/) ?? "" })) } : {}),
    })),
  };
}
