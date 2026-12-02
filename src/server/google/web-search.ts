import "server-only";
// Tra Google về doanh nghiệp bằng Gemini Flash + công cụ Google Search (Grounding).
// Lỗi (thiếu khoá, hết lượt miễn phí…) không chặn bước thu thập: trả về WebResearch có `error`.
import { ApiError, GoogleGenAI } from "@google/genai";
import { buildSearchPrompt, DEFAULT_SEARCH_MODEL, readGrounding, searchErrorMessage } from "@/lib/web-research";
import type { Client, WebResearch } from "@/lib/types";
import { googleMode } from "./index";

export const searchModel = () => process.env.GEMINI_SEARCH_MODEL || DEFAULT_SEARCH_MODEL;

export async function researchOnGoogle(client: Client): Promise<WebResearch> {
  const model = searchModel();
  const checkedAt = Date.now();
  if (googleMode() === "mock") return mockResearch(client, model, checkedAt);
  const apiKey = process.env.GEMINI_API_KEY;
  if (!apiKey) {
    return { summary: "", sources: [], queries: [], model, checkedAt, error: "Chưa cấu hình GEMINI_API_KEY — admin cần thêm khoá Gemini để tra Google." };
  }
  try {
    const ai = new GoogleGenAI({ apiKey });
    const res = await ai.models.generateContent({
      model,
      contents: buildSearchPrompt(client),
      config: { tools: [{ googleSearch: {} }], temperature: 0.2, httpOptions: { timeout: 45_000 } },
    });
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
