import { FieldValue } from "firebase-admin/firestore";
import { z } from "zod";
import type { Client, ScanRequest } from "@/lib/types";
import { HttpError, loadClientFor, requireUser } from "@/server/auth";
import { adminDb } from "@/server/firebase-admin";
import { handle } from "@/server/http";
import { logActivity } from "@/server/mail";
import { saveScan } from "@/server/scan";

const Body = z.discriminatedUnion("action", [
  z.object({ action: z.literal("approve") }),
  z.object({ action: z.literal("reject"), note: z.string().trim().min(3).max(1000) }),
]);

// Kiểm kết quả website Claude tự quét. Chỉ người vào được hồ sơ khách (sale phụ trách, cộng tác, trưởng nhóm, admin).
// approve: số vào clients/{id}.scan và được chấm điểm. reject: bỏ kết quả, yêu cầu thành "Không quét được" kèm lý do.
export const POST = handle(async (req: Request, ctx: RouteContext<"/api/scan-queue/[rid]/review">) => {
  const user = await requireUser();
  const { rid } = await ctx.params;
  const body = Body.parse(await req.json());
  const db = adminDb();
  const ref = db.collection("scanQueue").doc(rid);

  const first = await ref.get();
  if (!first.exists) throw new HttpError(404, "Không tìm thấy yêu cầu");
  const { clientId } = first.data() as ScanRequest;
  await loadClientFor(user, clientId);
  const clientRef = db.collection("clients").doc(clientId);

  await db.runTransaction(async (tx) => {
    const request = (await tx.get(ref)).data() as ScanRequest;
    const pending = ((await tx.get(clientRef)).data() as Client).scanPending?.[rid];
    if (request.status !== "review") throw new HttpError(409, "Kết quả này đã được kiểm, tải lại trang");
    const drop = { [`scanPending.${rid}`]: FieldValue.delete() };
    if (body.action === "reject") {
      tx.update(clientRef, { ...drop, updatedAt: Date.now() });
      tx.update(ref, { status: "failed", note: `${user.displayName} không dùng kết quả: ${body.note}` });
      return;
    }
    if (!pending) throw new HttpError(404, "Không thấy kết quả chờ kiểm. Bấm “Không dùng” rồi gửi yêu cầu quét lại.");
    await saveScan(tx, clientId, pending, request.scope, { checkedAt: Date.now(), checkedByName: user.displayName }, drop);
    tx.update(ref, { status: "done" });
  });

  await logActivity(clientId, user.uid, user.displayName, body.action === "approve" ? "Kiểm và dùng số website Claude tự quét" : "Không dùng kết quả website Claude tự quét");
  return { ok: true };
});
