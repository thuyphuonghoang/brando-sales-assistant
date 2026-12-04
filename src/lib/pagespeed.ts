// Google PageSpeed Insights: đọc điểm hiệu năng + thời gian tải nội dung chính (LCP) và xếp mức.
// Thuần logic, dùng chung server (chấm tiêu chí) và client (hiển thị).
import type { CriterionLevel } from "./types";

export type SpeedStrategy = "mobile" | "desktop";

export interface SpeedResult {
  /** Điểm hiệu năng 0–100; null khi không đo được. */
  score: number | null;
  /** Largest Contentful Paint (ms). */
  lcpMs?: number;
  error?: string;
}

/** Ngưỡng mặc định của Google khi tab Tiêu chí chưa ghi ngưỡng số: ≥ 90 tốt, 50–89 cần cải thiện, < 50 kém. */
export function defaultSpeedLevel(score: number): CriterionLevel {
  return score >= 90 ? "Mạnh" : score >= 50 ? "Trung bình" : "Yếu";
}

export function parsePagespeed(json: unknown): SpeedResult {
  const j = json as {
    lighthouseResult?: { categories?: { performance?: { score?: number | null } }; audits?: Record<string, { numericValue?: number }> };
  };
  const s = j?.lighthouseResult?.categories?.performance?.score;
  if (typeof s !== "number") return { score: null, error: "PageSpeed không trả về điểm (trang chặn công cụ đo hoặc lỗi tải)" };
  const lcp = j.lighthouseResult?.audits?.["largest-contentful-paint"]?.numericValue;
  return { score: Math.round(s * 100), ...(typeof lcp === "number" ? { lcpMs: Math.round(lcp) } : {}) };
}

/** Thông báo dễ hiểu cho lỗi HTTP của PageSpeed. */
export function pagespeedErrorMessage(status: number, hasKey: boolean): string {
  if (status === 429) return hasKey ? "Hết lượt PageSpeed hôm nay, thử lại sau." : "PageSpeed từ chối vì chưa có khoá — admin thêm PAGESPEED_API_KEY trên Render.";
  if (status === 400) return "PageSpeed không đo được trang này (link sai hoặc trang chặn công cụ đo).";
  if (status === 403) return "Khoá PAGESPEED_API_KEY không hợp lệ hoặc chưa bật PageSpeed Insights API.";
  return `PageSpeed lỗi ${status}`;
}

export const formatLcp = (ms?: number) => (ms == null ? "" : `${(ms / 1000).toFixed(1)} giây`);
