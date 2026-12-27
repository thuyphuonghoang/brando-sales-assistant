// Tín hiệu thương hiệu cho Team X từ kết quả Google (Serper): bài báo lớn / báo tỉnh, báo của đối thủ,
// hồ sơ mạng xã hội (entity) và nhu cầu khách local. Thuần logic, phần gọi Serper ở src/server/google/serper.ts.
// Chỉ kết quả khớp đúng khách (brand-match.ts) mới được đếm; trùng tên mà chưa chắc thì để riêng cho sales xác nhận.
import { matchBrand, type BrandIdentity } from "./brand-match";
import { slugify } from "./sheets-parse";
import type { PlaceInfo } from "./types";

export interface PressHit {
  title: string;
  url: string;
  source: string;
  date?: string;
}

/** Kết quả trùng tên nhưng chưa chắc là của khách, kèm điều sales cần kiểm tra. */
export interface UnsureHit {
  kind: "big" | "local" | "social" | "competitor";
  title: string;
  url: string;
  source: string;
  reason: string;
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
  /** Chưa chắc đúng thương hiệu, không tính vào các số trên. Thiếu trường = dữ liệu quét trước khi có bộ lọc. */
  unsure?: UnsureHit[];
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

export type NewsItem = { title?: string; link?: string; snippet?: string; date?: string; source?: string };
export type OrganicItem = { title?: string; link?: string; snippet?: string };

const toHit = (n: NewsItem): PressHit => ({ title: n.title ?? "", url: n.link ?? "", source: n.source || host(n.link ?? ""), ...(n.date ? { date: n.date } : {}) });

/** Chia bài báo đúng thương hiệu của khách thành báo lớn / báo tỉnh, bỏ trùng link. Bài chưa chắc để ở `unsure`. */
export function classifyPress(news: NewsItem[], brand: BrandIdentity): { big: PressHit[]; local: PressHit[]; unsure: UnsureHit[] } {
  const seen = new Set<string>();
  const out = { big: [] as PressHit[], local: [] as PressHit[], unsure: [] as UnsureHit[] };
  for (const n of news) {
    if (!n.link || seen.has(n.link)) continue;
    seen.add(n.link);
    const tier = pressTier(n.link);
    const m = matchBrand(`${n.title ?? ""} . ${n.snippet ?? ""}`, n.link, brand);
    if (!tier || m.status === "other") continue;
    const hit = toHit(n);
    if (m.status === "match") out[tier].push(hit);
    else out.unsure.push({ kind: tier, title: hit.title, url: hit.url, source: hit.source, reason: m.reason });
  }
  return out;
}

/** Hồ sơ mạng xã hội trong kết quả tìm tên thương hiệu (mỗi link một hồ sơ). */
export function socialProfiles(organic: OrganicItem[], brand: BrandIdentity): { profiles: { site: string; url: string }[]; unsure: UnsureHit[] } {
  const seen = new Set<string>();
  const profiles: { site: string; url: string }[] = [];
  const unsure: UnsureHit[] = [];
  for (const o of organic) {
    const site = o.link ? socialSite(o.link) : null;
    if (!site || !o.link || seen.has(o.link)) continue;
    seen.add(o.link);
    const m = matchBrand(`${o.title ?? ""} . ${o.snippet ?? ""}`, o.link, brand);
    if (m.status === "match") profiles.push({ site, url: o.link });
    else if (m.status === "unsure") unsure.push({ kind: "social", title: o.title ?? o.link, url: o.link, source: site, reason: m.reason });
  }
  return { profiles, unsure };
}

/** Bài báo nhắc đúng đối thủ (cũng phải khớp địa chỉ / điện thoại của đối thủ, không chỉ trùng tên). */
export function competitorPress(news: NewsItem[], competitors: BrandIdentity[]): { hits: (PressHit & { competitor: string })[]; unsure: UnsureHit[] } {
  const seen = new Set<string>();
  const hits: (PressHit & { competitor: string })[] = [];
  const unsure: UnsureHit[] = [];
  for (const n of news) {
    if (!n.link || seen.has(n.link)) continue;
    const found = competitors.map((c) => ({ name: c.names[0], m: matchBrand(`${n.title ?? ""} . ${n.snippet ?? ""}`, n.link, c) })).filter((x) => x.m.status !== "other");
    if (!found.length) continue;
    seen.add(n.link);
    const sure = found.find((x) => x.m.status === "match");
    const hit = toHit(n);
    if (sure) hits.push({ ...hit, competitor: sure.name });
    else unsure.push({ kind: "competitor", title: hit.title, url: hit.url, source: hit.source, reason: `Đối thủ ${found[0].name}: ${found[0].m.reason}` });
  }
  return { hits, unsure };
}

/** Ngành cần khách tới tận nơi (dịch vụ dùng tại chỗ) — đoán từ loại hình trên Google Maps. */
const LOCAL_KINDS =
  /(^|-)(spa|nail|salon|hair|barber|toc|tham-my|lam-dep|massage|nha-khoa|dental|dentist|phong-kham|clinic|benh-vien|hospital|sua-chua|repair|garage|rua-xe|car-wash|nha-hang|restaurant|quan-an|cafe|ca-phe|coffee|bar|pub|karaoke|gym|fitness|yoga|khach-san|hotel|homestay|resort|hostel|tiem-banh|bakery|bun|pho|com|lau|nuong|an-vat|mam-non|kindergarten|trung-tam|giat|laundry|thu-y|veterinary|pet|cua-hang|store|shop|sieu-thi|supermarket|nha-thuoc|pharmacy)(-|$)/;

export function localNeed(place: Pick<PlaceInfo, "category" | "primaryType"> | null | undefined): { need: boolean; kind: string } | null {
  const kind = place?.category || place?.primaryType;
  if (!kind) return null;
  return { need: LOCAL_KINDS.test(slugify(kind)), kind };
}
