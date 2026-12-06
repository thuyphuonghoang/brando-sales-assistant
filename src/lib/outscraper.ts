// Outscraper (Google Maps qua dịch vụ thu thập): phần thuần chuẩn hoá kết quả thành MapsExtra.
// Dùng cho các chỉ tiêu Places API không có: xác minh, phân bố sao, bài viết chủ sở hữu, phản hồi review, menu, đặt chỗ.
import type { MapsExtra } from "./types";

type Obj = Record<string, unknown>;

const num = (v: unknown): number | undefined => (typeof v === "number" && Number.isFinite(v) ? v : typeof v === "string" && v.trim() && Number.isFinite(Number(v)) ? Number(v) : undefined);
const str = (v: unknown): string | undefined => (typeof v === "string" && v.trim() ? v.trim() : undefined);

/** Outscraper trả `data` dạng [[place]] (search) hoặc [place] (reviews) — lấy place đầu tiên. */
export function firstPlace(json: unknown): Obj | null {
  let d: unknown = (json as Obj | null)?.data;
  while (Array.isArray(d)) d = d[0];
  return d && typeof d === "object" ? (d as Obj) : null;
}

/** Thời điểm (ms) từ timestamp giây/ms hoặc chuỗi ngày. */
function toMs(v: unknown): number | undefined {
  const n = num(v);
  if (n != null) return n < 1e12 ? n * 1000 : n;
  const s = str(v);
  if (!s) return undefined;
  const t = Date.parse(s.includes("T") || s.endsWith("Z") ? s : s.replace(" ", "T") + "Z");
  return Number.isFinite(t) ? t : undefined;
}

function links(v: unknown): string[] {
  const out: string[] = [];
  const push = (x: unknown) => {
    const s = typeof x === "string" ? x : str((x as Obj | null)?.link) ?? str((x as Obj | null)?.url);
    if (s && /^https?:\/\//.test(s)) out.push(s);
  };
  if (Array.isArray(v)) v.forEach(push);
  else push(v);
  return out;
}

const DAY = 86_400_000;

export function parseOutscraperPlace(p: Obj, now = Date.now()): MapsExtra {
  const extra: MapsExtra = { checkedAt: now };
  if (typeof p.verified === "boolean") extra.verified = p.verified;

  const per: Record<string, number> = {};
  const rps = p.reviews_per_score as Obj | undefined;
  for (const s of ["1", "2", "3", "4", "5"]) {
    const v = num(rps?.[s]) ?? num(p[`reviews_per_score_${s}`]);
    if (v != null) per[s] = v;
  }
  if (Object.keys(per).length) extra.reviewsPerScore = per;

  if (Array.isArray(p.posts)) {
    const times = (p.posts as Obj[]).map((x) => toMs(x?.timestamp ?? x?.date ?? x?.published_at ?? x?.post_date)).filter((t): t is number => t != null);
    extra.postsTotal = p.posts.length;
    extra.postsLast30 = times.filter((t) => now - t <= 30 * DAY).length;
    if (times.length) extra.latestPostAt = Math.max(...times);
  }

  const photos = num(p.photos_count);
  if (photos != null) extra.photosCount = photos;
  const menu = links(p.menu_link)[0];
  if (menu) extra.menuLink = menu;
  const booking = [...links(p.reservation_links), ...links(p.booking_appointment_link), ...links(p.order_links)];
  if (booking.length) extra.bookingLinks = [...new Set(booking)];

  if (Array.isArray(p.reviews_data)) {
    extra.reviews = (p.reviews_data as Obj[]).map((r) => ({
      rating: num(r.review_rating),
      text: str(r.review_text) ?? "",
      ownerAnswer: str(r.owner_answer),
      at: toMs(r.review_timestamp ?? r.review_datetime_utc),
    }));
  }
  return extra;
}

/** Tỷ lệ review 1–3 sao (0–1) theo phân bố sao; null khi chưa có phân bố. */
export function lowShare(extra: MapsExtra | null | undefined): { share: number; low: number; total: number } | null {
  const per = extra?.reviewsPerScore;
  if (!per) return null;
  const total = Object.values(per).reduce((a, b) => a + b, 0);
  if (!total) return null;
  const low = (per["1"] ?? 0) + (per["2"] ?? 0) + (per["3"] ?? 0);
  return { share: low / total, low, total };
}

/** Tỷ lệ review có trả lời của chủ trong các review mới nhất đọc được. */
export function replyShare(extra: MapsExtra | null | undefined): { share: number; replied: number; total: number } | null {
  const rs = extra?.reviews;
  if (!rs?.length) return null;
  const replied = rs.filter((r) => r.ownerAnswer).length;
  return { share: replied / rs.length, replied, total: rs.length };
}

export const pct = (x: number) => `${Math.round(x * 100)}%`;
