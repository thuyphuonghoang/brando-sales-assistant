import "server-only";
// Outscraper: lấy các chỉ tiêu Google Maps mà Places API không có. Chỉ gọi khi có OUTSCRAPER_API_KEY;
// lỗi hay thiếu khoá không chặn bước Thu thập (trả MapsExtra có `error` hoặc null).
import { firstPlace, parseOutscraperPlace } from "@/lib/outscraper";
import type { MapsExtra, PlaceInfo } from "@/lib/types";
import { reserveUnits } from "../usage";
import { googleMode } from "./index";

const BASE = "https://api.app.outscraper.com";
/** Số review mới nhất đọc mỗi lần — gói miễn phí 500 review/tháng ≈ 25 khách. */
export const OUTSCRAPER_REVIEWS = 20;

export const outscraperKey = () => process.env.OUTSCRAPER_API_KEY?.trim() || "";

export async function fetchMapsExtra(place: PlaceInfo): Promise<MapsExtra | null> {
  if (googleMode() === "mock") return mockExtra();
  const key = outscraperKey();
  if (!key) return null;
  // Hết lượt miễn phí tháng này → không gọi để không phát sinh phí (admin đã được email báo).
  if (!(await reserveUnits("outscraper", OUTSCRAPER_REVIEWS))) {
    return { checkedAt: Date.now(), error: "Đã hết lượt Outscraper miễn phí tháng này — app tạm dừng để không phát sinh phí" };
  }
  const query = /^ChIJ/.test(place.placeId) ? place.placeId : [place.name, place.address].filter(Boolean).join(", ");
  const params = new URLSearchParams({
    query,
    reviewsLimit: String(OUTSCRAPER_REVIEWS),
    sort: "newest",
    language: "vi",
    region: "VN",
    async: "false",
  });
  try {
    const res = await fetch(`${BASE}/maps/reviews-v3?${params}`, { headers: { "X-API-KEY": key }, signal: AbortSignal.timeout(40_000) });
    if (!res.ok) {
      const msg = res.status === 401 || res.status === 403 ? "Khoá OUTSCRAPER_API_KEY không hợp lệ" : res.status === 402 ? "Outscraper hết lượt miễn phí / chưa thanh toán" : `Outscraper lỗi ${res.status}`;
      return { checkedAt: Date.now(), error: msg };
    }
    const p = firstPlace(await res.json());
    if (!p) return { checkedAt: Date.now(), error: "Outscraper không tìm thấy địa điểm" };
    return parseOutscraperPlace(p);
  } catch (e) {
    const timeout = (e as Error).name === "TimeoutError";
    return { checkedAt: Date.now(), error: timeout ? "Outscraper phản hồi quá lâu, thử Thu thập lại" : `Outscraper lỗi: ${(e as Error).message}` };
  }
}

function mockExtra(): MapsExtra {
  const now = Date.now();
  return {
    verified: true,
    reviewsPerScore: { "1": 4, "2": 2, "3": 6, "4": 30, "5": 78 },
    postsTotal: 3,
    postsLast30: 1,
    latestPostAt: now - 10 * 86_400_000,
    photosCount: 85,
    menuLink: "https://example.com/menu",
    reviews: [
      { rating: 5, text: "Great food, friendly staff!", ownerAnswer: "Thank you!" },
      { rating: 4, text: "Món ăn ngon, phục vụ nhanh." },
      { rating: 2, text: "Đợi lâu quá." , ownerAnswer: "Xin lỗi anh/chị." },
      { rating: 5, text: "맛있어요" },
    ],
    checkedAt: now,
  };
}
