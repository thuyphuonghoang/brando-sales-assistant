import { ApiError } from "@google/genai";
import { z } from "zod";
import { buildKnowledge, mockAnswer, plainText, redact, systemPrompt, type AssistantContext, type StepNo } from "@/lib/assistant";
import { clientFlow } from "@/lib/client-flow";
import { geminiErrorMessage } from "@/lib/gemini-models";
import { formatHits, searchHandbook } from "@/lib/handbook";
import { HttpError, loadClientFor, loadClientTeam, requireUser } from "@/server/auth";
import { googleMode } from "@/server/google";
import { generateWithFallback } from "@/server/google/genai";
import { loadCatalog } from "@/server/google/sheets";
import { handbooksFor } from "@/server/handbook";
import { handle } from "@/server/http";

const Turn = z.string().trim().min(1).max(2000);
const Body = z.object({
  step: z.number().int().min(1).max(5),
  question: z.string().trim().min(2).max(600),
  history: z.array(z.object({ q: Turn, a: Turn })).max(3).default([]),
});

// Trợ lý ở từng bước. Server tự lấy mục tiêu, case và mức chấm; tên, link, số điện thoại của khách được che trước khi gửi đi.
// Kèm vài đoạn cẩm nang bán hàng (SOP) liên quan tới câu hỏi; admin thêm cẩm nang ở trang Quản trị.
// Trợ lý chỉ trả lời, không sửa hồ sơ và không gửi báo giá.
export const POST = handle(async (req: Request, ctx: RouteContext<"/api/clients/[id]/assistant">) => {
  const user = await requireUser();
  const { id } = await ctx.params;
  const client = await loadClientFor(user, id);
  const body = Body.parse(await req.json());
  const team = await loadClientTeam(client, user);
  const catalog = await loadCatalog(team);
  const flow = clientFlow(client, team, catalog);
  const context: AssistantContext = {
    step: body.step as StepNo,
    team,
    goal: flow.goal,
    caseCode: flow.caseCode,
    packageCodes: flow.recommended.packages.map((p) => p.code),
    results: flow.results,
  };
  const question = redact(body.question, client);
  // Cẩm nang: chỉ gửi vài đoạn liên quan nhất (câu hỏi + câu hỏi trước đó để hiểu câu hỏi nối tiếp như "còn Toplist thì sao?").
  const handbooks = await handbooksFor(team).catch((e) => {
    console.error("[assistant] handbook", (e as Error).message);
    return [];
  });
  const hits = searchHandbook(handbooks, [body.history.at(-1)?.q ?? "", body.question].join(" "));
  if (googleMode() === "mock") return { answer: mockAnswer(question, context, hits.map((h) => `${h.title} › ${h.path}`)) };

  const key = process.env.GEMINI_API_KEY;
  if (!key) throw new HttpError(503, "Trợ lý chưa bật. Admin cần thêm khoá GEMINI_API_KEY trên máy chủ.");
  try {
    const { res } = await generateWithFallback(key, undefined, {
      contents: [
        ...body.history.flatMap((h) => [
          { role: "user", parts: [{ text: redact(h.q, client) }] },
          { role: "model", parts: [{ text: redact(h.a, client) }] },
        ]),
        { role: "user", parts: [{ text: question }] },
      ],
      config: { systemInstruction: systemPrompt(context, buildKnowledge(catalog), formatHits(hits)), temperature: 0.2, httpOptions: { timeout: 45_000 } },
    });
    const answer = plainText(res.text ?? "");
    if (!answer) throw new HttpError(502, "Trợ lý chưa trả lời được, thử hỏi lại ngắn hơn.");
    return { answer };
  } catch (e) {
    if (e instanceof HttpError) throw e;
    console.error("[assistant]", (e as Error).message);
    throw new HttpError(503, geminiErrorMessage(e instanceof ApiError ? e.status : undefined, (e as Error).message));
  }
});
