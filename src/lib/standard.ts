// Chấm điểm theo Bộ chuẩn (tab Tiêu chí) và gợi ý case (tab Case). Thuần logic, dùng chung server + client.
// Ngưỡng đọc thẳng từ chữ trong sheet ("< 100", "100 - 500", "Top 10"), sửa sheet là đổi cách chấm.
// Tiêu chí không đo tự động được thì dùng giá trị sales nhập; thiếu cả hai → "Không rõ", không đoán.
import { describeLangs, langStats, matchAreaOption, suggestArea } from "./area";
import { describeHint } from "./ota-hints";
import { lowShare, pct, replyShare } from "./outscraper";
import { defaultSpeedLevel, formatLcp } from "./pagespeed";
import { missingGroups } from "./photo-audit";
import { localNeed, type UnsureHit } from "./brand-signals";
import { seoNumber } from "./seo-metrics";
import { slugify } from "./sheets-parse";
import type { CaseDef, CaseMatch, CaseSuggestion, Client, Criterion, CriterionLevel, CriterionResult } from "./types";

const LEVELS: CriterionLevel[] = ["Yếu", "Trung bình", "Mạnh"];

// ---------- Ngưỡng dạng số ----------
export interface Range {
  min: number; // bao gồm
  max: number; // bao gồm
}

/** "1.000" → 1000, "4.0" → 4, "3,5" → 3.5 */
export function parseNum(s: string): number {
  const t = s.trim();
  if (/^\d{1,3}(\.\d{3})+$/.test(t)) return Number(t.replace(/\./g, ""));
  return Number(t.replace(",", "."));
}

const NUM = String.raw`(\d+(?:[.,]\d+)*)`;

/** Đọc các khoảng số trong một ô ngưỡng; nhiều khoảng phân cách bằng ";". Ô chỉ có chữ → []. */
export function parseRanges(cellText: string): Range[] {
  const out: Range[] = [];
  for (const raw of cellText.split(";")) {
    const seg = raw.trim().toLowerCase();
    let m: RegExpMatchArray | null;
    if ((m = seg.match(new RegExp(`^(?:top\\s*)?${NUM}\\s*-\\s*${NUM}`)))) out.push({ min: parseNum(m[1]), max: parseNum(m[2]) });
    else if ((m = seg.match(new RegExp(`^<\\s*${NUM}`)))) out.push({ min: -Infinity, max: parseNum(m[1]) - 1e-9 });
    else if ((m = seg.match(new RegExp(`^>\\s*${NUM}`)))) out.push({ min: parseNum(m[1]) + 1e-9, max: Infinity });
    else if ((m = seg.match(new RegExp(`^top\\s*${NUM}$`)))) out.push({ min: 0, max: parseNum(m[1]) });
    else if ((m = seg.match(new RegExp(`^${NUM}$`)))) out.push({ min: parseNum(m[1]), max: parseNum(m[1]) });
  }
  return out.filter((r) => Number.isFinite(r.min) || Number.isFinite(r.max));
}

const inRanges = (v: number, rs: Range[]) => rs.some((r) => v >= r.min && v <= r.max);

/**
 * Tiêu chí có ngưỡng số: ít nhất 2 ô Yếu/Trung bình/Mạnh đọc được khoảng số. Chỉ 1 ô có số (vd. MAP-POST
 * "< 1 bài/tháng" nhưng các mức khác là chữ) thì coi là tiêu chí chọn mức, tránh nhập lẫn đơn vị.
 */
export function isNumeric(c: Criterion): boolean {
  return [c.weak, c.mid, c.strong].filter((x) => parseRanges(x).length > 0).length >= 2;
}

/** Xếp mức cho một giá trị số. Không thuộc khoảng nào → null (sheet chưa có mức, vd. TRIP-REV 51–100). */
export function levelForNumber(c: Criterion, v: number): CriterionLevel | null {
  if (inRanges(v, parseRanges(c.strong))) return "Mạnh";
  if (inRanges(v, parseRanges(c.weak))) return "Yếu";
  if (inRanges(v, parseRanges(c.mid))) return "Trung bình";
  return null;
}

/** Các mức sales chọn được cho tiêu chí dạng chữ: chỉ những mức sheet có mô tả. */
export function levelOptions(c: Criterion): { level: CriterionLevel; text: string }[] {
  return LEVELS.map((level, i) => ({ level, text: [c.weak, c.mid, c.strong][i] })).filter((o) => o.text);
}

/** Tiêu chí phân loại (vd. AREA): ghi chú dạng "Phân loại: a, b, c". */
export function categoryOptions(c: Criterion): string[] {
  const m = c.note.match(/phân loại\s*:\s*(.+)$/i);
  return m ? m[1].split(",").map((s) => s.trim()).filter(Boolean) : [];
}

// ---------- Đo tự động từ dữ liệu Google Maps đã thu thập ----------
type Auto = { level?: CriterionLevel; num?: number; value?: string; evidence: string; category?: string; hint?: string };

/** Tên Map vi phạm: viết hoa toàn bộ hoặc nhồi từ khóa (nhiều dấu ngăn cách). */
export function nameViolates(name: string): boolean {
  const letters = name.replace(/[^\p{L}]/gu, "");
  const allCaps = letters.length >= 4 && letters === letters.toUpperCase() && letters !== letters.toLowerCase();
  const separators = (name.match(/[|,\-–]/g) ?? []).length;
  return allCaps || separators >= 3;
}

/** Tiêu chí website (mã WEB-*): tự chấm từ kết quả khám website nếu tab Tiêu chí có các mã này. */
function websiteValue(c: Criterion, client: Client): Auto | null {
  const w = client.website;
  if (c.code === "WEB-EXIST") {
    if (w?.reachable) return { level: "Mạnh", value: "Có", evidence: `Khám website: ${w.finalUrl ?? w.url}` };
    if (w && !w.reachable) return { level: "Yếu", value: "Không mở được", evidence: `Website ${w.url} không truy cập được` };
    if (client.place && !client.place.website && !client.inputs.website) return { level: "Yếu", value: "Chưa có", evidence: "Hồ sơ Google Maps không có website, sales chưa nhập link" };
    return null;
  }
  if (!w || !w.reachable) return null;
  const yesNo = (ok: boolean, what: string) => ({ level: (ok ? "Mạnh" : "Yếu") as CriterionLevel, value: ok ? "Có" : "Chưa có", evidence: `Khám website: ${what}` });
  switch (c.code) {
    case "WEB-SSL":
      return yesNo(w.https, "HTTPS");
    case "WEB-MOBILE":
    case "WEB-DESKTOP": {
      const mobile = c.code === "WEB-MOBILE";
      const r = mobile ? (w.speed?.mobile ?? { score: w.mobileScore }) : w.speed?.desktop;
      if (r?.score == null) return null;
      const lcp = r.lcpMs != null ? `, tải nội dung chính ${formatLcp(r.lcpMs)}` : "";
      return {
        num: r.score,
        // Sheet chưa ghi ngưỡng số → dùng ngưỡng Google (≥ 90 Mạnh, 50–89 Trung bình, < 50 Yếu).
        level: isNumeric(c) ? undefined : defaultSpeedLevel(r.score),
        value: `${r.score}/100${lcp}`,
        evidence: `Google PageSpeed (${mobile ? "điện thoại" : "máy tính"})`,
      };
    }
    case "WEB-BOOK":
      return yesNo(w.hasBooking, "nút đặt bàn / đặt lịch");
    case "WEB-MENU":
      return yesNo(w.hasMenu && w.hasPrices, "menu có giá dạng chữ");
    case "WEB-PHONE":
      return yesNo(w.hasPhone, "số điện thoại / nút gọi");
    case "WEB-SCHEMA":
      return yesNo(w.hasSchema, "khai báo doanh nghiệp (schema)");
    default:
      return siteSeoValue(c, client);
  }
}

/** Tiêu chí website của Team X, đọc từ phần khám sâu (sitemap, heading, CTA, ảnh, DMCA, link, menu). */
function siteSeoValue(c: Criterion, client: Client): Auto | null {
  const s = client.website?.seo;
  if (!s) return null;
  const ev = (what: string) => `Khám website: ${what}`;
  switch (c.code) {
    case "WEB-POSTS":
      return s.postCount == null
        ? null
        : { num: s.postCount, value: `${s.postCount} bài`, evidence: ev(`đếm URL bài viết trong sitemap (${s.sitemapUrls} URL)`) };
    case "WEB-BLOG":
      return { level: s.hasBlog ? "Mạnh" : "Yếu", value: s.hasBlog ? "Có" : "Chưa có", evidence: ev("menu và sitemap có mục blog / tin tức") };
    case "WEB-HEADING": {
      const bad = s.headingIssues;
      return {
        level: bad.length ? "Yếu" : "Mạnh",
        value: bad.length ? `${bad.length}/${s.pagesChecked} trang lỗi heading` : `${s.pagesChecked} trang đều có 1 H1 và có H2`,
        evidence: bad.length ? ev(bad.slice(0, 3).map((b) => `${b.url} (${b.h1} H1, ${b.h2} H2)`).join("; ")) : ev("trang chủ và các trang trong sitemap"),
      };
    }
    case "WEB-CTA":
      return { num: s.ctaCount, value: `${s.ctaCount} nút${s.ctaKinds.length ? ` (${s.ctaKinds.join(", ")})` : ""}`, evidence: ev("nút gọi, Zalo, Messenger, form, đặt lịch trên trang chủ") };
    case "WEB-IMG":
      return {
        level: s.brokenImages.length ? "Yếu" : "Mạnh",
        value: s.brokenImages.length ? `${s.brokenImages.length}/${s.imagesChecked} ảnh lỗi` : `${s.imagesChecked} ảnh đều tải được`,
        evidence: s.brokenImages.length ? ev(s.brokenImages.slice(0, 3).join(", ")) : ev("tải thử ảnh trên trang chủ"),
      };
    case "WEB-DMCA":
      return { level: s.dmca ? "Mạnh" : "Yếu", value: s.dmca ? "Đã đăng ký" : "Chưa thấy huy hiệu DMCA", evidence: ev("tìm link dmca.com trên trang chủ") };
    case "WEB-OUTLINK":
      return { num: s.dofollowOut, value: `${s.dofollowOut} link dofollow ra ngoài`, evidence: ev("trang chủ") };
    case "WEB-STICKY":
      return { level: s.sticky ? "Mạnh" : "Yếu", value: s.sticky ? "Có vẻ cố định" : "Có vẻ không cố định", evidence: "Đoán từ mã trang — sales mở web cuộn thử, sai thì chọn lại" };
    default:
      return null;
  }
}

/** Số của một tiêu chí: sales nhập, rồi số Claude quét, rồi số app tự đo (nếu có). */
function numberOf(code: string, client: Client, auto: (code: string) => number | undefined): number | null {
  const typed = client.business?.criteria?.[code];
  if (typed && Number.isFinite(parseNum(typed))) return parseNum(typed);
  return client.scan?.values?.[code]?.num ?? auto(code) ?? null;
}

/** Team X: tiêu chí suy từ Google News / Google (Serper), Maps và các tiêu chí khác. */
function brandValue(c: Criterion, client: Client): Auto | null {
  const b = client.brandSignals;
  const list = (hits: { title: string; source: string }[]) => hits.slice(0, 3).map((h) => `${h.source}: ${h.title}`).join(" · ");
  const pressNum = (code: string) => (code === "PRESS-BIG" ? b?.pressBig.length : code === "PRESS-LOCAL" ? b?.pressLocal.length : undefined);
  const waiting = (kind: UnsureHit["kind"]) => b?.unsure?.filter((u) => u.kind === kind).length ?? 0;
  const askSales = (n: number, what: string) => `⚠️ ${n} ${what} trùng tên nhưng chưa chắc của khách, app chưa tính — mở mục “Cần xác nhận đúng thương hiệu” để kiểm tra`;
  switch (c.code) {
    case "PRESS-BIG":
    case "PRESS-LOCAL": {
      if (!b || b.error) return null;
      const hits = c.code === "PRESS-BIG" ? b.pressBig : b.pressLocal;
      const n = waiting(c.code === "PRESS-BIG" ? "big" : "local");
      // Tính cả bài chưa chắc mà mức vẫn vậy thì chấm được; khác mức thì để sales xác nhận, không tự chấm.
      const settled = !n || levelForNumber(c, hits.length) === levelForNumber(c, hits.length + n);
      return {
        ...(settled ? { num: hits.length } : {}),
        ...(n ? { hint: askSales(n, "bài") } : {}),
        value: `${hits.length} bài${hits.length ? ` — ${list(hits)}` : ""}`,
        evidence: `Google News tìm "${b.query}" (số tối thiểu, sales sửa nếu khách cho biết thêm)`,
      };
    }
    case "PRESS-RECENT": {
      if (!b || b.error) return null;
      const all = [...b.pressBig, ...b.pressLocal];
      if (!all.length) return null;
      return { value: list(all), evidence: "Google News", hint: "Hỏi khách thời gian đăng và giá đã book, khi tư vấn chọn đầu báo khách chưa đăng" };
    }
    case "ENTITY": {
      if (!b || b.error) return null;
      const n = b.socialProfiles.length;
      const w = waiting("social");
      const sites = [...new Set(b.socialProfiles.map((p) => p.site))].join(", ");
      return n + w < 5
        ? { level: "Yếu", value: `${n} hồ sơ trong 20 kết quả Google${sites ? ` (${sites})` : ""}`, evidence: "Tìm đúng tên thương hiệu trên Google: rất ít hồ sơ mạng xã hội, gần như chắc dưới 100 entity" }
        : { value: `${n} hồ sơ trong 20 kết quả Google${sites ? ` (${sites})` : ""}`, evidence: "Tìm đúng tên thương hiệu trên Google", hint: w ? askSales(w, "hồ sơ") : "Có thể đã làm entity — sales kiểm tra số entity thực tế rồi chọn mức" };
    }
    case "COMP-PRESS": {
      if (!b || b.error || b.competitorPress == null) return null;
      const opts = categoryOptions(c);
      const has = b.competitorPress.length > 0;
      const w = waiting("competitor");
      if (!has && w) return { value: `Chưa rõ: ${w} bài trùng tên đối thủ`, evidence: "Google News 6 tháng gần đây", hint: askSales(w, "bài") };
      const cat = opts.find((o) => slugify(o) === (has ? "co" : "khong"));
      return cat
        ? {
            category: cat,
            value: has ? `Gợi ý: Có — ${b.competitorPress.slice(0, 3).map((p) => `${p.competitor} (${p.source})`).join(", ")}` : "Gợi ý: Không",
            evidence: "Google News 6 tháng gần đây, tìm tên 3 đối thủ gần trên Maps — sales chọn để xác nhận",
          }
        : null;
    }
    case "BUDGET-SIGN": {
      const big = numberOf("PRESS-BIG", client, pressNum);
      const local = numberOf("PRESS-LOCAL", client, pressNum);
      if (big == null && local == null) return null;
      // Còn bài chưa xác nhận có thể đổi kết quả thì chưa gợi ý ngân sách.
      const typedPress = (code: string) => !!client.business?.criteria?.[code]?.trim();
      const maxBig = (big ?? 0) + (typedPress("PRESS-BIG") ? 0 : waiting("big"));
      const maxLocal = (local ?? 0) + (typedPress("PRESS-LOCAL") ? 0 : waiting("local"));
      const yes = (big ?? 0) > 3 || (local ?? 0) > 10;
      if (!yes && (maxBig > 3 || maxLocal > 10)) return { value: "Chưa rõ", evidence: `Mới chắc ${big ?? 0} bài báo lớn, ${local ?? 0} bài báo tỉnh`, hint: askSales(waiting("big") + waiting("local"), "bài") };
      const opts = categoryOptions(c);
      const cat = opts.find((o) => slugify(o).startsWith(yes ? "co" : "chua"));
      return cat ? { category: cat, value: `Gợi ý: ${cat}`, evidence: `Tính từ ${big ?? "?"} bài báo lớn, ${local ?? "?"} bài báo tỉnh / linkdo (có ngân sách khi trên 3 báo lớn hoặc trên 10 báo tỉnh)` } : null;
    }
    case "SEO-BL-RATIO": {
      const auto = (code: string) => seoNumber(code, client.seoMetrics);
      const bl = numberOf("SEO-BACKLINK", client, auto);
      const tr = numberOf("SEO-TRAFFIC", client, auto);
      if (bl == null || !tr) return null;
      const r = Math.round((bl / tr) * 10) / 10;
      const source = (code: string) => (client.business?.criteria?.[code]?.trim() ? "sales nhập" : client.scan?.values?.[code]?.num != null ? "Claude quét" : "DataForSEO");
      const used = [source("SEO-BACKLINK"), source("SEO-TRAFFIC")];
      const from = ["sales nhập", "Claude quét", "DataForSEO"].filter((x) => used.includes(x)).join(" và ");
      return { num: r, value: `${r} backlink / 1 traffic`, evidence: `Tính từ ${fmtInt(bl)} backlink và ${fmtInt(tr)} traffic (${from})` };
    }
    case "LOCAL-NEED": {
      const l = localNeed(client.place);
      const opts = categoryOptions(c);
      const cat = l && opts.find((o) => slugify(o) === (l.need ? "co" : "khong"));
      return cat ? { category: cat, value: `Gợi ý: ${cat}`, evidence: `Loại hình trên Google Maps: ${l!.kind} — sales chọn để xác nhận` } : null;
    }
    default:
      return null;
  }
}

const fmtInt = (n: number) => n.toLocaleString("vi-VN");

/** Team X: DR / AS, traffic tự nhiên, backlink của website từ DataForSEO. Sales nhập số Ahrefs / Semrush thì ghi đè. */
function seoValue(c: Criterion, client: Client): Auto | null {
  const m = client.seoMetrics;
  const n = seoNumber(c.code, m);
  if (!m || n == null) return null;
  switch (c.code) {
    case "SEO-DR":
    case "SEO-AS":
      return {
        num: n,
        value: `${n}/100${m.referringDomains != null ? ` · ${fmtInt(m.referringDomains)} domain trỏ về` : ""}`,
        evidence: `Điểm uy tín domain ${m.domain} của DataForSEO (gần với ${c.code === "SEO-DR" ? "DR Ahrefs" : "AS Semrush"}, không trùng số) — có số ${c.code === "SEO-DR" ? "Ahrefs" : "Semrush"} thì nhập đè`,
      };
    case "SEO-TRAFFIC":
      return {
        num: n,
        value: `${fmtInt(n)} lượt/tháng${m.keywords != null ? ` · ${fmtInt(m.keywords)} từ khóa, ${fmtInt(m.top10 ?? 0)} từ khóa top 10` : ""}`,
        evidence: `Traffic tự nhiên ước tính tại Việt Nam của ${m.domain} (DataForSEO)`,
      };
    case "SEO-BACKLINK":
      return {
        num: n,
        value: `${fmtInt(n)} backlink${m.referringDomains != null ? ` từ ${fmtInt(m.referringDomains)} domain` : ""}${m.spamScore != null ? ` · điểm spam ${m.spamScore}/100` : ""}`,
        evidence: `Backlink đang sống của ${m.domain} (DataForSEO)`,
      };
    case "SEO-RD":
      return { num: n, value: `${fmtInt(n)} domain`, evidence: `Domain trỏ về ${m.domain} (DataForSEO)` };
    default:
      return null;
  }
}

/** Số review trung vị của các đối thủ gần (để biết mức cạnh tranh khu vực). */
export function competitorMedian(client: Client): { median: number; n: number } | null {
  const xs = (client.competitors ?? []).map((p) => p.reviewCount).filter((n): n is number => n != null).sort((a, b) => a - b);
  if (!xs.length) return null;
  const mid = Math.floor(xs.length / 2);
  return { median: xs.length % 2 ? xs[mid] : Math.round((xs[mid - 1] + xs[mid]) / 2), n: xs.length };
}

/** Chữ review đọc được: Outscraper (≈20 review mới nhất) nếu có, không thì 5 review của Places. */
function reviewTexts(client: Client): { texts: string[]; from: string } {
  const out = client.mapsExtra?.reviews?.map((r) => r.text).filter((t) => t.trim());
  if (out?.length) return { texts: out, from: `${out.length} review mới nhất (Outscraper)` };
  const pl = (client.place?.recentReviews ?? []).map((r) => r.text).filter((t) => t.trim());
  return { texts: pl, from: `${pl.length} review gần đây (Google Places)` };
}

export function foreignShare(client: Client): number | null {
  const s = langStats(reviewTexts(client).texts);
  return s.total >= 3 ? s.foreign / s.total : null;
}

const fmtDate = (ms: number) => new Date(ms).toLocaleDateString("vi-VN");

function mapsValue(c: Criterion, client: Client): Auto | null {
  const p = client.place;
  const x = client.mapsExtra;
  switch (c.code) {
    case "MAP-REV": {
      if (p?.reviewCount == null) return null;
      const m = competitorMedian(client);
      return {
        num: p.reviewCount,
        value: `${p.reviewCount} review`,
        evidence: `Google Places API${m ? ` · ${m.n} đối thủ gần có trung vị ${m.median} review (${p.reviewCount >= m.median ? "ngang hoặc hơn" : "kém"} đối thủ)` : ""}`,
      };
    }
    case "MAP-RATING":
      return p?.rating != null ? { num: p.rating, value: `${p.rating} sao`, evidence: "Google Places API" } : null;
    case "MAP-BOOK": {
      if (!p && !x) return null;
      const links = x?.bookingLinks ?? [];
      const has = !!p?.actionButtons?.includes("Đặt chỗ") || links.length > 0;
      return { level: has ? "Mạnh" : "Yếu", value: has ? "Có" : "Chưa có", evidence: links.length ? `Link đặt chỗ trên Maps: ${links.slice(0, 2).join(", ")}` : "Nút hành động trên hồ sơ Google" };
    }
    case "MAP-NAME": {
      if (!p) return null;
      const bad = nameViolates(p.name);
      return { level: bad ? "Yếu" : "Mạnh", value: p.name, evidence: bad ? "Tên viết hoa toàn bộ hoặc nhồi từ khóa" : "Không thấy dấu hiệu vi phạm" };
    }
    case "MAP-LANG": {
      const { texts, from } = reviewTexts(client);
      const s = langStats(texts);
      if (!s.total) return null;
      return { value: s.foreign ? describeLangs(s) : "Review gần đây đều tiếng Việt", evidence: `Đọc ${from}` };
    }
    case "MAP-VERIFIED":
      return x?.verified == null ? null : { level: x.verified ? "Mạnh" : "Yếu", value: x.verified ? "Đã xác minh" : "Chưa xác minh", evidence: "Outscraper (Google Maps)" };
    case "MAP-LOW": {
      const l = lowShare(x);
      return l ? { num: Math.round(l.share * 100), value: `${pct(l.share)} review 1–3 sao (${l.low}/${l.total})`, evidence: "Phân bố sao từ Outscraper" } : null;
    }
    case "MAP-REPLY": {
      const r = replyShare(x);
      return r ? { num: Math.round(r.share * 100), value: `${pct(r.share)} review có chủ trả lời (${r.replied}/${r.total} review mới nhất)`, evidence: "Outscraper (Google Maps)" } : null;
    }
    case "MAP-POST": {
      if (x?.postsLast30 == null) return null;
      const n = x.postsLast30;
      // Sheet ghi chữ ("< 1 bài/tháng", "1 bài/3 tuần", "Đăng hàng ngày") → quy về số bài 30 ngày; ô ngưỡng có số thì dùng ngưỡng sheet.
      const level: CriterionLevel = n >= 20 ? "Mạnh" : n >= 1 ? "Trung bình" : "Yếu";
      return { num: n, level, value: `${n} bài trong 30 ngày${x.latestPostAt ? `, bài mới nhất ${fmtDate(x.latestPostAt)}` : ""}`, evidence: "Bài viết chủ sở hữu (Outscraper)" };
    }
    case "MAP-MENU":
      return x?.menuLink ? { value: "Có link menu trên Maps", evidence: "Outscraper chỉ biết có menu, chưa rõ dạng chữ có giá hay ảnh", hint: "Sales mở menu trên Maps: dạng chữ có giá thì chọn Mạnh, ảnh chụp thì chọn Yếu" } : null;
    case "MAP-PHOTO": {
      const a = client.photoAudit;
      if (!a || a.error || !a.checked) return null;
      const miss = missingGroups(a);
      const has = Object.entries(a.groups).map(([g, n]) => `${g} ${n}`).join(", ");
      return { level: miss.length ? "Yếu" : "Mạnh", value: miss.length ? `Thiếu ảnh: ${miss.join(", ")}` : "Đủ 4 nhóm ảnh", evidence: `Gemini xem ${a.checked} ảnh Maps (${has || "không ảnh nào thuộc 4 nhóm"})` };
    }
    case "MAP-COMPETE": {
      // Gợi ý mức cạnh tranh từ số review trung vị của đối thủ gần: ≥ 500 cao, 100–499 trung bình, < 100 thấp.
      const m = competitorMedian(client);
      if (!m) return null;
      const key = m.median >= 500 ? "cao" : m.median >= 100 ? "trung-binh" : "thap";
      const cat = categoryOptions(c).find((o) => slugify(o).endsWith(key));
      return cat ? { category: cat, value: `Gợi ý: ${cat}`, evidence: `${m.n} đối thủ gần có trung vị ${m.median} review — sales chọn để xác nhận` } : null;
    }
    case "AREA": {
      const opts = categoryOptions(c);
      const g = suggestArea(p?.address, foreignShare(client));
      const cat = g && matchAreaOption(g.kind, opts);
      return cat ? { category: cat, value: `Gợi ý: ${cat}`, evidence: `${g!.reason} — sales chọn để xác nhận` } : null;
    }
    default:
      return null;
  }
}

/** Gợi ý chưa đủ tin cậy để tự chấm: Tripadvisor / Booking / Agoda đọc từ kết quả Google. */
function hintFor(c: Criterion, client: Client): string | undefined {
  const h = client.otaHints;
  if (!h || h.error) return undefined;
  if (c.code.startsWith("TRIP-")) return describeHint(h.tripadvisor, "Tripadvisor");
  if (c.code.startsWith("OTA")) {
    const parts = [describeHint(h.booking, "Booking.com"), describeHint(h.agoda, "Agoda")].filter((x) => x && !x.startsWith("Google không thấy"));
    return parts.length ? parts.join(" · ") : "Google không thấy trang Booking.com / Agoda của khách — sales kiểm tra lại";
  }
  return undefined;
}

function autoValue(c: Criterion, client: Client): Auto | null {
  if (c.code.startsWith("WEB-")) return websiteValue(c, client);
  if (c.code.startsWith("SEO-") && c.code !== "SEO-BL-RATIO") return seoValue(c, client);
  return mapsValue(c, client) ?? brandValue(c, client);
}

/**
 * Chỉ số người chạy cố định dán từ Claude in Chrome (client.scan). Ưu tiên sau Sales nhập, trước số app tự đo.
 * Claude ghi không rõ thì trả null để app thử số tự đo; vẫn không có thì dòng "Chưa có dữ liệu" kèm lý do của Claude.
 */
function scanValue(c: Criterion, client: Client): Omit<CriterionResult, "code" | "channel" | "label" | "scored" | "hint"> | null {
  const v = client.scan?.values?.[c.code];
  if (!v) return null;
  const evidence = `Claude quét trên màn hình${client.scan?.pastedAt ? ` ngày ${new Date(client.scan.pastedAt).toLocaleDateString("vi-VN")}` : ""}`;
  const value = v.unit ? `${v.raw} ${v.unit}` : v.raw;
  const word = LEVELS.find((l) => l.toLowerCase() === v.raw.trim().toLowerCase());
  if (word) return { level: word, value, evidence, source: "Claude quét" };
  const cat = categoryOptions(c).find((o) => o.toLowerCase() === v.raw.trim().toLowerCase());
  if (cat) return { level: "Không rõ", value, evidence, source: "Claude quét", category: cat };
  // Claude chép nguyên mô tả của một mức ("Chưa có", "Đã xác minh") → mức đó.
  const same = levelOptions(c).find((o) => slugify(o.text) === slugify(v.raw));
  if (same) return { level: same.level, value, evidence, source: "Claude quét" };
  if (c.code === "MAP-POST" && v.num != null && !isNumeric(c)) return { level: v.num >= 20 ? "Mạnh" : v.num >= 1 ? "Trung bình" : "Yếu", value, evidence, source: "Claude quét", num: v.num };
  if (v.num != null && isNumeric(c)) {
    const level = levelForNumber(c, v.num);
    return {
      level: level ?? "Không rõ",
      value,
      evidence: level ? evidence : `${evidence} — giá trị chưa thuộc mức nào trong Bộ chuẩn`,
      source: "Claude quét",
      num: v.num,
    };
  }
  return { level: "Không rõ", value, evidence: `${evidence} — sales chọn mức`, source: "Claude quét", ...(v.num != null ? { num: v.num } : {}) };
}

/** Chấm toàn bộ tiêu chí cho một khách. Giá trị sales nhập ưu tiên nhất, rồi tới số Claude quét, rồi số app tự đo. */
export function evaluateCriteria(criteria: Criterion[], client: Client): CriterionResult[] {
  const manual = client.business?.criteria ?? {};
  return criteria.map((c) => {
    const base = { code: c.code, channel: c.channel, label: c.label, scored: c.scored !== false, ...(hintFor(c, client) ? { hint: hintFor(c, client) } : {}) };
    const typed = (manual[c.code] ?? "").trim();
    const numeric = isNumeric(c);

    if (typed) {
      if ((LEVELS as string[]).includes(typed)) return { ...base, level: typed as CriterionLevel, value: typed, evidence: "Sales đánh giá", source: "Sales nhập" };
      if (numeric && Number.isFinite(parseNum(typed))) {
        const level = levelForNumber(c, parseNum(typed));
        return {
          ...base,
          level: level ?? "Không rõ",
          value: typed,
          evidence: level ? "Sales nhập số liệu" : `Giá trị ${typed} chưa thuộc mức nào trong Bộ chuẩn`,
          source: "Sales nhập",
        };
      }
      return { ...base, level: "Không rõ", value: typed, evidence: "Sales nhập", source: "Sales nhập" };
    }

    const scanned = scanValue(c, client);
    if (scanned) return { ...base, ...scanned };

    const auto = autoValue(c, client);
    if (auto) {
      let level = auto.level ?? "Không rõ";
      let evidence = auto.evidence;
      if (auto.num != null && numeric) {
        const l = levelForNumber(c, auto.num);
        if (l) level = l;
        else evidence += ` — giá trị chưa thuộc mức nào trong Bộ chuẩn`;
      }
      if (auto.hint && !base.hint) Object.assign(base, { hint: auto.hint });
      return { ...base, level, value: auto.value, evidence, source: "Thu thập", ...(auto.category ? { category: auto.category } : {}), ...(auto.num != null ? { num: auto.num } : {}) };
    }
    const why = client.scan?.unknown?.[c.code];
    if (why) return { ...base, level: "Không rõ", evidence: `Claude không đọc được: ${why}`, source: "Chưa có dữ liệu" };
    return { ...base, level: "Không rõ", evidence: c.how ? `Chưa có dữ liệu (cần: ${c.how})` : "Chưa có dữ liệu", source: "Chưa có dữ liệu" };
  });
}

// ---------- Nhận diện case ----------
export type Condition =
  | { kind: "num"; raw: string; code: string; ranges: Range[] }
  | { kind: "rating"; raw: string; ranges: Range[] }
  | { kind: "text"; raw: string; code: string; expected: string }
  | { kind: "manual"; raw: string };

const CODE = String.raw`([A-Z]{2,}(?:-[A-Z]+)*)`;

/** Đọc cột "Điều kiện nhận diện" của tab Case. Phần không đọc được giữ lại để sales tự kiểm. */
export function parseConditions(text: string, cases: CaseDef[], depth = 0): Condition[] {
  const out: Condition[] = [];
  for (const raw0 of text.split(";")) {
    const raw = raw0.trim();
    if (!raw) continue;
    let m: RegExpMatchArray | null;
    if ((m = raw.match(/^như\s+([A-Z]\d+)\s*[,+]?\s*(.*)$/i)) && depth < 3) {
      const ref = cases.find((c) => c.code.toUpperCase() === m![1].toUpperCase());
      if (ref) out.push(...parseConditions(ref.signals, cases, depth + 1));
      if (m[2].trim()) out.push({ kind: "manual", raw: m[2].trim() });
      continue;
    }
    if ((m = raw.match(/^điểm sao\s+(khoảng\s+)?(.+)$/i))) {
      const ranges = m[1] ? [{ min: parseNum(m[2]) - 0.3, max: parseNum(m[2]) + 0.3 }] : parseRanges(m[2]);
      if (ranges.length && ranges.every((r) => !Number.isNaN(r.min) && !Number.isNaN(r.max))) {
        out.push({ kind: "rating", raw, ranges });
        continue;
      }
    }
    if ((m = raw.match(new RegExp(`^${CODE}\\s*=\\s*(.+)$`)))) {
      out.push({ kind: "text", raw, code: m[1], expected: m[2].trim() });
      continue;
    }
    if ((m = raw.match(new RegExp(`^${CODE}\\s+(.+)$`)))) {
      const ranges = parseRanges(m[2]);
      out.push(ranges.length ? { kind: "num", raw, code: m[1], ranges } : { kind: "text", raw, code: m[1], expected: m[2].trim() });
      continue;
    }
    out.push({ kind: "manual", raw });
  }
  return out;
}

const NEGATIVE = /(chua|khong|rai-rac|bo-trong|moi-tao|thua|it-)/;

function numericFact(code: string, client: Client): number | null {
  const typed = client.business?.criteria?.[code];
  if (typed && Number.isFinite(parseNum(typed))) return parseNum(typed);
  if (code === "MAP-REV" && client.place?.reviewCount != null) return client.place.reviewCount;
  if (code === "MAP-RATING" && client.place?.rating != null) return client.place.rating;
  if (code === "MAP-POST" && client.mapsExtra?.postsLast30 != null) return client.mapsExtra.postsLast30;
  return seoNumber(code, client.seoMetrics) ?? null;
}

/** true = khớp, false = không khớp, null = chưa đủ dữ liệu để kiểm. */
export function checkCondition(cond: Condition, client: Client, results: Map<string, CriterionResult>): boolean | null {
  switch (cond.kind) {
    case "manual":
      return null;
    case "rating": {
      const r = client.place?.rating;
      return r == null ? null : inRanges(r, cond.ranges);
    }
    case "num": {
      const v = numericFact(cond.code, client) ?? results.get(cond.code)?.num ?? null;
      return v == null ? null : inRanges(v, cond.ranges);
    }
    case "text": {
      const res = results.get(cond.code);
      const typed = client.business?.criteria?.[cond.code] || res?.category;
      // Tiêu chí phân loại (AREA…): so khớp chữ sales chọn (hoặc nhóm app gợi ý khi sales chưa chọn).
      if (typed && !(LEVELS as string[]).includes(typed) && !Number.isFinite(parseNum(typed))) {
        const a = slugify(typed);
        const b = slugify(cond.expected);
        return a.includes(b) || b.includes(a);
      }
      if (!res || res.level === "Không rõ") return null;
      // Điều kiện ghi thẳng mức ("FB-STATUS = Yếu", "MAP-POST = Trung bình (rải rác)") → so đúng mức.
      const exp = slugify(cond.expected);
      const want = LEVELS.find((l) => exp === slugify(l) || exp.startsWith(slugify(l) + "-"));
      if (want) return res.level === want;
      return NEGATIVE.test(exp) ? res.level !== "Mạnh" : res.level === "Mạnh";
    }
  }
}

const STOP = new Set(["nganh", "canh", "tranh", "khu", "pho", "thanh", "va", "cac", "dich", "vu", "o", "trung", "binh", "local"]);
const tokens = (s: string) => new Set(slugify(s).split("-").filter((t) => t.length >= 3 && !STOP.has(t)));

/** Ngành khách có trùng từ khóa với "Ngành tham chiếu" của case không — chỉ dùng để phá hoà. */
export function industryHint(c: CaseDef, industry: string): boolean {
  const a = tokens(c.name);
  return [...tokens(industry)].some((t) => a.has(t));
}

export const AUTO_PICK_MIN_RATIO = 0.75;
export const AUTO_PICK_MIN_CHECKED = 2;

/**
 * Gợi ý case theo tín hiệu (không theo ngành). Chỉ tự chọn khi case dẫn đầu khớp ≥ 75% điều kiện kiểm được,
 * kiểm được ít nhất 2 điều kiện và không hoà; ngược lại để sales/trưởng nhóm chọn.
 */
export function suggestCase(cases: CaseDef[], results: CriterionResult[], client: Client): CaseSuggestion {
  const byCode = new Map(results.map((r) => [r.code, r]));
  const candidates: (CaseMatch & { hint: boolean })[] = cases.map((c) => {
    const matched: string[] = [];
    const failed: string[] = [];
    const unchecked: string[] = [];
    for (const cond of parseConditions(c.signals, cases)) {
      const ok = checkCondition(cond, client, byCode);
      (ok === null ? unchecked : ok ? matched : failed).push(cond.raw);
    }
    const checked = matched.length + failed.length;
    return { code: c.code, name: c.name, matched, failed, unchecked, ratio: checked ? matched.length / checked : 0, hint: industryHint(c, client.industry) };
  });
  candidates.sort((a, b) => b.ratio - a.ratio || b.matched.length - a.matched.length || Number(b.hint) - Number(a.hint));

  const strip = (c: CaseMatch & { hint: boolean }): CaseMatch => ({ code: c.code, name: c.name, matched: c.matched, failed: c.failed, unchecked: c.unchecked, ratio: c.ratio });
  const top = candidates[0];
  if (!top) return { pick: null, needsReview: true, reason: "Bộ chuẩn chưa có case nào.", candidates: [] };
  const checked = top.matched.length + top.failed.length;
  const ties = candidates.filter((c) => c.ratio === top.ratio && c.matched.length === top.matched.length && c.hint === top.hint);

  let reason: string;
  let pick: string | null = null;
  if (checked < AUTO_PICK_MIN_CHECKED) reason = "Chưa đủ dữ liệu để nhận diện case — cần bổ sung tiêu chí.";
  else if (top.ratio < AUTO_PICK_MIN_RATIO) reason = `Không case nào khớp đủ ${Math.round(AUTO_PICK_MIN_RATIO * 100)}% điều kiện.`;
  else if (ties.length > 1) reason = `Hoà giữa ${ties.map((t) => t.code).join(", ")} — cần người chọn.`;
  else {
    pick = top.code;
    reason = `Khớp ${top.matched.length}/${checked} điều kiện kiểm được của ${top.code}.`;
  }
  return { pick, needsReview: pick === null, reason, candidates: candidates.map(strip) };
}
