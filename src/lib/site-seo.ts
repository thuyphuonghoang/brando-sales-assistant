// Khám website sâu cho Team X (thuần logic, test được). Phần tải trang / sitemap nằm ở src/server/website.ts.
// Mỗi hàm đọc HTML hoặc sitemap thô và trả về con số để chấm theo tab "X - Tiêu chí".

/** Kết quả khám website cho Team X (lưu trong WebsiteAudit.seo). Trường null = không đo được, sales nhập tay. */
export interface SiteSeo {
  /** Số bài viết đếm từ sitemap.xml; null khi không đọc được sitemap. */
  postCount: number | null;
  /** Tổng số URL trong sitemap (để giải thích con số trên). */
  sitemapUrls: number;
  hasBlog: boolean;
  /** Số trang đã kiểm tra heading (trang chủ + tối đa 5 trang trong sitemap). */
  pagesChecked: number;
  /** Trang lỗi heading: thiếu H1, nhiều H1 hoặc không có H2. */
  headingIssues: { url: string; h1: number; h2: number }[];
  ctaCount: number;
  ctaKinds: string[];
  imagesChecked: number;
  brokenImages: string[];
  dmca: boolean;
  /** Số link dofollow trỏ ra domain khác trên trang chủ. */
  dofollowOut: number;
  /** Đoán từ mã trang: thanh menu cố định khi cuộn. */
  sticky: boolean;
}

/** Đọc sitemap.xml hoặc sitemap index: danh sách <loc> của trang và của sitemap con. */
export function parseSitemap(xml: string): { pages: string[]; sitemaps: string[] } {
  const locs = (block: string) => [...block.matchAll(/<loc>\s*(?:<!\[CDATA\[)?\s*([^<\]\s]+)\s*(?:\]\]>)?\s*<\/loc>/gi)].map((m) => m[1].replace(/&amp;/g, "&"));
  const sitemaps = [...xml.matchAll(/<sitemap>([\s\S]*?)<\/sitemap>/gi)].flatMap((m) => locs(m[1]));
  const pages = [...xml.matchAll(/<url>([\s\S]*?)<\/url>/gi)].flatMap((m) => locs(m[1]));
  return { pages, sitemaps };
}

/** Sitemap con chứa bài viết (WordPress: post-sitemap.xml; Rank Math, Yoast; Haravan: blogs). */
export const isPostSitemap = (url: string) => /(post|blog|article|news|tin-tuc|bai-viet)[^/]*sitemap|sitemap[^/]*(post|blog|article|news)/i.test(url);
/** Sitemap con không phải bài viết (trang, sản phẩm, danh mục, ảnh…) — bỏ qua khi đếm bài. */
export const isNonPostSitemap = (url: string) => /(page|product|category|tag|author|image|video|collection|store|location)[^/]*sitemap|sitemap[^/]*(page|product|category|tag|author|image|video|collection)/i.test(url);

const POST_PATH = /\/(blog|blogs|tin-tuc|tintuc|news|bai-viet|baiviet|kien-thuc|cam-nang|goc-chia-se|chia-se|tu-van|post|posts|article|articles)\/[^/?#]+/i;
const DATE_PATH = /\/(19|20)\d{2}\/\d{1,2}\/[^/?#]+/;

/** URL trông giống một bài viết (có thư mục blog/tin tức, hoặc đường dẫn ngày tháng). */
export const isPostUrl = (url: string) => POST_PATH.test(url) || DATE_PATH.test(url);

/**
 * Đếm bài viết: URL trong sitemap con dạng "post" tính hết; URL ở sitemap thường tính khi đường dẫn giống bài viết.
 * `bySitemap` = danh sách URL theo từng file sitemap đã đọc.
 */
export function countPosts(bySitemap: { sitemap: string; pages: string[] }[]): { posts: number; total: number } {
  const seen = new Set<string>();
  let posts = 0;
  let total = 0;
  for (const { sitemap, pages } of bySitemap) {
    for (const p of pages) {
      if (seen.has(p)) continue;
      seen.add(p);
      total++;
      if (isPostSitemap(sitemap) || (!isNonPostSitemap(sitemap) && isPostUrl(p))) posts++;
    }
  }
  return { posts, total };
}

const stripScripts = (html: string) => html.replace(/<script[\s\S]*?<\/script>/gi, " ").replace(/<style[\s\S]*?<\/style>/gi, " ");

export function countHeadings(html: string): { h1: number; h2: number } {
  const h = stripScripts(html);
  return { h1: (h.match(/<h1[\s>]/gi) ?? []).length, h2: (h.match(/<h2[\s>]/gi) ?? []).length };
}

export const headingOk = (c: { h1: number; h2: number }) => c.h1 === 1 && c.h2 > 0;

/** Có mục blog / tin tức: link trong menu hoặc URL bài viết trong sitemap. */
export function hasBlogSection(html: string, sitemapPages: string[] = []): boolean {
  const links = [...html.matchAll(/<a\b[^>]*href=["']([^"']+)["'][^>]*>([\s\S]*?)<\/a>/gi)];
  const blogLink = links.some(([, href, label]) => /\/(blog|blogs|tin-tuc|tintuc|news|bai-viet|kien-thuc|cam-nang)(\/|$|\?)/i.test(href) || /^\s*(blog|tin tức|bài viết|kiến thức|cẩm nang)\s*$/i.test(label.replace(/<[^>]+>/g, "")));
  return blogLink || sitemapPages.some(isPostUrl);
}

const CTA_KINDS: [string, RegExp][] = [
  ["Gọi điện", /href=["']tel:/gi],
  ["Zalo", /href=["'][^"']*zalo\.me[^"']*["']/gi],
  ["Messenger", /href=["'][^"']*(m\.me|messenger\.com)[^"']*["']/gi],
  ["Form", /<form\b/gi],
  ["Đặt lịch / đặt bàn", /<(a|button)\b[^>]*>[^<]{0,40}(đặt lịch|đặt bàn|đặt phòng|đặt hẹn|book now|đăng ký|nhận tư vấn|liên hệ ngay)[^<]{0,40}<\/(a|button)>/gi],
];

/** Đếm nút kêu gọi hành động trên trang: gọi, Zalo, Messenger, form, nút đặt lịch / đăng ký. */
export function countCtas(html: string): { count: number; kinds: string[] } {
  const h = stripScripts(html);
  let count = 0;
  const kinds: string[] = [];
  for (const [k, re] of CTA_KINDS) {
    const n = (h.match(re) ?? []).length;
    if (n) {
      count += n;
      kinds.push(k);
    }
  }
  return { count, kinds };
}

/** Ảnh trên trang (src tuyệt đối), bỏ ảnh data: và ảnh lazy giữ chỗ. */
export function imageUrls(html: string, base: string, max = 15): string[] {
  const out = new Set<string>();
  for (const m of stripScripts(html).matchAll(/<img\b[^>]*>/gi)) {
    const tag = m[0];
    const src = tag.match(/\b(?:data-src|data-lazy-src|src)=["']([^"']+)["']/i)?.[1];
    if (!src || src.startsWith("data:")) continue;
    try {
      const u = new URL(src, base);
      if (u.protocol === "http:" || u.protocol === "https:") out.add(u.toString());
    } catch {
      /* bỏ src lỗi cú pháp */
    }
    if (out.size >= max) break;
  }
  return [...out];
}

export const hasDmca = (html: string) => /dmca\.com/i.test(html);

/** Link dofollow ra domain khác (không có rel nofollow / sponsored / ugc). */
export function dofollowOutCount(html: string, host: string): number {
  const own = host.replace(/^www\./, "");
  let n = 0;
  for (const m of html.matchAll(/<a\b[^>]*>/gi)) {
    const tag = m[0];
    const href = tag.match(/href=["'](https?:\/\/[^"']+)["']/i)?.[1];
    if (!href) continue;
    let h: string;
    try {
      h = new URL(href).hostname.replace(/^www\./, "");
    } catch {
      continue;
    }
    if (h === own || h.endsWith("." + own)) continue;
    if (/rel=["'][^"']*(nofollow|sponsored|ugc)/i.test(tag)) continue;
    n++;
  }
  return n;
}

/** Đoán menu cố định: header/nav có class sticky/fixed, hoặc CSS position: sticky|fixed cho header/nav/menu. */
export function stickyHint(html: string): boolean {
  if (/<(header|nav|div)\b[^>]*class=["'][^"']*(sticky|fixed-top|is-fixed|header-fixed|fixed-header|navbar-fixed)[^"']*["']/i.test(html)) return true;
  const css = [...html.matchAll(/<style[^>]*>([\s\S]*?)<\/style>/gi)].map((m) => m[1]).join("\n");
  return /(header|nav|menu)[^{}]{0,80}\{[^}]*position\s*:\s*(sticky|fixed)/i.test(css);
}
