// Đọc gợi ý Tripadvisor / Booking / Agoda từ kết quả tìm Google (Serper). Thuần logic.
// Số đọc từ đoạn trích có thể cũ hoặc nhầm doanh nghiệp trùng tên → chỉ là gợi ý, sales xác nhận rồi nhập.
import { slugify } from "./sheets-parse";
import type { OtaHint } from "./types";

export interface OrganicLike {
  title?: string;
  link?: string;
  snippet?: string;
  rating?: number;
  ratingCount?: number;
}

const SITES = {
  tripadvisor: /(^|\.)tripadvisor\.[a-z.]+$/i,
  booking: /(^|\.)booking\.com$/i,
  agoda: /(^|\.)agoda\.com$/i,
} as const;
export type OtaSite = keyof typeof SITES;

const host = (url: string) => {
  try {
    return new URL(url).hostname;
  } catch {
    return "";
  }
};

/** Tiêu đề kết quả có chứa phần lớn từ trong tên doanh nghiệp không (tránh lấy nhầm nơi khác). */
export function titleMatches(title: string, name: string): boolean {
  const t = `-${slugify(title)}-`;
  const words = slugify(name).split("-").filter((w) => w.length >= 3);
  if (!words.length) return false;
  const hit = words.filter((w) => t.includes(`-${w}-`)).length;
  return hit / words.length >= 0.6;
}

const N = String.raw`(\d{1,3}(?:[.,]\d{3})+|\d+)`;

export function parseOtaSnippet(text: string): Pick<OtaHint, "reviews" | "rank" | "rankOf"> {
  const out: Pick<OtaHint, "reviews" | "rank" | "rankOf"> = {};
  const toInt = (s: string) => Number(s.replace(/[.,]/g, ""));
  let m = text.match(new RegExp(`#\\s?${N}\\s*(?:trên|of|\\/|trong số)\\s*${N}`, "i"));
  if (m) {
    out.rank = toInt(m[1]);
    out.rankOf = toInt(m[2]);
  }
  m = text.match(new RegExp(`${N}\\s*(?:đánh giá|nhận xét|reviews?|bài đánh giá)`, "i"));
  if (m) out.reviews = toInt(m[1]);
  return out;
}

/** Lấy gợi ý cho một trang (Tripadvisor/Booking/Agoda) từ danh sách kết quả tìm Google. */
export function hintFor(site: OtaSite, results: OrganicLike[], name: string): OtaHint {
  const r = results.find((x) => x.link && SITES[site].test(host(x.link)) && titleMatches(x.title ?? "", name));
  if (!r) return { found: false };
  const parsed = parseOtaSnippet(`${r.title ?? ""} ${r.snippet ?? ""}`);
  return {
    found: true,
    url: r.link,
    ...parsed,
    ...(r.ratingCount != null && parsed.reviews == null ? { reviews: r.ratingCount } : {}),
    ...(r.rating != null ? { rating: r.rating } : {}),
    snippet: (r.snippet ?? "").slice(0, 200),
  };
}

export function describeHint(h: OtaHint | undefined, label: string): string | undefined {
  if (!h) return undefined;
  if (!h.found) return `Google không thấy trang ${label} của khách (có thể chưa tạo) — sales kiểm tra lại`;
  const bits = [h.reviews != null && `${h.reviews} review`, h.rank != null && `hạng #${h.rank}${h.rankOf ? `/${h.rankOf}` : ""}`, h.rating != null && `${h.rating} điểm`].filter(Boolean);
  return `Google thấy trang ${label}${bits.length ? `: ${bits.join(", ")}` : ""} — sales mở link xác nhận rồi nhập`;
}
