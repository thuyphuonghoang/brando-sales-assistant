// Thứ tự model Gemini thử khi gọi API. gemini-2.5-flash để cuối: khoá cũ vẫn dùng được, khoá mới thì báo 404.
export const GEMINI_FALLBACK_MODELS = ["gemini-3.5-flash-lite", "gemini-3.1-flash-lite", "gemini-2.5-flash"];

export function modelCandidates(preferred?: string | null, lastWorking?: string | null): string[] {
  return [...new Set([preferred, lastWorking, ...GEMINI_FALLBACK_MODELS].filter((m): m is string => !!m))];
}

/** Mã lỗi Gemini nên thử model khác: model đóng (404), hết lượt (429), quá tải / lỗi tạm (500, 503, 504), model không nhận yêu cầu (400). */
export const RETRY_NEXT_MODEL = new Set([400, 404, 429, 500, 502, 503, 504]);

/** Câu báo lỗi Gemini cho sales: nói rõ lý do và việc cần làm, kèm mã lỗi để admin tra. */
export function geminiErrorMessage(status: number | undefined, detail = ""): string {
  const d = detail.toLowerCase();
  const tail = status ? ` (Gemini báo lỗi ${status})` : "";
  if (status === 429 || /quota|rate limit|resource_exhausted/.test(d))
    return `AI đã hết lượt miễn phí của Gemini trong lúc này. Chờ vài phút rồi bấm lại; nếu cả ngày vẫn báo, lượt trong ngày đã hết, sáng mai dùng lại được${tail}.`;
  if (status === 503 || status === 500 || status === 502 || status === 504 || /overloaded|unavailable|deadline|timeout/.test(d))
    return `Máy chủ Gemini đang quá tải. Chờ một lát rồi bấm lại${tail}.`;
  if (status === 401 || status === 403 || /api key|api_key|permission/.test(d))
    return `Khoá GEMINI_API_KEY không dùng được. Admin kiểm tra lại khoá trên máy chủ${tail}.`;
  return `AI chưa tạo được nhận định. Bấm lại sau ít phút${tail}${detail ? `: ${detail.slice(0, 160)}` : ""}.`;
}
