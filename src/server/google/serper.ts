import "server-only";
// Serper.dev: tra Google và đọc Google Maps khi có SERPER_API_KEY (2.500 lượt miễn phí khi đăng ký, không cần thẻ).
// Mỗi lần "Thu thập dữ liệu" tốn khoảng 5 lượt: 1 tìm doanh nghiệp trên Maps, 1 đánh giá, 1 đối thủ, 2 tìm kiếm Google.
import { parseMapsUrl } from "@/lib/maps-url";
import {
  buildSummaryPrompt,
  collectOrganic,
  pickPlace,
  serperPlaceToInfo,
  type SerperOrganic,
  type SerperPlace,
  type SerperReview,
} from "@/lib/serper";
import { hintFor, type OrganicLike } from "@/lib/ota-hints";
import { classifyPress, competitorPress, socialProfiles, type BrandSignals, type NewsItem, type OrganicItem } from "@/lib/brand-signals";
import { googleMode } from "./index";
import type { Client, OtaHints, PlaceInfo, WebResearch } from "@/lib/types";
import { generateWithFallback } from "./genai";
import { expandMapsUrl } from "./places";

const BASE = "https://google.serper.dev";

export const serperKey = () => process.env.SERPER_API_KEY || "";

async function call<T>(path: string, body: Record<string, unknown>): Promise<T> {
  const res = await fetch(`${BASE}/${path}`, {
    method: "POST",
    headers: { "X-API-KEY": serperKey(), "Content-Type": "application/json" },
    body: JSON.stringify({ gl: "vn", hl: "vi", ...body }),
    signal: AbortSignal.timeout(20_000),
  });
  if (!res.ok) {
    const text = await res.text().catch(() => "");
    console.error(`[serper] ${path} ${res.status}`, text.slice(0, 300));
    if (res.status === 401 || res.status === 403) throw new Error("Khoá SERPER_API_KEY không hợp lệ — admin kiểm tra lại khoá.");
    if (res.status === 400 && /credit|quota|balance/i.test(text)) throw new Error("Hết lượt Serper.dev — admin nạp thêm lượt.");
    throw new Error(`Serper.dev lỗi ${res.status}`);
  }
  return (await res.json()) as T;
}

const ll = (lat: number, lng: number, zoom: number) => `@${lat},${lng},${zoom}z`;

/** Tìm doanh nghiệp theo link Maps (tên + toạ độ ghim) và 5 đối thủ cùng loại quanh đó. */
export async function findOnMapsViaSerper(query: { name: string; mapsUrl?: string }): Promise<{ place: PlaceInfo | null; competitors: PlaceInfo[] }> {
  const link = query.mapsUrl ? parseMapsUrl(await expandMapsUrl(query.mapsUrl.trim())) : {};
  const pin = link.lat != null && link.lng != null ? { lat: link.lat, lng: link.lng } : undefined;
  const name = link.name ?? query.name;
  const found = await call<{ places?: SerperPlace[] }>("maps", { q: name, ...(pin ? { ll: ll(pin.lat, pin.lng, 17) } : {}) });
  const hit = pickPlace(found.places ?? [], name, pin);
  if (!hit) return { place: null, competitors: [] };

  const loc = hit.latitude != null && hit.longitude != null ? { lat: Number(hit.latitude), lng: Number(hit.longitude) } : pin;
  const kind = hit.type || hit.category || hit.types?.[0];
  const [reviews, nearby] = await Promise.all([
    hit.cid || hit.placeId
      ? call<{ reviews?: SerperReview[] }>("reviews", hit.cid ? { cid: hit.cid } : { placeId: hit.placeId }).then(
          (r) => r.reviews ?? [],
          () => [] as SerperReview[],
        )
      : Promise.resolve([] as SerperReview[]),
    kind && loc
      ? call<{ places?: SerperPlace[] }>("maps", { q: kind, ll: ll(loc.lat, loc.lng, 15) }).then(
          (r) => r.places ?? [],
          () => [] as SerperPlace[],
        )
      : Promise.resolve([] as SerperPlace[]),
  ]);
  const place = serperPlaceToInfo(hit, reviews);
  const competitors = nearby
    .filter((p) => p.title && p.title !== hit.title && (!hit.cid || p.cid !== hit.cid))
    .slice(0, 5)
    .map((p) => serperPlaceToInfo(p))
    .filter((p): p is PlaceInfo => !!p);
  return { place, competitors };
}

/** Tra Google bằng Serper rồi nhờ Gemini (gói miễn phí, không cần tra Google) tóm tắt. */
export async function researchViaSerper(client: Client): Promise<WebResearch> {
  const checkedAt = Date.now();
  const queries = [client.name, `${client.name} facebook OR tiktok OR review`];
  try {
    const groups = await Promise.all(queries.map((q) => call<{ organic?: SerperOrganic[] }>("search", { q, num: 10 }).then((r) => r.organic ?? [])));
    const { sources, snippets } = collectOrganic(groups);
    if (!sources.length) return { summary: "", sources, queries, model: "serper", checkedAt, error: "Không tìm thấy kết quả Google nào về doanh nghiệp này." };
    const apiKey = process.env.GEMINI_API_KEY;
    if (!apiKey) return { summary: snippets.join("\n"), sources, queries, model: "serper", checkedAt };
    try {
      const { res, model } = await generateWithFallback(apiKey, process.env.GEMINI_MODEL, {
        contents: buildSummaryPrompt(client, snippets),
        config: { httpOptions: { timeout: 40_000 } },
      });
      const summary = res.text?.trim();
      return { summary: summary || snippets.join("\n"), sources, queries, model: `serper + ${model}`, checkedAt };
    } catch (e) {
      console.error("[serper-summary]", (e as Error).message);
      // Gemini lỗi → vẫn hiện các đoạn trích tìm được.
      return { summary: snippets.join("\n"), sources, queries, model: "serper", checkedAt };
    }
  } catch (e) {
    return { summary: "", sources: [], queries, model: "serper", checkedAt, error: (e as Error).message || "Không tra được Google lúc này." };
  }
}

/**
 * Gợi ý Tripadvisor / Booking / Agoda qua 2 lượt tìm Google (Serper). Chỉ là gợi ý từ đoạn trích, sales xác nhận.
 * Không có khoá Serper → null (giữ như cũ).
 */
export async function findOtaHints(client: Pick<Client, "name">, city?: string, placeName?: string): Promise<OtaHints | null> {
  if (!serperKey()) return null;
  const checkedAt = Date.now();
  // Tên trên Google Maps thường đúng với tên trên Tripadvisor hơn tên sales gõ; so khớp với cả hai.
  const names = [...new Set([placeName, client.name].filter((n): n is string => !!n))];
  const q = [names[0], city].filter(Boolean).join(" ");
  try {
    const [trip, ota] = await Promise.all([
      call<{ organic?: OrganicLike[] }>("search", { q: `${q} tripadvisor`, num: 10 }).then((r) => r.organic ?? []),
      call<{ organic?: OrganicLike[] }>("search", { q: `${q} booking.com OR agoda`, num: 10 }).then((r) => r.organic ?? []),
    ]);
    return {
      tripadvisor: hintFor("tripadvisor", trip, names),
      booking: hintFor("booking", ota, names),
      agoda: hintFor("agoda", ota, names),
      checkedAt,
    };
  } catch (e) {
    return { checkedAt, error: (e as Error).message };
  }
}

/**
 * Team X: tìm tên thương hiệu trên Google News (báo lớn / báo tỉnh), trên Google (hồ sơ mạng xã hội) và báo 6 tháng gần
 * đây của tối đa 3 đối thủ gần. Tốn 2–3 lượt Serper mỗi lần Thu thập. Không có khoá Serper → null (sales nhập tay).
 */
export async function findBrandSignals(name: string, competitors: string[]): Promise<BrandSignals | null> {
  const checkedAt = Date.now();
  if (googleMode() === "mock") return mockBrandSignals(name, competitors, checkedAt);
  if (!serperKey()) return null;
  const rivals = competitors.filter(Boolean).slice(0, 3);
  try {
    const [news, organic, rivalNews] = await Promise.all([
      call<{ news?: NewsItem[] }>("news", { q: `"${name}"`, num: 20 }).then((r) => r.news ?? []),
      call<{ organic?: OrganicItem[] }>("search", { q: `"${name}"`, num: 20 }).then((r) => r.organic ?? []),
      rivals.length
        ? call<{ news?: NewsItem[] }>("news", { q: rivals.map((c) => `"${c}"`).join(" OR "), num: 20, tbs: "qdr:m6" }).then((r) => r.news ?? [])
        : Promise.resolve(null),
    ]);
    const { big, local } = classifyPress(news, name);
    return {
      query: name,
      pressBig: big,
      pressLocal: local,
      socialProfiles: socialProfiles(organic, name),
      competitorPress: rivalNews ? competitorPress(rivalNews, rivals) : null,
      checkedAt,
    };
  } catch (e) {
    return { query: name, pressBig: [], pressLocal: [], socialProfiles: [], competitorPress: null, checkedAt, error: (e as Error).message };
  }
}

function mockBrandSignals(name: string, competitors: string[], checkedAt: number): BrandSignals {
  return {
    query: name,
    pressBig: [{ title: `${name} ra mắt cơ sở mới`, url: "https://vnexpress.net/mau-1", source: "VnExpress", date: "2 tháng trước" }],
    pressLocal: [
      { title: `${name} được khách địa phương yêu thích`, url: "https://baoquangninh.vn/mau-1", source: "Báo Quảng Ninh" },
      { title: `Ghé ${name}`, url: "https://baothainguyen.vn/mau-2", source: "Báo Thái Nguyên" },
    ],
    socialProfiles: [
      { site: "Facebook", url: "https://facebook.com/mau" },
      { site: "TikTok", url: "https://tiktok.com/@mau" },
    ],
    competitorPress: competitors.length ? [{ title: `${competitors[0]} khai trương`, url: "https://dantri.com.vn/mau-dt", source: "Dân trí", competitor: competitors[0] }] : null,
    checkedAt,
  };
}
