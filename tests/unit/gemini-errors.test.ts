import { describe, expect, it } from "vitest";
import { RETRY_NEXT_MODEL, geminiErrorMessage } from "@/lib/gemini-models";

describe("Báo lỗi Gemini cho sales", () => {
  it("hết lượt, quá tải, sai khoá có câu riêng kèm mã lỗi", () => {
    expect(geminiErrorMessage(429, "RESOURCE_EXHAUSTED")).toMatch(/hết lượt miễn phí.*429/);
    expect(geminiErrorMessage(503, "The model is overloaded")).toMatch(/quá tải.*503/);
    expect(geminiErrorMessage(403, "API key not valid")).toMatch(/GEMINI_API_KEY/);
    expect(geminiErrorMessage(undefined, "fetch failed")).toMatch(/fetch failed/);
  });
  it("hết lượt hoặc quá tải thì thử model khác", () => {
    for (const s of [404, 429, 503]) expect(RETRY_NEXT_MODEL.has(s)).toBe(true);
    expect(RETRY_NEXT_MODEL.has(401)).toBe(false);
  });
});
