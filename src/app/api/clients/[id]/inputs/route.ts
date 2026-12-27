import type { ClientInputs } from "@/lib/types";
import { HttpError, loadClientFor, requireUser } from "@/server/auth";
import { InputsSchema } from "@/server/client-inputs";
import { adminDb } from "@/server/firebase-admin";
import { handle } from "@/server/http";
import { logActivity } from "@/server/mail";

// Bước 1: sale sửa link các kênh của khách (dán nhầm, bổ sung kênh). Kết quả quét cũ giữ nguyên cho tới lần quét lại.
export const PUT = handle(async (req: Request, ctx: RouteContext<"/api/clients/[id]/inputs">) => {
  const user = await requireUser();
  const { id } = await ctx.params;
  await loadClientFor(user, id);
  const inputs = Object.fromEntries(Object.entries(InputsSchema.parse(await req.json())).filter(([, v]) => v)) as ClientInputs;
  if (!Object.keys(inputs).length) throw new HttpError(400, "Cần ít nhất một link của khách hoặc mã số thuế");
  await adminDb().collection("clients").doc(id).update({ inputs, updatedAt: Date.now() });
  await logActivity(id, user.uid, user.displayName, "Sửa link các kênh");
  return { ok: true };
});
