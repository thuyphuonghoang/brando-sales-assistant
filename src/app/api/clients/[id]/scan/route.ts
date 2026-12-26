import { z } from "zod";
import { isOpen } from "@/lib/scan-queue";
import type { ScanRequest } from "@/lib/types";
import { HttpError, loadClientFor, loadClientTeam, requireUser } from "@/server/auth";
import { adminDb } from "@/server/firebase-admin";
import { handle } from "@/server/http";
import { logActivity } from "@/server/mail";

const Body = z.discriminatedUnion("kind", [
  z.object({ kind: z.literal("scan") }),
  z.object({ kind: z.literal("question"), question: z.string().trim().min(3).max(1000) }),
]);

// Sale gửi yêu cầu vào Hàng chờ: quét hiện trạng các kênh của khách, hoặc một câu hỏi thêm về khách.
// Người chạy cố định làm lần lượt trên PC văn phòng bằng Claude in Chrome (xem trang /queue).
export const POST = handle(async (req: Request, ctx: RouteContext<"/api/clients/[id]/scan">) => {
  const user = await requireUser();
  const { id } = await ctx.params;
  const client = await loadClientFor(user, id);
  const body = Body.parse(await req.json());
  const db = adminDb();

  if (body.kind === "scan") {
    const same = await db.collection("scanQueue").where("clientId", "==", id).get();
    const open = same.docs.map((d) => d.data() as ScanRequest).find((r) => r.kind === "scan" && isOpen(r));
    if (open) throw new HttpError(409, `Khách này đã có yêu cầu quét ${open.status === "running" ? "đang quét" : "đang chờ"}`);
  }

  const doc: Omit<ScanRequest, "id"> = {
    kind: body.kind,
    clientId: id,
    clientName: client.name,
    serviceTeam: await loadClientTeam(client, user),
    ...(body.kind === "question" ? { question: body.question } : {}),
    status: "waiting",
    requestedBy: user.uid,
    requestedByName: user.displayName,
    createdAt: Date.now(),
    startedAt: null,
    finishedAt: null,
    runnerId: null,
    runnerName: null,
    note: null,
  };
  const ref = await db.collection("scanQueue").add(doc);
  await logActivity(id, user.uid, user.displayName, body.kind === "scan" ? "Gửi yêu cầu quét các kênh vào Hàng chờ" : "Gửi câu hỏi thêm vào Hàng chờ");
  return { id: ref.id };
});
