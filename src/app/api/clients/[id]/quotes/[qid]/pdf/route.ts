import { adminDb } from "@/server/firebase-admin";
import { generateQuoteFiles } from "@/server/google/docs";
import { handle } from "@/server/http";
import { logActivity } from "@/server/mail";
import { renderQuotePdf } from "@/server/quote-pdf";
import { fileResponse, loadQuoteFor } from "@/server/quote-load";

export const maxDuration = 120;

// GET: tải ngay PDF báo giá theo nhận diện BRANDO (mở trong trình duyệt để xem/in/gửi khách).
export const GET = handle(async (_req: Request, ctx: RouteContext<"/api/clients/[id]/quotes/[qid]/pdf">) => {
  const { id, qid } = await ctx.params;
  const { q } = await loadQuoteFor(id, qid);
  return fileResponse(await renderQuotePdf(q), q, "pdf", true);
});

// POST: dựng PDF → lưu Drive ROOT_FOLDER_ID/<tên khách>/ → trả link.
export const POST = handle(async (_req: Request, ctx: RouteContext<"/api/clients/[id]/quotes/[qid]/pdf">) => {
  const { id, qid } = await ctx.params;
  const { user, client, ref, q } = await loadQuoteFor(id, qid);
  const clientRef = adminDb().collection("clients").doc(id);
  const folderId = ((await clientRef.get()).get("driveFolderId") as string | undefined) ?? null;
  const files = await generateQuoteFiles(q, folderId);
  await ref.update({ pdfUrl: files.pdfUrl, docUrl: files.docUrl, driveFolderUrl: files.folderUrl, drivePath: files.path });
  if (!folderId) await clientRef.update({ driveFolderId: files.folderId });
  await logActivity(id, user.uid, user.displayName, `Xuất PDF báo giá v${q.version} cho ${client.name}`);
  return files;
});
