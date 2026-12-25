import "server-only";
// Tra Google về doanh nghiệp bằng Gemini Flash + công cụ Google Search (Grounding).
// Lỗi (thiếu khoá, hết lượt miễn phí…) không chặn bước thu thập: trả về WebResearch có `error`.
import { ApiError } from "@google/genai";
import { GEMINI_FALLBACK_MODELS } from "@/lib/gemini-models";
import { buildSearchPrompt, readGrounding, searchErrorMessage } from "@/lib/web-research";
import type { Client, PlaceInfo, WebResearch } from "@/lib/types";
import { generateWithFallback } from "./genai";
import { googleMode } from "./index";
import { researchViaSerper, serperKey } from "./serper";

/** Model ưu tiên cho tra Google/Maps; không đặt thì dùng danh sách dự phòng. */
export const searchModel = () => process.env.GEMINI_SEARCH_MODEL || GEMINI_FALLBACK_MODELS[0];

export async function researchOnGoogle(client: Client, place?: PlaceInfo | null): Promise<WebResearch> {
  let model = searchModel();
  const checkedAt = Date.now();
  if (googleMode() === "mock") return mockResearch(client, model, checkedAt);
  // Có khoá Serper.dev thì ưu tiên (không cần bật thanh toán Gemini để tra Google).
  if (serperKey()) return researchViaSerper(client, place);
  const apiKey = process.env.GEMINI_API_KEY;
  if (!apiKey) {
    return { summary: "", sources: [], queries: [], model, checkedAt, error: "Chưa cấu hình GEMINI_API_KEY — admin cần thêm khoá Gemini để tra Google." };
  }
  try {
    const { res, model: used } = await generateWithFallback(apiKey, process.env.GEMINI_SEARCH_MODEL, {
      contents: buildSearchPrompt(client, place),
      config: { tools: [{ googleSearch: {} }], httpOptions: { timeout: 45_000 } },
    });
    model = used;
    const summary = res.text?.trim() ?? "";
    const { sources, queries } = readGrounding(res.candidates?.[0]?.groundingMetadata);
    if (!summary) return { summary: "", sources, queries, model, checkedAt, error: "Gemini không trả về nội dung." };
    return { summary, sources, queries, model, checkedAt };
  } catch (e) {
    const status = e instanceof ApiError ? e.status : undefined;
    const msg = (e as Error).message ?? "";
    console.error("[web-search]", status, msg);
    return { summary: "", sources: [], queries: [], model, checkedAt, error: searchErrorMessage(status, msg) };
  }
}

function mockResearch(client: Client, model: string, checkedAt: number): WebResearch {
  return {
    summary: `1. Giới thiệu: ${client.name} hoạt động trong ngành ${client.industry}.\n2. Mạng xã hội: Có trang Facebook, đăng bài không đều.\n3. Đánh giá và báo chí: Không rõ.\n4. Quảng cáo và khuyến mãi: Không rõ.\n5. Điểm cần lưu ý: Nên hỏi khách về kênh bán hàng chính.`,
    sources: [{ title: "example.com", url: "https://example.com" }],
    queries: [client.name],
    model,
    checkedAt,
  };
}
