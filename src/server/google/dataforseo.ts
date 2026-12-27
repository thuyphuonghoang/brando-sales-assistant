import "server-only";
// DataForSEO (https://dataforseo.com): chỉ số SEO của website khách cho Team X, thay cho việc sales tra Ahrefs / Semrush.
// Có DATAFORSEO_LOGIN + DATAFORSEO_PASSWORD thì mỗi lần Thu thập gọi 2 lượt (trả theo lượt, không gói tháng cho phần traffic):
//  - Labs domain_rank_overview (Việt Nam): traffic tự nhiên ước tính, số từ khóa, số từ khóa top 10 — khoảng 0,012 USD.
//  - Backlinks summary: điểm uy tín domain 0–100, backlink, domain trỏ về, điểm spam — khoảng 0,02 USD, cần bật Backlinks API.
// Thiếu khoá → null (sales nhập tay như cũ). Một phần lỗi thì vẫn lưu phần còn lại.
import { dfsError, parseBacklinksSummary, parseRankOverview, type DfsResponse, type SeoMetrics } from "@/lib/seo-metrics";
import { googleMode } from "./index";

const BASE = "https://api.dataforseo.com/v3";
/** Google Việt Nam trong DataForSEO Labs. */
const VN = { location_code: 2704, language_code: "vi" };

export const dataForSeoConfigured = () => !!(process.env.DATAFORSEO_LOGIN?.trim() && process.env.DATAFORSEO_PASSWORD?.trim());

async function call(path: string, task: Record<string, unknown>): Promise<DfsResponse> {
  const auth = Buffer.from(`${process.env.DATAFORSEO_LOGIN!.trim()}:${process.env.DATAFORSEO_PASSWORD!.trim()}`).toString("base64");
  const res = await fetch(`${BASE}/${path}`, {
    method: "POST",
    headers: { Authorization: `Basic ${auth}`, "Content-Type": "application/json" },
    body: JSON.stringify([task]),
    signal: AbortSignal.timeout(30_000),
  });
  const body = (await res.json().catch(() => ({}))) as DfsResponse;
  if (!res.ok && !body.status_code) body.status_code = res.status === 401 ? 40100 : res.status;
  return body;
}

async function part<T>(path: string, task: Record<string, unknown>, parse: (r: DfsResponse) => T | null): Promise<{ data?: T; error?: string }> {
  try {
    const r = await call(path, task);
    const err = dfsError(r);
    if (err) {
      console.error(`[dataforseo] ${path}`, r.tasks?.[0]?.status_code ?? r.status_code, r.tasks?.[0]?.status_message ?? r.status_message);
      return { error: err };
    }
    const data = parse(r);
    return data ? { data } : { error: "DataForSEO không có dữ liệu cho website này" };
  } catch (e) {
    const timeout = (e as Error).name === "TimeoutError";
    return { error: timeout ? "DataForSEO phản hồi quá lâu, thử Thu thập lại" : `DataForSEO lỗi: ${(e as Error).message}` };
  }
}

export async function fetchSeoMetrics(domain: string): Promise<SeoMetrics | null> {
  // Số SEO nay lấy qua kết nối Ahrefs, Semrush của Claude trên PC; DataForSEO tắt trừ khi admin bật lại.
  if (process.env.DATAFORSEO_ENABLED !== "true") return null;
  const checkedAt = Date.now();
  if (googleMode() === "mock") return mockSeoMetrics(domain, checkedAt);
  if (!dataForSeoConfigured()) return null;
  const [bl, tr] = await Promise.all([
    part("backlinks/summary/live", { target: domain, include_subdomains: true, rank_scale: "one_hundred", backlinks_status_type: "live" }, parseBacklinksSummary),
    part("dataforseo_labs/google/domain_rank_overview/live", { target: domain, ...VN }, parseRankOverview),
  ]);
  const out: SeoMetrics = { domain, checkedAt, ...bl.data, ...tr.data };
  if (bl.error) out.backlinksError = bl.error;
  if (tr.error) out.trafficError = tr.error;
  if (bl.error && tr.error) out.error = bl.error === tr.error ? bl.error : `${bl.error}; ${tr.error}`;
  return out;
}

function mockSeoMetrics(domain: string, checkedAt: number): SeoMetrics {
  return { domain, rank: 8, backlinks: 2_000, referringDomains: 45, spamScore: 12, traffic: 500, keywords: 120, top10: 6, checkedAt };
}
