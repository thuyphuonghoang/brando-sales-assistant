// Đọc Google Maps qua Gemini (Grounding with Google Maps) khi chưa có khoá Places API.
// Phần thuần: dựng câu lệnh và chuẩn hoá JSON Gemini trả về thành PlaceInfo.
import type { PlaceInfo } from "./types";

export function buildMapsPrompt(q: { name: string; mapsName?: string; address?: string }): string {
  // Tài liệu Google ghi Grounding with Google Maps hỗ trợ tốt nhất câu lệnh tiếng Anh; giá trị giữ nguyên như trên Maps.
  return `Use Google Maps to look up this business in Vietnam${q.mapsName && q.mapsName !== q.name ? ` (listed on Google Maps as "${q.mapsName}")` : ""}: "${q.name}"${q.address ? `, near ${q.address}` : ""}.
Then find up to 5 popular competitors of the same type within about 2 km.

Reply with ONLY one JSON object, no markdown, in this exact shape:
{"business": {"name": "", "address": "", "category": "", "rating": 0, "reviewCount": 0, "phone": "", "website": "", "hours": [""], "description": "", "services": [""], "reviews": [{"rating": 0, "text": ""}]} | null,
 "competitors": [{"name": "", "address": "", "category": "", "rating": 0, "reviewCount": 0, "website": ""}]}

Rules:
- Copy values exactly as shown on Google Maps (keep Vietnamese text as is). Use null for anything Google Maps does not show. Never guess numbers.
- "services": options shown on the listing such as dine-in, takeout, delivery, reservations, online booking.
- "reviews": up to 5 recent review snippets.
- If you cannot find this exact business, set "business" to null.`;
}

function extractJson(text: string): unknown {
  const t = text.replace(/```(?:json)?/g, "");
  const start = t.indexOf("{");
  const end = t.lastIndexOf("}");
  if (start < 0 || end <= start) return null;
  try {
    return JSON.parse(t.slice(start, end + 1));
  } catch {
    return null;
  }
}

const str = (v: unknown) => (typeof v === "string" && v.trim() && v.trim().toLowerCase() !== "null" ? v.trim() : undefined);
const num = (v: unknown, max: number) => {
  const n = typeof v === "string" ? Number(v.replace(/[.,](?=\d{3}\b)/g, "").replace(",", ".")) : v;
  return typeof n === "number" && Number.isFinite(n) && n >= 0 && n <= max ? n : undefined;
};
const strArr = (v: unknown) => (Array.isArray(v) ? v.map(str).filter((x): x is string => !!x) : undefined);

const ACTIONS: [RegExp, string][] = [
  [/reserv|đặt (bàn|chỗ|phòng|lịch)|booking/i, "Đặt chỗ"],
  [/deliver|giao hàng/i, "Giao hàng"],
  [/take ?out|mang đi/i, "Mang đi"],
];

function toPlace(o: Record<string, unknown>, i: number, uris: Map<string, { placeId?: string; uri?: string }>): PlaceInfo | null {
  const name = str(o.name);
  if (!name) return null;
  const ref = uris.get(name.toLowerCase());
  const phone = str(o.phone);
  const website = str(o.website);
  const services = strArr(o.services) ?? [];
  const actions = [...(phone ? ["Gọi"] : []), ...(website ? ["Website"] : [])];
  for (const [re, label] of ACTIONS) if (services.some((s) => re.test(s))) actions.push(label);
  const reviews = Array.isArray(o.reviews)
    ? (o.reviews as Record<string, unknown>[])
        .map((r) => ({ rating: num(r?.rating, 5), text: str(r?.text) ?? "" }))
        .filter((r) => r.text)
        .slice(0, 5)
    : [];
  return {
    placeId: ref?.placeId ?? `gemini-${i}-${name}`,
    name,
    category: str(o.category),
    address: str(o.address),
    hours: strArr(o.hours),
    description: str(o.description),
    phone,
    website,
    photoCount: undefined,
    reviewCount: num(o.reviewCount, 10_000_000),
    rating: num(o.rating, 5),
    recentReviews: reviews,
    actionButtons: actions,
    source: "gemini-maps",
    googleMapsUri: ref?.uri,
  };
}

interface MapsChunkLike {
  maps?: { title?: string; uri?: string; placeId?: string };
}

/** Chuẩn hoá câu trả lời Gemini → khách + đối thủ. Không đọc được thì trả về null/[]. */
export function parseMapsAnswer(text: string, chunks: MapsChunkLike[] = []): { place: PlaceInfo | null; competitors: PlaceInfo[] } {
  const uris = new Map<string, { placeId?: string; uri?: string }>();
  for (const c of chunks) {
    const t = c.maps?.title?.trim().toLowerCase();
    if (t && !uris.has(t)) uris.set(t, { placeId: c.maps?.placeId?.replace(/^places\//, ""), uri: c.maps?.uri });
  }
  const data = extractJson(text) as { business?: unknown; competitors?: unknown } | null;
  if (!data || typeof data !== "object") return { place: null, competitors: [] };
  const place = data.business && typeof data.business === "object" ? toPlace(data.business as Record<string, unknown>, 0, uris) : null;
  const competitors = Array.isArray(data.competitors)
    ? (data.competitors as Record<string, unknown>[])
        .map((c, i) => (c && typeof c === "object" ? toPlace(c, i + 1, uris) : null))
        .filter((c): c is PlaceInfo => !!c && c.name.toLowerCase() !== place?.name.toLowerCase())
        .slice(0, 5)
    : [];
  return { place, competitors };
}
