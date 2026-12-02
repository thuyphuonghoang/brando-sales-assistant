// Thứ tự model Gemini thử khi gọi API. gemini-2.5-flash để cuối: khoá cũ vẫn dùng được, khoá mới thì báo 404.
export const GEMINI_FALLBACK_MODELS = ["gemini-3.5-flash-lite", "gemini-3.1-flash-lite", "gemini-2.5-flash"];

export function modelCandidates(preferred?: string | null, lastWorking?: string | null): string[] {
  return [...new Set([preferred, lastWorking, ...GEMINI_FALLBACK_MODELS].filter((m): m is string => !!m))];
}
