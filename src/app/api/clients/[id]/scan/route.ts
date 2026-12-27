import { z } from "zod";
import { isOpen } from "@/lib/scan-queue";
import { splitScan } from "@/lib/scan-scope";
import type { ScanRequest } from "@/lib/types";
import { HttpError, loadClientFor, requireUser } from "@/server/auth";
import { adminDb } from "@/server/firebase-admin";
import { loadCatalog } from "@/server/google/sheets";
import { handle } from "@/server/http";
import { logActivity } from "@/server/mail";

const Body = z.discriminatedUnion("kind", [
  z.object({ kind: z.literal("scan") }),
  z.object({ kind: z.literal("question"), question: z.string().trim().min(3).max(1000) }),
]);

// Sale gửi yêu cầu vào Hàng chờ: quét hiện trạng các kênh của khách, hoặc một câu hỏi thêm về khách.
// Yêu cầu quét tách thành hai: website do Claude tự quét theo lịch (kết quả chờ sale kiểm), các kênh còn lại do người chạy
// cố định làm trên PC văn phòng (xem trang /queue). Khách chưa có link website thì chỉ có một yêu cầu cho người chạy.
export const POST = handle(async (req: Request, ctx: RouteContext<"/api/clients/[id]/scan">) => {
  const user = await requireUser();
  const { id } = await ctx.params;
  const client = await loadClientFor(user, id);
  const body = Body.parse(await req.json());
  const db = adminDb();

  if (body.kind === "scan") {
    const same = await db.collection("scanQueue").where("clientId", "==", id).get();
    const open = same.docs.map((d) => d.data() as ScanRequest).find((r) => r.kind === "scan" && (isOpen(r) || r.status === "review"));
    if (open?.status === "review") throw new HttpError(409, "Kết quả quét website đang chờ kiểm. Kiểm xong rồi gửi yêu cầu mới.");
    if (open) throw new HttpError(409, `Khách này đã có yêu cầu quét ${open.status === "running" ? "đang quét" : "đang chờ"}`);
  }

  const serviceTeam = user.serviceTeam ?? "agency";
  const doc: Omit<ScanRequest, "id"> = {
    kind: body.kind,
    clientId: id,
    clientName: client.name,
    serviceTeam,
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
  const scopes = body.kind === "scan" ? splitScan((await loadCatalog(serviceTeam)).criteria, client.inputs?.website || client.place?.website) : [null];
  const batch = db.batch();
  const ids = scopes.map((scope) => {
    const ref = db.collection("scanQueue").doc();
    batch.set(ref, { ...doc, ...(scope ? { scope } : {}) });
    return ref.id;
  });
  await batch.commit();
  await logActivity(id, user.uid, user.displayName, body.kind === "scan" ? "Gửi yêu cầu quét các kênh vào Hàng chờ" : "Gửi câu hỏi thêm vào Hàng chờ");
  return { id: ids[0], ids };
});
