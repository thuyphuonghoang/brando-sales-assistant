import "server-only";
// Cẩm nang bán hàng (SOP) cho trợ lý: admin dán link Google Docs → xuất Markdown qua Drive API (service account cần quyền xem,
// hoặc tài liệu để "Bất kỳ ai có đường liên kết") → chia mục, bỏ mục nhạy cảm → lưu handbook/{docId} (chỉ server đọc ghi).
import { drive as driveApi } from "@googleapis/drive";
import { cleanHandbook, splitSections, type HandbookDoc } from "@/lib/handbook";
import type { ServiceTeam } from "@/lib/types";
import { HttpError } from "./auth";
import { adminDb } from "./firebase-admin";
import { googleAuth, googleMode } from "./google";
import { MOCK_HANDBOOK_ID, mockHandbookMarkdown } from "./fixtures/handbook";

const col = () => adminDb().collection("handbook");

async function exportDoc(id: string): Promise<{ title: string; markdown: string }> {
  if (googleMode() === "mock") {
    if (id !== MOCK_HANDBOOK_ID) throw new HttpError(404, "Không mở được tài liệu này (chế độ thử chỉ có tài liệu mẫu).");
    return { title: "SOP mẫu", markdown: mockHandbookMarkdown };
  }
  const drive = driveApi({ version: "v3", auth: googleAuth() });
  try {
    const meta = await drive.files.get({ fileId: id, fields: "name, mimeType", supportsAllDrives: true });
    if (meta.data.mimeType !== "application/vnd.google-apps.document") throw new HttpError(400, "Link này không phải Google Docs.");
    const res = await drive.files.export({ fileId: id, mimeType: "text/markdown" }, { responseType: "text" });
    return { title: meta.data.name ?? id, markdown: String(res.data ?? "") };
  } catch (e) {
    if (e instanceof HttpError) throw e;
    const status = (e as { code?: number; status?: number }).code ?? (e as { status?: number }).status;
    if (status === 404 || status === 403) {
      const email = serviceAccountEmail();
      throw new HttpError(
        400,
        `App chưa có quyền xem tài liệu này. Chia sẻ tài liệu (quyền Xem) cho ${email ?? "email service account của app"}, hoặc để "Bất kỳ ai có đường liên kết đều xem được", rồi thử lại.`,
      );
    }
    throw e;
  }
}

export function serviceAccountEmail(): string | null {
  const raw = process.env.GOOGLE_SERVICE_ACCOUNT_JSON;
  if (!raw) return null;
  try {
    return JSON.parse(raw.trim().startsWith("{") ? raw : Buffer.from(raw, "base64").toString("utf8")).client_email ?? null;
  } catch {
    return null;
  }
}

/** Thêm hoặc đọc lại một cẩm nang. */
export async function syncHandbook(id: string, team: HandbookDoc["team"]): Promise<HandbookDoc> {
  const { title, markdown } = await exportDoc(id);
  const { sections, skipped } = splitSections(cleanHandbook(markdown));
  if (!sections.length) throw new HttpError(400, "Tài liệu trống hoặc không đọc được chữ.");
  const doc: HandbookDoc = { id, title, team, sections, skipped, syncedAt: Date.now() };
  await col().doc(id).set(doc);
  cache = null;
  return doc;
}

export async function removeHandbook(id: string) {
  await col().doc(id).delete();
  cache = null;
}

export async function listHandbooks(): Promise<HandbookDoc[]> {
  const snap = await col().get();
  return snap.docs.map((d) => d.data() as HandbookDoc).sort((a, b) => a.title.localeCompare(b.title, "vi"));
}

// Cẩm nang ít khi đổi: nhớ 5 phút để mỗi câu hỏi không phải đọc lại cả tài liệu từ Firestore.
let cache: { at: number; docs: HandbookDoc[] } | null = null;

export async function handbooksFor(team: ServiceTeam): Promise<HandbookDoc[]> {
  if (!cache || Date.now() - cache.at > 5 * 60_000) cache = { at: Date.now(), docs: await listHandbooks() };
  return cache.docs.filter((d) => d.team === "all" || d.team === team);
}
