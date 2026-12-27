import { ApiError } from "@google/genai";
import { z } from "zod";
import { buildKnowledge, mockAnswer, redact, systemPrompt, type AssistantContext, type StepNo } from "@/lib/assistant";
import { geminiErrorMessage } from "@/lib/gemini-models";
import { goalFor, pickCase } from "@/lib/goals";
import { evaluateCriteria } from "@/lib/standard";
import { HttpError, loadClientFor, loadClientTeam, requireUser } from "@/server/auth";
import { googleMode } from "@/server/google";
import { generateWithFallback } from "@/server/google/genai";
import { loadCatalog } from "@/server/google/sheets";
import { handle } from "@/server/http";

const Turn = z.string().trim().min(1).max(2000);
const Body = z.object({
  step: z.number().int().min(1).max(5),
  question: z.string().trim().min(2).max(600),
  history: z.array(z.object({ q: Turn, a: Turn })).max(3).default([]),
});

// Trợ lý ở từng bước. Server tự lấy mục tiêu, case và mức chấm; tên, link, số điện thoại của khách được che trước khi gửi đi.
// Trợ lý chỉ trả lời, không sửa hồ sơ và không gửi báo giá.
export const POST = handle(async (req: Request, ctx: RouteContext<"/api/clients/[id]/assistant">) => {
  const user = await requireUser();
  const { id } = await ctx.params;
  const client = await loadClientFor(user, id);
  const body = Body.parse(await req.json());
  const team = await loadClientTeam(client, user);
  const catalog = await loadCatalog(team);
  const results = evaluateCriteria(catalog.criteria, client);
  const goal = goalFor(team, client.business?.goal || null);
  const context: AssistantContext = {
    step: body.step as StepNo,
    team,
    goal,
    caseCode: goal ? pickCase(catalog.cases, results, client, goal).code : null,
    results,
  };
  const question = redact(body.question, client);
  if (googleMode() === "mock") return { answer: mockAnswer(question, context) };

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
      config: { systemInstruction: systemPrompt(context, buildKnowledge(catalog)), temperature: 0.2, httpOptions: { timeout: 45_000 } },
    });
    const answer = res.text?.trim();
    if (!answer) throw new HttpError(502, "Trợ lý chưa trả lời được, thử hỏi lại ngắn hơn.");
    return { answer };
  } catch (e) {
    if (e instanceof HttpError) throw e;
    console.error("[assistant]", (e as Error).message);
    throw new HttpError(503, geminiErrorMessage(e instanceof ApiError ? e.status : undefined, (e as Error).message));
  }
});
