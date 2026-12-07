import "server-only";
// Gọi Gemini có dự phòng model: khoá Gemini tạo mới không còn dùng được gemini-2.5-flash (404 "no longer
// available to new users"), nên thử lần lượt các model còn mở và nhớ model chạy được.
import { ApiError, type GenerateContentParameters, type GenerateContentResponse, GoogleGenAI } from "@google/genai";
import { RETRY_NEXT_MODEL, modelCandidates } from "@/lib/gemini-models";

let working: string | null = null;

export async function generateWithFallback(
  apiKey: string,
  preferred: string | undefined,
  params: Omit<GenerateContentParameters, "model">,
): Promise<{ res: GenerateContentResponse; model: string }> {
  const ai = new GoogleGenAI({ apiKey });
  const models = modelCandidates(preferred, working);
  let last: unknown = null;
  for (const model of models) {
    try {
      const res = await ai.models.generateContent({ ...params, model });
      working = model;
      return { res, model };
    } catch (e) {
      last = e;
      // Mỗi model có hạn mức riêng: model này hết lượt hoặc quá tải thì thử model kế tiếp.
      if (e instanceof ApiError && RETRY_NEXT_MODEL.has(e.status)) {
        console.warn(`[gemini] model ${model} lỗi ${e.status}, thử model khác: ${e.message.slice(0, 200)}`);
        if (working === model) working = null;
        continue;
      }
      throw e;
    }
  }
  throw last ?? new Error("Không có model Gemini nào dùng được");
}
