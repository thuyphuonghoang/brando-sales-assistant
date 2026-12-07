// Tín hiệu thương hiệu cho Team X từ kết quả Google (Serper): bài báo lớn / báo tỉnh, báo của đối thủ,
// hồ sơ mạng xã hội (entity) và nhu cầu khách local. Thuần logic, phần gọi Serper ở src/server/google/serper.ts.
import { slugify } from "./sheets-parse";
import type { PlaceInfo } from "./types";

export interface PressHit {
  title: string;
  url: string;
  source: string;
  date?: string;
}

export interface BrandSignals {
  /** Tên dùng để tìm (tên trên Maps nếu có). */
  query: string;
  pressBig: PressHit[];
  pressLocal: PressHit[];
  /** Hồ sơ mạng xã hội / entity thấy trong 20 kết quả Google đầu tiên khi tìm đúng tên thương hiệu. */
  socialProfiles: { site: string; url: string }[];
  /** Bài báo 6 tháng gần đây nhắc tới đối thủ gần (lấy từ danh sách đối thủ trên Maps). null = không có đối thủ để tìm. */
  competitorPress: (PressHit & { competitor: string })[] | null;
  checkedAt: number;
  error?: string;
}

/** Báo trung ương / báo lớn (theo bảng giá báo của Brando và các đầu báo phổ biến). Còn lại tính là báo tỉnh / linkdo. */
const BIG_PRESS = [
  "vnexpress.net", "dantri.com.vn", "tuoitre.vn", "thanhnien.vn", "vietnamnet.vn", "24h.com.vn", "soha.vn", "cafef.vn",
  "cafebiz.vn", "znews.vn", "zingnews.vn", "kenh14.vn", "laodong.vn", "nld.com.vn", "tienphong.vn", "vov.vn", "vtv.vn",
  "nhandan.vn", "baochinhphu.vn", "vtc.vn", "afamily.vn", "genk.vn", "eva.vn", "ngoisao.vn", "plo.vn", "sggp.org.vn",
  "doanhnhansaigon.vn", "vneconomy.vn", "tinhte.vn", "baomoi.com", "vietnamplus.vn", "qdnd.vn", "cand.com.vn",
];

const host = (url: string) => {
  try {
    return new URL(url).hostname.replace(/^www\./, "").toLowerCase();
  } catch {
    return "";
  }
};

export function pressTier(url: string): "big" | "local" | null {
  const h = host(url);
  if (!h) return null;
  return BIG_PRESS.some((d) => h === d || h.endsWith("." + d)) ? "big" : "local";
}

const SOCIAL_SITES: [string, RegExp][] = [
  ["Facebook", /(^|\.)facebook\.com$|(^|\.)fb\.com$/],
  ["Instagram", /(^|\.)instagram\.com$/],
  ["TikTok", /(^|\.)tiktok\.com$/],
  ["YouTube", /(^|\.)youtube\.com$/],
  ["LinkedIn", /(^|\.)linkedin\.com$/],
  ["Pinterest", /(^|\.)pinterest\.[a-z.]+$/],
  ["X (Twitter)", /(^|\.)(twitter|x)\.com$/],
  ["Threads", /(^|\.)threads\.net$/],
  ["Medium", /(^|\.)medium\.com$/],
  ["Behance", /(^|\.)behance\.net$/],
  ["Flickr", /(^|\.)flickr\.com$/],
  ["Tumblr", /(^|\.)tumblr\.com$/],
  ["SoundCloud", /(^|\.)soundcloud\.com$/],
  ["Issuu", /(^|\.)issuu\.com$/],
  ["Scribd", /(^|\.)scribd\.com$/],
  ["Reddit", /(^|\.)reddit\.com$/],
  ["Quora", /(^|\.)quora\.com$/],
  ["About.me", /(^|\.)about\.me$/],
  ["Gravatar", /(^|\.)gravatar\.com$/],
  ["Linktree", /(^|\.)linktr\.ee$/],
  ["Blogspot", /\.blogspot\.com$/],
  ["WordPress.com", /\.wordpress\.com$/],
  ["Weebly", /\.weebly\.com$/],
  ["Google Sites", /^sites\.google\.com$/],
  ["GitHub", /(^|\.)github\.com$/],
  ["Vimeo", /(^|\.)vimeo\.com$/],
  ["Dribbble", /(^|\.)dribbble\.com$/],
  ["Zalo", /(^|\.)zalo\.me$/],
];

export function socialSite(url: string): string | null {
  const h = host(url);
  return SOCIAL_SITES.find(([, re]) => re.test(h))?.[0] ?? null;
}

/** Tên thương hiệu có trong đoạn chữ (bỏ dấu, không phân biệt hoa thường). */
export function mentions(text: string, brand: string): boolean {
  const b = slugify(brand);
  return !!b && slugify(text).includes(b);
}

export type NewsItem = { title?: string; link?: string; snippet?: string; date?: string; source?: string };
export type OrganicItem = { title?: string; link?: string; snippet?: string };

const toHit = (n: NewsItem): PressHit => ({ title: n.title ?? "", url: n.link ?? "", source: n.source || host(n.link ?? ""), ...(n.date ? { date: n.date } : {}) });

/** Chia bài báo có nhắc đúng tên thương hiệu thành báo lớn / báo tỉnh, bỏ trùng link. */
export function classifyPress(news: NewsItem[], brand: string): { big: PressHit[]; local: PressHit[] } {
  const seen = new Set<string>();
  const big: PressHit[] = [];
  const local: PressHit[] = [];
  for (const n of news) {
    if (!n.link || seen.has(n.link) || !mentions(`${n.title ?? ""} ${n.snippet ?? ""}`, brand)) continue;
    seen.add(n.link);
    const t = pressTier(n.link);
    if (t === "big") big.push(toHit(n));
    else if (t === "local") local.push(toHit(n));
  }
  return { big, local };
}

/** Hồ sơ mạng xã hội trong kết quả tìm tên thương hiệu (mỗi link một hồ sơ; tiêu đề hoặc link phải có tên). */
export function socialProfiles(organic: OrganicItem[], brand: string): { site: string; url: string }[] {
  const seen = new Set<string>();
  const out: { site: string; url: string }[] = [];
  for (const o of organic) {
    const site = o.link ? socialSite(o.link) : null;
    if (!site || !o.link || seen.has(o.link)) continue;
    if (!mentions(`${o.title ?? ""} ${o.link}`, brand) && !mentions(o.link.replace(/[-_.]/g, " "), brand.replace(/\s+/g, ""))) continue;
    seen.add(o.link);
    out.push({ site, url: o.link });
  }
  return out;
}

/** Bài báo nhắc tới đối thủ (khớp tên đối thủ trong tiêu đề hoặc đoạn trích). */
export function competitorPress(news: NewsItem[], competitors: string[]): (PressHit & { competitor: string })[] {
  const seen = new Set<string>();
  const out: (PressHit & { competitor: string })[] = [];
  for (const n of news) {
    const who = competitors.find((c) => mentions(`${n.title ?? ""} ${n.snippet ?? ""}`, c));
    if (!who || !n.link || seen.has(n.link)) continue;
    seen.add(n.link);
    out.push({ ...toHit(n), competitor: who });
  }
  return out;
}

/** Ngành cần khách tới tận nơi (dịch vụ dùng tại chỗ) — đoán từ loại hình trên Google Maps. */
const LOCAL_KINDS =
  /(^|-)(spa|nail|salon|hair|barber|toc|tham-my|lam-dep|massage|nha-khoa|dental|dentist|phong-kham|clinic|benh-vien|hospital|sua-chua|repair|garage|rua-xe|car-wash|nha-hang|restaurant|quan-an|cafe|ca-phe|coffee|bar|pub|karaoke|gym|fitness|yoga|khach-san|hotel|homestay|resort|hostel|tiem-banh|bakery|bun|pho|com|lau|nuong|an-vat|mam-non|kindergarten|trung-tam|giat|laundry|thu-y|veterinary|pet|cua-hang|store|shop|sieu-thi|supermarket|nha-thuoc|pharmacy)(-|$)/;

export function localNeed(place: Pick<PlaceInfo, "category" | "primaryType"> | null | undefined): { need: boolean; kind: string } | null {
  const kind = place?.category || place?.primaryType;
  if (!kind) return null;
  return { need: LOCAL_KINDS.test(slugify(kind)), kind };
}
