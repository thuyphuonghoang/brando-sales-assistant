// Chỉ số SEO của website khách (Team X) từ DataForSEO: điểm uy tín domain, backlink, domain trỏ về, traffic tự nhiên.
// Thuần logic (đọc kết quả API), phần gọi API ở src/server/google/dataforseo.ts.
import { isSharedHost } from "./brand-match";

export interface SeoMetrics {
  /** Domain đã tra (không https://, không www.). */
  domain: string;
  /** Điểm uy tín domain thang 0–100 của DataForSEO (Backlinks API). Gần nghĩa DR Ahrefs / AS Semrush nhưng không trùng số. */
  rank?: number | null;
  backlinks?: number | null;
  referringDomains?: number | null;
  /** Điểm spam 0–100 của domain (cao = nhiều tín hiệu backlink bẩn). */
  spamScore?: number | null;
  /** Traffic tự nhiên ước tính mỗi tháng tại Việt Nam (DataForSEO Labs). */
  traffic?: number | null;
  /** Số từ khóa Google có website trong 100 kết quả đầu / trong top 10. */
  keywords?: number | null;
  top10?: number | null;
  /** Lỗi phần backlink (vd. tài khoản chưa bật Backlinks API) — phần traffic vẫn dùng được. */
  backlinksError?: string;
  /** Lỗi phần traffic. */
  trafficError?: string;
  checkedAt: number;
  /** Cả hai phần đều lỗi. */
  error?: string;
}

/** "https://www.abc.vn/gioi-thieu" → "abc.vn". Không đọc được → null. */
export function domainOf(url: string | undefined | null): string | null {
  if (!url?.trim()) return null;
  const t = url.trim();
  try {
    const h = new URL(/^https?:\/\//i.test(t) ? t : `https://${t}`).hostname.toLowerCase().replace(/^www\./, "");
    return h.includes(".") ? h : null;
  } catch {
    return null;
  }
}

/** Domain riêng của khách để đo SEO. Link Facebook, OTA, sàn… → null (nếu đo sẽ ra số của Facebook, không phải của khách). */
export function ownDomain(url: string | undefined | null): string | null {
  const d = domainOf(url);
  return d && !isSharedHost(d) ? d : null;
}

const num = (v: unknown): number | null => (typeof v === "number" && Number.isFinite(v) ? v : null);

/** Kết quả chung của mọi endpoint DataForSEO v3. */
export interface DfsResponse {
  status_code?: number;
  status_message?: string;
  tasks?: { status_code?: number; status_message?: string; result?: unknown[] | null }[];
}

/** Lỗi của một lần gọi (cả lỗi tổng lẫn lỗi task) → câu tiếng Việt; null = ổn. */
export function dfsError(r: DfsResponse): string | null {
  const code = r.tasks?.[0]?.status_code ?? r.status_code;
  const msg = r.tasks?.[0]?.status_message ?? r.status_message ?? "";
  if (code == null || code === 20000) return null;
  if (code === 40100 || code === 40101) return "Sai DATAFORSEO_LOGIN / DATAFORSEO_PASSWORD — admin kiểm tra lại";
  if (code === 40200 || code === 40210 || /balance|funds|payment/i.test(msg)) return "Tài khoản DataForSEO hết tiền — admin nạp thêm";
  if (code === 40204 || /subscription|access denied/i.test(msg)) return "Tài khoản DataForSEO chưa bật Backlinks API (gói 100 USD/tháng)";
  return `DataForSEO lỗi ${code}${msg ? `: ${msg}` : ""}`;
}

/** Backlinks API → summary/live (rank_scale one_hundred). */
export function parseBacklinksSummary(r: DfsResponse): Pick<SeoMetrics, "rank" | "backlinks" | "referringDomains" | "spamScore"> | null {
  const x = r.tasks?.[0]?.result?.[0] as Record<string, unknown> | undefined;
  if (!x) return null;
  return {
    rank: num(x.rank),
    backlinks: num(x.backlinks),
    referringDomains: num(x.referring_domains),
    spamScore: num(x.backlinks_spam_score),
  };
}

/** DataForSEO Labs → google/domain_rank_overview/live. Website quá nhỏ (không có từ khóa nào) → traffic 0. */
export function parseRankOverview(r: DfsResponse): Pick<SeoMetrics, "traffic" | "keywords" | "top10"> | null {
  const res = r.tasks?.[0]?.result?.[0] as { items?: { metrics?: { organic?: Record<string, unknown> } }[] | null } | undefined;
  if (!res) return null;
  const o = res.items?.[0]?.metrics?.organic;
  if (!o) return { traffic: 0, keywords: 0, top10: 0 };
  const top10 = [o.pos_1, o.pos_2_3, o.pos_4_10].reduce<number>((s, v) => s + (num(v) ?? 0), 0);
  const etv = num(o.etv);
  return { traffic: etv == null ? null : Math.round(etv), keywords: num(o.count), top10 };
}

/** Số app tự đo cho các tiêu chí SEO-* (dùng trong chấm điểm và điều kiện case). */
export function seoNumber(code: string, m: SeoMetrics | null | undefined): number | undefined {
  if (!m || m.error) return undefined;
  const v =
    code === "SEO-DR" || code === "SEO-AS" ? m.rank : code === "SEO-TRAFFIC" ? m.traffic : code === "SEO-BACKLINK" ? m.backlinks : code === "SEO-RD" ? m.referringDomains : undefined;
  return v ?? undefined;
}
