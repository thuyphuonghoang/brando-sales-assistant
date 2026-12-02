import "server-only";
// Gọi Gemini có dự phòng model: khoá Gemini tạo mới không còn dùng được gemini-2.5-flash (404 "no longer
// available to new users"), nên thử lần lượt các model còn mở và nhớ model chạy được.
import { ApiError, type GenerateContentParameters, type GenerateContentResponse, GoogleGenAI } from "@google/genai";
import { modelCandidates } from "@/lib/gemini-models";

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
      if (e instanceof ApiError && e.status === 404) {
        console.warn(`[gemini] model ${model} không dùng được (404), thử model khác`);
        continue;
      }
      throw e;
    }
  }
  throw last ?? new Error("Không có model Gemini nào dùng được");
}
