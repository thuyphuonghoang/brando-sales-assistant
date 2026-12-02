import "server-only";
// Chưa có khoá Places API → nhờ Gemini đọc Google Maps (Grounding with Google Maps,
// cần khoá Gemini gói trả phí: 5.000 lượt/tháng miễn phí). Số liệu do AI đọc lại nên có thể lệch; giao diện ghi rõ nguồn.
import { ApiError } from "@google/genai";
import { buildMapsPrompt, parseMapsAnswer } from "@/lib/maps-gemini";
import { parseMapsUrl } from "@/lib/maps-url";
import { searchErrorMessage } from "@/lib/web-research";
import type { PlaceInfo } from "@/lib/types";
import { ConfigError } from "./index";
import { generateWithFallback } from "./genai";
import { expandMapsUrl } from "./places";

export async function findOnMapsViaGemini(query: { name: string; mapsUrl?: string }): Promise<{ place: PlaceInfo | null; competitors: PlaceInfo[] }> {
  const apiKey = process.env.GEMINI_API_KEY;
  if (!apiKey) throw new ConfigError("Chưa cấu hình khoá Google Places hoặc GEMINI_API_KEY — sales nhập tay số liệu Maps.");
  const link = query.mapsUrl ? parseMapsUrl(await expandMapsUrl(query.mapsUrl.trim())) : {};
  const hasPin = link.lat != null && link.lng != null;
  try {
    const { res } = await generateWithFallback(apiKey, process.env.GEMINI_SEARCH_MODEL, {
      contents: buildMapsPrompt({ name: query.name, mapsName: link.name }),
      config: {
        tools: [{ googleMaps: {} }],
        ...(hasPin ? { toolConfig: { retrievalConfig: { latLng: { latitude: link.lat, longitude: link.lng } } } } : {}),
        httpOptions: { timeout: 45_000 },
      },
    });
    const chunks = res.candidates?.[0]?.groundingMetadata?.groundingChunks ?? [];
    const out = parseMapsAnswer(res.text ?? "", chunks);
    if (out.place && hasPin) out.place.location = { lat: link.lat!, lng: link.lng! };
    return out;
  } catch (e) {
    const status = e instanceof ApiError ? e.status : undefined;
    console.error("[maps-gemini]", status, (e as Error).message);
    throw new Error(searchErrorMessage(status, (e as Error).message ?? "").replaceAll("tra Google", "đọc Google Maps"));
  }
}
