import { z } from "zod";
import { CONCERNS } from "@/lib/follow-up";
import type { ClientStatus, FollowUp, Quote, QuoteStatus } from "@/lib/types";
import { isDraft, QUOTE_STATUS_LABELS } from "@/lib/types";
import { HttpError, loadClientFor, requireUser } from "@/server/auth";
import { adminDb } from "@/server/firebase-admin";
import { handle } from "@/server/http";
import { logActivity } from "@/server/mail";

const DAY = 86_400_000;
const Body = z.discriminatedUnion("action", [
  z.object({ action: z.literal("send") }),
  z.object({
    action: z.literal("consider"),
    topic: z.enum(["price", "result", "decider", "other"]),
    note: z.string().trim().max(1000).default(""),
    nextDate: z.iso.date().optional(),
  }),
  z.object({ action: z.literal("accept") }),
  z.object({ action: z.literal("reject"), reason: z.string().trim().min(3, "Cần ghi lý do khách từ chối").max(1000) }),
]);

// Nháp → Đã gửi → (Đang cân nhắc → soạn bản mới, gửi lại) → Đồng ý / Từ chối. Không có bước duyệt; báo giá cũ còn
// "pending_approval" được coi như Nháp. Gửi bản mới thì bản đã gửi trước đó thành "Đã thay bằng bản mới".
// clients/{id}.followUp giữ tình hình mới nhất để nhắc sale ở danh sách khách.
export const POST = handle(async (req: Request, ctx: RouteContext<"/api/clients/[id]/quotes/[qid]/status">) => {
  const user = await requireUser();
  const { id, qid } = await ctx.params;
  await loadClientFor(user, id);
  const body = Body.parse(await req.json());
  const db = adminDb();
  const clientRef = db.collection("clients").doc(id);
  const quotes = clientRef.collection("quotes");
  const now = Date.now();

  const { version, next } = await db.runTransaction(async (tx) => {
    const snap = await tx.get(quotes.doc(qid));
    if (!snap.exists) throw new HttpError(404, "Không tìm thấy báo giá");
    const q = snap.data() as Quote;
    const otherSent = (await tx.get(quotes.where("status", "==", "sent"))).docs.filter((d) => d.id !== qid);

    let next: QuoteStatus = q.status;
    let status: ClientStatus = "quoted";
    const quotePatch: Partial<Quote> = {};
    const follow: FollowUp = {
      quoteId: qid,
      version: q.version,
      state: "sent",
      topic: null,
      note: null,
      nextAt: null,
      sentAt: q.sentAt ?? now,
      expiresAt: q.createdAt + q.validityDays * DAY,
      updatedAt: now,
      byName: user.displayName,
    };
    switch (body.action) {
      case "send":
        if (!isDraft(q.status)) throw new HttpError(400, "Chỉ gửi được báo giá ở trạng thái Nháp");
        next = "sent";
        quotePatch.sentAt = now;
        follow.sentAt = now;
        break;
      case "consider":
        if (q.status !== "sent") throw new HttpError(400, "Chỉ cập nhật kết quả cho báo giá Đã gửi");
        Object.assign(follow, { state: "considering", topic: body.topic, note: body.note || null, nextAt: body.nextDate ? Date.parse(`${body.nextDate}T08:00:00+07:00`) : null });
        break;
      case "accept":
        if (q.status !== "sent" && q.status !== "superseded") throw new HttpError(400, "Chỉ cập nhật kết quả cho báo giá Đã gửi");
        next = "accepted";
        status = "won";
        follow.state = "won";
        break;
      case "reject":
        if (q.status !== "sent") throw new HttpError(400, "Chỉ cập nhật kết quả cho báo giá Đã gửi");
        next = "rejected";
        status = "lost";
        quotePatch.rejectReason = body.reason;
        Object.assign(follow, { state: "lost", note: body.reason });
        break;
    }
    tx.update(quotes.doc(qid), { ...quotePatch, status: next });
    if (body.action === "send" || body.action === "accept") otherSent.forEach((d) => tx.update(d.ref, { status: "superseded" }));
    tx.update(clientRef, { status, followUp: follow, updatedAt: now });
    return { version: q.version, next };
  });

  const detail =
    body.action === "consider"
      ? `Khách đang cân nhắc (${CONCERNS.find((c) => c.key === body.topic)?.label})${body.note ? `: ${body.note}` : ""}`
      : body.action === "reject"
        ? `${QUOTE_STATUS_LABELS[next]}: ${body.reason}`
        : QUOTE_STATUS_LABELS[next];
  await logActivity(id, user.uid, user.displayName, `Báo giá v${version}: ${detail}`);
  return { status: next };
});
