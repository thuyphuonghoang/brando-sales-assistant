// Đọc gợi ý Tripadvisor / Booking / Agoda từ kết quả tìm Google (Serper). Thuần logic.
// Số đọc từ đoạn trích có thể cũ hoặc nhầm doanh nghiệp trùng tên → chỉ là gợi ý, sales xác nhận rồi nhập.
import { matchBrand, ownWords, type BrandIdentity } from "./brand-match";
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

/**
 * Tiêu đề kết quả có chứa phần lớn từ riêng trong tên doanh nghiệp không. Đường dẫn chỉ dùng khi tiêu đề không có
 * từ nào của tên ("Restaurant Reviews - Tripadvisor"), vì đường dẫn OTA thường giữ tên cũ hoặc tên cơ sở khác.
 */
export function titleMatches(title: string, name: string, url = ""): boolean {
  const words = ownWords(name);
  if (!words.length) return false;
  const share = (text: string) => words.filter((w) => `-${slugify(text)}-`.includes(`-${w}-`)).length / words.length;
  const inTitle = share(title);
  let path = "";
  try {
    path = decodeURIComponent(new URL(url).pathname).replace(/[_/]/g, " ");
  } catch {
    /* link lỗi → chỉ xét tiêu đề */
  }
  return (inTitle > 0 ? inTitle : share(path)) >= 0.6;
}

/** Tên hiện trên trang trùng đủ mọi từ riêng của khách, và tên khách đủ dài để khó trùng (từ 3 từ riêng). */
const fullName = (title: string, names: string[]) =>
  names.some((n) => {
    const w = ownWords(n);
    return w.length >= 3 && w.every((x) => `-${slugify(title)}-`.includes(`-${x}-`));
  });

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

/** Lấy gợi ý cho một trang (Tripadvisor/Booking/Agoda): ưu tiên trang khớp địa chỉ / điện thoại, rồi tới trang chỉ trùng tên. */
export function hintFor(site: OtaSite, results: OrganicLike[], brand: BrandIdentity): OtaHint {
  // Tên kèm địa chỉ ("Phở Thìn 13 Lò Đúc") thì OTA thường bỏ phần địa chỉ, nên so thêm bằng tên rút gọn.
  // Riêng tên rút gọn phải có đủ trong tiêu đề, để cơ sở khác cùng chuỗi ("La Siesta Premium …") không lọt vào.
  const names = brand.names.filter(Boolean);
  const ranked = results
    .filter((x) => x.link && SITES[site].test(host(x.link)))
    .map((x) => ({ x, m: matchBrand(`${x.title ?? ""} . ${x.snippet ?? ""}`, undefined, brand) }))
    .filter(({ x }) => names.some((n) => titleMatches(x.title ?? "", n, x.link)) || matchBrand(x.title ?? "", undefined, brand).status !== "other")
    .map(({ x, m }) => {
      const sure = m.status === "match" || (!m.conflict && fullName(x.title ?? "", names));
      return { x, sure, conflict: !!m.conflict, reason: m.status === "other" ? "Tên hiển thị khác tên khách" : m.reason };
    })
    .sort((p, q) => Number(q.sure) - Number(p.sure) || Number(p.conflict) - Number(q.conflict));
  const best = ranked[0];
  if (!best) return { found: false };
  const r = best.x;
  const parsed = parseOtaSnippet(`${r.title ?? ""} ${r.snippet ?? ""}`);
  return {
    found: true,
    url: r.link,
    ...parsed,
    ...(r.ratingCount != null && parsed.reviews == null ? { reviews: r.ratingCount } : {}),
    ...(r.rating != null ? { rating: r.rating } : {}),
    snippet: (r.snippet ?? "").slice(0, 200),
    ...(best.sure ? {} : { unsure: best.reason }),
  };
}

export function describeHint(h: OtaHint | undefined, label: string): string | undefined {
  if (!h) return undefined;
  if (!h.found) return `Google không thấy trang ${label} của khách (có thể chưa tạo) — sales kiểm tra lại`;
  const bits = [h.reviews != null && `${h.reviews} review`, h.rank != null && `hạng #${h.rank}${h.rankOf ? `/${h.rankOf}` : ""}`, h.rating != null && `${h.rating} điểm`].filter(Boolean);
  if (h.unsure) return `⚠️ Có trang ${label} trùng tên nhưng chưa chắc là của khách (${h.unsure})${bits.length ? `: ${bits.join(", ")}` : ""} — mở link xem đúng địa chỉ rồi mới nhập`;
  return `Google thấy trang ${label}${bits.length ? `: ${bits.join(", ")}` : ""} — sales mở link xác nhận rồi nhập`;
}
