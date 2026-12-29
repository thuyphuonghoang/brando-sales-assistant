import { FieldValue } from "firebase-admin/firestore";
import { z } from "zod";
import { SCAN_PLATFORMS } from "@/lib/scan";
import { requireUser } from "@/server/auth";
import { adminDb } from "@/server/firebase-admin";
import { handle } from "@/server/http";

const KEYS = SCAN_PLATFORMS.map((p) => p.key) as [string, ...string[]];
const Body = z.union([
  z.object({ platform: z.enum(KEYS), paused: z.boolean() }),
  z.object({ apiResearch: z.boolean() }),
  z.object({ geminiAssessment: z.boolean() }),
  z.object({ runnerPaused: z.boolean() }),
  z.object({ oneByOne: z.boolean() }),
]);

// Admin: tạm ngừng hoặc bật lại một nền tảng trong mẫu lệnh quét; bật hoặc tắt cách cũ (thu thập bằng API, nhận định
// bằng Gemini). Cách cũ mặc định vẫn bật, tắt sau khi chạy thử 20 khách bằng Claude quét đạt yêu cầu.
export const POST = handle(async (req: Request) => {
  const user = await requireUser(["admin"]);
  const body = Body.parse(await req.json());
  const patch: Record<string, unknown> =
    "platform" in body ? { pausedPlatforms: body.paused ? FieldValue.arrayUnion(body.platform) : FieldValue.arrayRemove(body.platform) } : { ...body };
  await adminDb()
    .collection("config")
    .doc("scan")
    .set({ ...patch, updatedAt: Date.now(), updatedBy: user.uid }, { merge: true });
  return { ok: true };
});
