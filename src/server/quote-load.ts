import "server-only";
import type { Quote } from "@/lib/types";
import { HttpError, loadClientFor, requireUser } from "./auth";
import { adminDb } from "./firebase-admin";
import { folderName } from "./google/docs";

/** Đọc báo giá (kiểm quyền truy cập khách như mọi route báo giá khác). */
export async function loadQuoteFor(id: string, qid: string) {
  const user = await requireUser();
  const client = await loadClientFor(user, id);
  const ref = adminDb().collection("clients").doc(id).collection("quotes").doc(qid);
  const snap = await ref.get();
  if (!snap.exists) throw new HttpError(404, "Không tìm thấy báo giá");
  return { user, client, ref, q: { ...(snap.data() as Quote), id: snap.id } };
}

/** Phản hồi tải file với tên tiếng Việt (RFC 5987) + tên ASCII dự phòng. */
export function fileResponse(body: Buffer, q: Quote, ext: "pdf" | "xlsx", inline = false) {
  const name = `Bao gia ${folderName(q.clientSnapshot.name)} v${q.version}.${ext}`;
  const ascii = name.normalize("NFD").replace(/[̀-ͯ]/g, "").replace(/đ/g, "d").replace(/Đ/g, "D").replace(/[^\x20-\x7e]/g, "_").replace(/"/g, "");
  const type = ext === "pdf" ? "application/pdf" : "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet";
  return new Response(new Uint8Array(body), {
    headers: {
      "Content-Type": type,
      "Content-Disposition": `${inline ? "inline" : "attachment"}; filename="${ascii}"; filename*=UTF-8''${encodeURIComponent(name)}`,
      "Cache-Control": "private, no-store",
    },
  });
}
