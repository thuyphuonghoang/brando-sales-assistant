import "server-only";
// Khám website của khách: tải trang chủ (chỉ đọc, như một trình duyệt) + tốc độ điện thoại và máy tính từ Google PageSpeed.
// Không đăng nhập, không gửi form. Chặn địa chỉ nội bộ để URL do sales nhập không trỏ vào hạ tầng của mình.
import { lookup } from "node:dns/promises";
import { isIP } from "node:net";
import { pagespeedErrorMessage, parsePagespeed, type SpeedResult, type SpeedStrategy } from "@/lib/pagespeed";
import { analyzeHtml } from "@/lib/website";
import {
  countCtas,
  countHeadings,
  countPosts,
  dofollowOutCount,
  hasBlogSection,
  hasDmca,
  headingOk,
  imageUrls,
  isNonPostSitemap,
  isPostUrl,
  parseSitemap,
  stickyHint,
  type SiteSeo,
} from "@/lib/site-seo";
import type { WebsiteAudit } from "@/lib/types";
import { googleMode } from "./google";

const MAX_BYTES = 1_500_000;
const TIMEOUT_MS = 12_000;
const MAX_REDIRECTS = 5;

export function normalizeUrl(raw: string): URL | null {
  const s = raw.trim();
  if (!s) return null;
  // Có scheme khác http/https (ftp://, file://, javascript:…) → bỏ, không tự thêm https:// phía trước.
  if (/^[a-z][a-z0-9+.-]*:\/\//i.test(s) && !/^https?:\/\//i.test(s)) return null;
  if (/^(javascript|data|file|mailto|tel):/i.test(s)) return null;
  try {
    const u = new URL(/^https?:\/\//i.test(s) ? s : `https://${s}`);
    return u.protocol === "http:" || u.protocol === "https:" ? u : null;
  } catch {
    return null;
  }
}

/** IP nội bộ / loopback / link-local / metadata cloud → không được tải. */
export function isPrivateIp(ip: string): boolean {
  if (isIP(ip) === 4) {
    const [a, b] = ip.split(".").map(Number);
    return (
      a === 0 || a === 10 || a === 127 || (a === 169 && b === 254) || (a === 172 && b >= 16 && b <= 31) ||
      (a === 192 && b === 168) || (a === 100 && b >= 64 && b <= 127) || a >= 224
    );
  }
  const v = ip.toLowerCase();
  if (v.startsWith("::ffff:")) return isPrivateIp(v.slice(7));
  return v === "::" || v === "::1" || v.startsWith("fc") || v.startsWith("fd") || v.startsWith("fe8") || v.startsWith("fe9") || v.startsWith("fea") || v.startsWith("feb");
}

async function assertPublic(u: URL) {
  const host = u.hostname.replace(/^\[|\]$/g, "");
  if (host === "localhost" || host.endsWith(".local") || host.endsWith(".internal")) throw new Error("Địa chỉ nội bộ");
  const ips = isIP(host) ? [host] : (await lookup(host, { all: true })).map((r) => r.address);
  if (ips.length === 0 || ips.some(isPrivateIp)) throw new Error("Địa chỉ nội bộ");
}

async function readCapped(res: Response): Promise<string> {
  const reader = res.body?.getReader();
  if (!reader) return "";
  const chunks: Uint8Array[] = [];
  let size = 0;
  while (size < MAX_BYTES) {
    const { done, value } = await reader.read();
    if (done) break;
    chunks.push(value);
    size += value.length;
  }
  await reader.cancel().catch(() => {});
  return new TextDecoder("utf-8").decode(Buffer.concat(chunks));
}

async function fetchPage(start: URL, timeoutMs = TIMEOUT_MS): Promise<{ finalUrl: URL; status: number; html: string }> {
  let url = start;
  for (let i = 0; i <= MAX_REDIRECTS; i++) {
    await assertPublic(url);
    const res = await fetch(url, {
      redirect: "manual",
      signal: AbortSignal.timeout(timeoutMs),
      headers: { "User-Agent": "Mozilla/5.0 (compatible; BrandoSalesAssistant/1.0)", Accept: "text/html,application/xml,*/*;q=0.5" },
    });
    const loc = res.headers.get("location");
    if (res.status >= 300 && res.status < 400 && loc) {
      url = new URL(loc, url);
      if (url.protocol !== "http:" && url.protocol !== "https:") throw new Error("Chuyển hướng không hợp lệ");
      continue;
    }
    const type = res.headers.get("content-type") ?? "";
    const html = /html|xml|text\/plain/.test(type) || type === "" ? await readCapped(res) : "";
    return { finalUrl: url, status: res.status, html };
  }
  throw new Error("Quá nhiều chuyển hướng");
}

/** Chữ trong một bài viết (bỏ mã, menu), để kiểm tra bài có nói đúng khách không. Không đọc được → "". */
export async function fetchArticleText(raw: string): Promise<string> {
  const u = normalizeUrl(raw);
  if (!u) return "";
  try {
    const page = await fetchPage(u, 6_000);
    if (page.status >= 400) return "";
    // Chỉ lấy thân bài khi có thẻ <article>, tránh nhầm với danh sách "tin liên quan".
    const body = page.html.match(/<article\b[\s\S]*?<\/article>/i)?.[0] ?? page.html;
    return body
      .replace(/<(script|style|nav|footer|aside|header)\b[\s\S]*?<\/\1>/gi, " ")
      .replace(/<[^>]+>/g, " ")
      .replace(/&nbsp;/g, " ")
      .replace(/\s+/g, " ")
      .slice(0, 20_000);
  } catch {
    return "";
  }
}

/** Đo tốc độ bằng Google PageSpeed (mobile hoặc desktop). Chạy được không cần khoá nhưng giới hạn rất thấp; có PAGESPEED_API_KEY thì dùng. */
async function measureSpeed(url: string, strategy: SpeedStrategy): Promise<SpeedResult> {
  const key = process.env.PAGESPEED_API_KEY;
  const q = new URLSearchParams({ url, strategy, category: "performance" });
  if (key) q.set("key", key);
  try {
    const res = await fetch(`https://www.googleapis.com/pagespeedonline/v5/runPagespeed?${q}`, { signal: AbortSignal.timeout(60_000) });
    if (!res.ok) {
      console.error(`[pagespeed] ${strategy} ${res.status}`, (await res.text().catch(() => "")).slice(0, 200));
      return { score: null, error: pagespeedErrorMessage(res.status, !!key) };
    }
    return parsePagespeed(await res.json());
  } catch (e) {
    const timeout = (e as Error).name === "TimeoutError";
    return { score: null, error: timeout ? "PageSpeed đo quá lâu (trang tải rất chậm), thử lại sau." : "Không gọi được PageSpeed." };
  }
}

export async function auditWebsite(raw: string): Promise<WebsiteAudit> {
  const checkedAt = Date.now();
  const u = normalizeUrl(raw);
  const empty = { hasViewport: false, hasPhone: false, hasBooking: false, hasMenu: false, hasPrices: false, hasSchema: false, social: {}, wordCount: 0 };
  if (!u) return { url: raw, reachable: false, https: false, mobileScore: null, checkedAt, error: "Link website không hợp lệ", ...empty };
  if (googleMode() === "mock") return mockAudit(u.toString(), checkedAt);

  try {
    const [page, mobile, desktop] = await Promise.all([fetchPage(u), measureSpeed(u.toString(), "mobile"), measureSpeed(u.toString(), "desktop")]);
    const ok = page.status >= 200 && page.status < 400;
    const seo = ok ? await deepSeo(page.finalUrl, page.html).catch((e) => (console.error("[site-seo]", (e as Error).message), null)) : null;
    return {
      url: u.toString(),
      finalUrl: page.finalUrl.toString(),
      reachable: ok,
      https: page.finalUrl.protocol === "https:",
      status: page.status,
      mobileScore: mobile.score,
      speed: { mobile, desktop },
      checkedAt,
      ...(ok ? analyzeHtml(page.html) : empty),
      seo,
      ...(ok ? {} : { error: `Website trả về mã ${page.status}` }),
    };
  } catch (e) {
    const msg = (e as Error).message;
    return {
      url: u.toString(),
      reachable: false,
      https: u.protocol === "https:",
      mobileScore: null,
      checkedAt,
      error: msg === "Địa chỉ nội bộ" ? "Link trỏ tới địa chỉ nội bộ, không kiểm tra" : "Không mở được website (sai link, web chết hoặc quá chậm)",
      ...empty,
    };
  }
}

const DEEP_TIMEOUT = 8_000;
const MAX_CHILD_SITEMAPS = 12;

/** Tải một URL (sitemap, robots, trang con); lỗi hoặc mã ≥ 400 → "". */
async function getText(url: string): Promise<string> {
  try {
    const r = await fetchPage(new URL(url), DEEP_TIMEOUT);
    return r.status >= 200 && r.status < 400 ? r.html : "";
  } catch {
    return "";
  }
}

/** Ảnh lỗi: mã ≥ 400 hoặc không tải được (sau khi chặn địa chỉ nội bộ). */
async function imageBroken(url: string): Promise<boolean> {
  try {
    const u = new URL(url);
    await assertPublic(u);
    let res = await fetch(u, { method: "HEAD", redirect: "follow", signal: AbortSignal.timeout(DEEP_TIMEOUT) });
    // Một số máy chủ không nhận HEAD → thử GET.
    if (res.status === 405 || res.status === 403) res = await fetch(u, { redirect: "follow", signal: AbortSignal.timeout(DEEP_TIMEOUT) });
    await res.body?.cancel().catch(() => {});
    return res.status >= 400;
  } catch (e) {
    return (e as Error).message !== "Địa chỉ nội bộ";
  }
}

/** Khám sâu cho Team X: sitemap (đếm bài), heading trang chủ + 5 trang, CTA, ảnh lỗi, DMCA, link dofollow, menu cố định. */
async function deepSeo(home: URL, html: string): Promise<SiteSeo> {
  const origin = home.origin;
  const robots = await getText(`${origin}/robots.txt`);
  const declared = [...robots.matchAll(/^\s*sitemap:\s*(\S+)/gim)].map((m) => m[1]);
  const roots = declared.length ? declared.slice(0, 3) : [`${origin}/sitemap.xml`, `${origin}/sitemap_index.xml`];

  const bySitemap: { sitemap: string; pages: string[] }[] = [];
  const children: string[] = [];
  (await Promise.all(roots.map(getText))).forEach((xml, i) => {
    const { pages, sitemaps } = parseSitemap(xml);
    if (pages.length) bySitemap.push({ sitemap: roots[i], pages });
    children.push(...sitemaps);
  });
  // Sitemap index: đọc các sitemap con (bỏ sitemap ảnh, sản phẩm, danh mục… để đỡ thời gian).
  const wanted = [...new Set(children)].filter((c) => !isNonPostSitemap(c)).slice(0, MAX_CHILD_SITEMAPS);
  const childXml = await Promise.all(wanted.map(getText));
  childXml.forEach((xml, i) => {
    const { pages } = parseSitemap(xml);
    if (pages.length) bySitemap.push({ sitemap: wanted[i], pages });
  });
  const allPages = bySitemap.flatMap((b) => b.pages);
  const { posts, total } = countPosts(bySitemap);

  // Heading: trang chủ + tối đa 5 trang trong sitemap (ưu tiên 1 bài viết + các trang khác).
  const sample = [...new Set([allPages.find(isPostUrl), ...allPages.filter((p) => !isPostUrl(p))].filter((p): p is string => !!p && p !== home.toString()))].slice(0, 5);
  const pageHtml = await Promise.all(sample.map(getText));
  const checked = [{ url: home.toString(), html }, ...sample.map((url, i) => ({ url, html: pageHtml[i] })).filter((p) => p.html)];
  const headingIssues = checked
    .map((p) => ({ url: p.url, ...countHeadings(p.html) }))
    .filter((c) => !headingOk(c));

  const imgs = imageUrls(html, home.toString());
  const broken = await Promise.all(imgs.map(imageBroken));
  const cta = countCtas(html);
  return {
    postCount: total ? posts : null,
    sitemapUrls: total,
    hasBlog: hasBlogSection(html, allPages),
    pagesChecked: checked.length,
    headingIssues,
    ctaCount: cta.count,
    ctaKinds: cta.kinds,
    imagesChecked: imgs.length,
    brokenImages: imgs.filter((_, i) => broken[i]),
    dmca: hasDmca(html),
    dofollowOut: dofollowOutCount(html, home.hostname),
    sticky: stickyHint(html),
  };
}

function mockAudit(url: string, checkedAt: number): WebsiteAudit {
  return {
    url,
    finalUrl: url,
    reachable: true,
    https: url.startsWith("https:"),
    status: 200,
    title: "Trang mẫu (chế độ phát triển)",
    hasViewport: true,
    hasPhone: true,
    hasBooking: false,
    hasMenu: true,
    hasPrices: false,
    hasSchema: false,
    social: { facebook: "https://facebook.com/mau" },
    wordCount: 420,
    mobileScore: 48,
    speed: { mobile: { score: 48, lcpMs: 5200 }, desktop: { score: 82, lcpMs: 1900 } },
    seo: {
      postCount: 37,
      sitemapUrls: 52,
      hasBlog: true,
      pagesChecked: 6,
      headingIssues: [{ url: `${url.replace(/\/$/, "")}/lien-he`, h1: 0, h2: 1 }],
      ctaCount: 1,
      ctaKinds: ["Gọi điện"],
      imagesChecked: 12,
      brokenImages: [`${url.replace(/\/$/, "")}/wp-content/uploads/anh-loi.jpg`],
      dmca: false,
      dofollowOut: 3,
      sticky: true,
    },
    checkedAt,
  };
}
