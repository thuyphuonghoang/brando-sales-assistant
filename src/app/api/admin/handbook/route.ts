import { z } from "zod";
import { docIdFromUrl } from "@/lib/handbook";
import { HttpError, requireUser } from "@/server/auth";
import { listHandbooks, removeHandbook, serviceAccountEmail, syncHandbook } from "@/server/handbook";
import { handle } from "@/server/http";

// Cẩm nang bán hàng cho trợ lý (chỉ admin). Trả về danh sách mục, không trả cả nội dung.
export const GET = handle(async () => {
  await requireUser(["admin"]);
  const docs = await listHandbooks();
  return {
    serviceAccount: serviceAccountEmail(),
    items: docs.map((d) => ({
      id: d.id,
      title: d.title,
      team: d.team,
      sections: d.sections.length,
      chars: d.sections.reduce((a, s) => a + s.text.length, 0),
      skipped: d.skipped,
      syncedAt: d.syncedAt,
    })),
  };
});

const Body = z.object({ url: z.string().trim().min(10), team: z.enum(["all", "agency", "x"]).default("all") });

/** Thêm cẩm nang hoặc đọc lại cẩm nang đã có (cùng link). */
export const POST = handle(async (req: Request) => {
  await requireUser(["admin"]);
  const body = Body.parse(await req.json());
  const id = docIdFromUrl(body.url);
  if (!id) throw new HttpError(400, "Link không đúng dạng Google Docs (docs.google.com/document/d/…).");
  const doc = await syncHandbook(id, body.team);
  return { id: doc.id, title: doc.title, sections: doc.sections.length, skipped: doc.skipped };
});

export const DELETE = handle(async (req: Request) => {
  await requireUser(["admin"]);
  const id = new URL(req.url).searchParams.get("id");
  if (!id) throw new HttpError(400, "Thiếu id tài liệu");
  await removeHandbook(id);
  return { ok: true };
});
