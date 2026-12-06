import "server-only";
// Phân loại tối đa 6 ảnh Google Maps (Places Photos) bằng Gemini cho tiêu chí MAP-PHOTO.
// Chỉ chạy khi có PLACES_API_KEY + GEMINI_API_KEY và địa điểm có ảnh; lỗi không chặn bước Thu thập.
import { PHOTO_PROMPT, PHOTO_SCHEMA, readPhotoGroups } from "@/lib/photo-audit";
import type { PhotoAudit, PlaceInfo } from "@/lib/types";
import { generateWithFallback } from "./genai";
import { googleMode } from "./index";

async function photoBytes(ref: string, key: string): Promise<{ mimeType: string; data: string } | null> {
  try {
    const meta = await fetch(`https://places.googleapis.com/v1/${ref}/media?maxWidthPx=480&skipHttpRedirect=true&key=${encodeURIComponent(key)}`, {
      signal: AbortSignal.timeout(10_000),
    });
    if (!meta.ok) return null;
    const { photoUri } = (await meta.json()) as { photoUri?: string };
    if (!photoUri) return null;
    const img = await fetch(photoUri, { signal: AbortSignal.timeout(10_000) });
    if (!img.ok) return null;
    const buf = Buffer.from(await img.arrayBuffer());
    return { mimeType: img.headers.get("content-type")?.split(";")[0] || "image/jpeg", data: buf.toString("base64") };
  } catch {
    return null;
  }
}

export async function auditPhotos(place: PlaceInfo | null | undefined): Promise<PhotoAudit | null> {
  if (googleMode() === "mock") return place ? { groups: { "sản phẩm": 3, "không gian": 2, "khách hàng": 1 }, checked: 6, checkedAt: Date.now() } : null;
  const placesKey = process.env.PLACES_API_KEY;
  const geminiKey = process.env.GEMINI_API_KEY;
  const refs = place?.photoRefs ?? [];
  if (!placesKey || !geminiKey || !refs.length) return null;
  const images = (await Promise.all(refs.map((r) => photoBytes(r, placesKey)))).filter((x): x is { mimeType: string; data: string } => !!x);
  if (!images.length) return { groups: {}, checked: 0, checkedAt: Date.now(), error: "Không tải được ảnh Google Maps" };
  try {
    const { res } = await generateWithFallback(geminiKey, process.env.GEMINI_MODEL, {
      contents: [{ role: "user", parts: [{ text: PHOTO_PROMPT }, ...images.map((inlineData) => ({ inlineData }))] }],
      config: { responseMimeType: "application/json", responseJsonSchema: PHOTO_SCHEMA, httpOptions: { timeout: 40_000 } },
    });
    return readPhotoGroups(JSON.parse(res.text ?? "{}"), images.length);
  } catch (e) {
    console.error("[photos]", (e as Error).message);
    return { groups: {}, checked: 0, checkedAt: Date.now(), error: "Gemini không phân loại được ảnh" };
  }
}
