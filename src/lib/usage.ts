// Đếm lượt miễn phí của các dịch vụ gắn thẻ thanh toán và dự báo ngày hết lượt. Thuần logic.
// Lượt miễn phí tính theo tháng (giờ Việt Nam). Cảnh báo 2 mốc: còn ≤ 7 ngày và còn ≤ 3 ngày; hết lượt thì app tự dừng gọi.

export interface PaidService {
  id: "outscraper";
  label: string;
  unit: string;
  /** Lượt miễn phí mỗi tháng. */
  freePerMonth: number;
  /** Biến môi trường cho phép dùng vượt lượt miễn phí (mất tiền). */
  allowPaidEnv: string;
  dashboard: string;
}

export const PAID_SERVICES: PaidService[] = [
  {
    id: "outscraper",
    label: "Outscraper (Google Maps)",
    unit: "review",
    freePerMonth: 500,
    allowPaidEnv: "OUTSCRAPER_ALLOW_PAID",
    dashboard: "https://app.outscraper.com/billing-info",
  },
];

export type UsageLevel = "ok" | "warn7" | "warn3" | "exhausted";

export interface UsageForecast {
  used: number;
  limit: number;
  remaining: number;
  /** Lượt dùng trung bình mỗi ngày trong tháng. */
  perDay: number;
  /** Số ngày ước tính còn dùng được miễn phí; null khi chưa dùng lượt nào. */
  daysLeft: number | null;
  /** Số ngày tới khi lượt miễn phí được làm mới (đầu tháng sau). */
  daysToReset: number;
  level: UsageLevel;
}

const VN_OFFSET = 7 * 3_600_000;
const DAY = 86_400_000;

/** "2026-12" theo giờ Việt Nam. */
export function monthKey(now = Date.now()): string {
  const d = new Date(now + VN_OFFSET);
  return `${d.getUTCFullYear()}-${String(d.getUTCMonth() + 1).padStart(2, "0")}`;
}

function monthBounds(now: number): { start: number; end: number } {
  const d = new Date(now + VN_OFFSET);
  const start = Date.UTC(d.getUTCFullYear(), d.getUTCMonth(), 1) - VN_OFFSET;
  const end = Date.UTC(d.getUTCFullYear(), d.getUTCMonth() + 1, 1) - VN_OFFSET;
  return { start, end };
}

export function forecast(used: number, limit: number, now = Date.now()): UsageForecast {
  const { start, end } = monthBounds(now);
  const elapsed = Math.max(1, (now - start) / DAY);
  const daysToReset = Math.max(0, Math.ceil((end - now) / DAY));
  const remaining = Math.max(0, limit - used);
  const perDay = used / elapsed;
  const daysLeft = perDay > 0 ? remaining / perDay : null;
  let level: UsageLevel = "ok";
  if (remaining <= 0) level = "exhausted";
  // Chỉ cảnh báo khi theo tốc độ hiện tại sẽ hết lượt TRƯỚC ngày làm mới.
  else if (daysLeft != null && daysLeft < daysToReset) level = daysLeft <= 3 ? "warn3" : daysLeft <= 7 ? "warn7" : "ok";
  return { used, limit, remaining, perDay, daysLeft, daysToReset, level };
}

/** Còn đủ lượt miễn phí cho lần gọi tốn `units` không. */
export const canSpendFree = (used: number, units: number, limit: number) => used + units <= limit;

export function usageMessage(s: PaidService, f: UsageForecast): string {
  const base = `${s.label}: đã dùng ${f.used}/${f.limit} ${s.unit} miễn phí tháng này`;
  if (f.level === "exhausted") return `${base}. Đã hết lượt miễn phí — app tạm dừng gọi để không phát sinh phí cho tới đầu tháng sau.`;
  if (f.level === "warn3" || f.level === "warn7")
    return `${base}. Theo tốc độ hiện tại chỉ còn khoảng ${Math.max(0, Math.floor(f.daysLeft ?? 0))} ngày dùng miễn phí (còn ${f.daysToReset} ngày mới tới đầu tháng). Hết lượt app sẽ tự dừng, không trừ tiền thẻ.`;
  return `${base}.`;
}
