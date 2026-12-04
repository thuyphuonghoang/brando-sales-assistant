import { z } from "zod";
import type { Quote, QuoteStatus } from "@/lib/types";
import { isDraft, QUOTE_STATUS_LABELS } from "@/lib/types";
import { HttpError, loadClientFor, requireUser } from "@/server/auth";
import { adminDb } from "@/server/firebase-admin";
import { handle } from "@/server/http";
import { logActivity } from "@/server/mail";

const Body = z.object({ action: z.enum(["send", "accept", "reject"]) });

// Luồng trạng thái: Nháp → Đã gửi → Đồng ý / Từ chối. Không còn bước duyệt báo giá; báo giá cũ còn
// "pending_approval" được coi như Nháp (gửi được ngay).
export const POST = handle(async (req: Request, ctx: RouteContext<"/api/clients/[id]/quotes/[qid]/status">) => {
  const user = await requireUser();
  const { id, qid } = await ctx.params;
  await loadClientFor(user, id);
  const { action } = Body.parse(await req.json());
  const db = adminDb();
  const ref = db.collection("clients").doc(id).collection("quotes").doc(qid);
  const snap = await ref.get();
  if (!snap.exists) throw new HttpError(404, "Không tìm thấy báo giá");
  const q = snap.data() as Quote;

  let next: QuoteStatus;
  switch (action) {
    case "send":
      if (!isDraft(q.status)) throw new HttpError(400, "Chỉ gửi được báo giá ở trạng thái Nháp");
      next = "sent";
      break;
    case "accept":
    case "reject":
      if (q.status !== "sent") throw new HttpError(400, "Chỉ cập nhật kết quả cho báo giá Đã gửi");
      next = action === "accept" ? "accepted" : "rejected";
      break;
  }
  await ref.update({ status: next });

  const clientPatch: Record<string, unknown> = { updatedAt: Date.now() };
  if (next === "sent") clientPatch.status = "quoted";
  if (next === "accepted") clientPatch.status = "won";
  await db.collection("clients").doc(id).update(clientPatch);
  await logActivity(id, user.uid, user.displayName, `Báo giá v${q.version}: ${QUOTE_STATUS_LABELS[next]}`);

  return { status: next };
});
