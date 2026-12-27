import { z } from "zod";
import { findDuplicate, nameKey } from "@/lib/duplicates";
import type { Client } from "@/lib/types";
import { HttpError, requireUser } from "@/server/auth";
import { adminDb } from "@/server/firebase-admin";
import { InputsSchema } from "@/server/client-inputs";
import { handle } from "@/server/http";
import { logActivity } from "@/server/mail";
import { enqueueScan } from "@/server/scan";

const Body = z
  .object({
    name: z.string().trim().min(2).max(200),
    industry: z.string().trim().min(1).max(200),
    /** Sales đã xem cảnh báo trùng và xác nhận đây là khách khác. */
    allowDuplicate: z.boolean().optional(),
    /** Tạo xong thì đưa khách vào Hàng chờ quét luôn. */
    scan: z.boolean().optional(),
    /** Chỉ admin chọn được; người khác thì khách theo team của họ. */
    serviceTeam: z.enum(["agency", "x"]).optional(),
    inputs: InputsSchema,
  })
  .refine((b) => Object.values(b.inputs).some((v) => v && v.trim() !== ""), {
    message: "Cần ít nhất một link của khách hoặc mã số thuế",
    path: ["inputs"],
  });

export const POST = handle(async (req: Request) => {
  const user = await requireUser();
  const body = Body.parse(await req.json());
  const db = adminDb();
  const mapsUrl = body.inputs.mapsUrl?.trim() || "";
  if (!body.allowDuplicate) {
    // Chặn lead trùng (góp ý chị Phượng / Team X): trùng tên (bỏ dấu, hoa thường, khoảng trắng) hoặc trùng link Google Maps.
    // Tìm trên mọi hồ sơ, kể cả của sales khác, nên chỉ báo tên khách, người phụ trách và ngày tạo.
    const key = nameKey(body.name);
    const [byKey, byName, byMaps] = await Promise.all([
      db.collection("clients").where("nameKey", "==", key).limit(5).get(),
      db.collection("clients").where("name", "==", body.name).limit(5).get(),
      mapsUrl ? db.collection("clients").where("inputs.mapsUrl", "==", mapsUrl).limit(5).get() : null,
    ]);
    const existing = [...byKey.docs, ...byName.docs, ...(byMaps?.docs ?? [])].map((d) => d.data() as Client);
    const dup = findDuplicate({ name: body.name, mapsUrl }, existing);
    if (dup) {
      throw new HttpError(
        409,
        `Đã có hồ sơ “${dup.client.name}” do ${dup.client.ownerName || "người khác"} phụ trách, tạo ngày ${new Date(dup.client.createdAt).toLocaleDateString("vi-VN", { timeZone: "Asia/Ho_Chi_Minh" })} (${dup.reason}). Nếu đây là khách khác, bấm “Vẫn tạo hồ sơ”.`,
      );
    }
  }
  const now = Date.now();
  const ref = db.collection("clients").doc();
  const client: Client = {
    id: ref.id,
    name: body.name,
    nameKey: nameKey(body.name),
    industry: body.industry,
    inputs: Object.fromEntries(Object.entries(body.inputs).filter(([, v]) => v)) as Client["inputs"],
    ownerId: user.uid,
    ownerName: user.displayName,
    collaboratorIds: [],
    teamId: user.teamId,
    ...(user.role === "admin" && body.serviceTeam ? { serviceTeam: body.serviceTeam } : {}),
    status: "research",
    sections: { company_info: {}, online_presence: {}, competitors: {}, industry_notes: {}, meeting_notes: {} },
    business: {},
    place: null,
    competitors: [],
    researchedAt: null,
    createdAt: now,
    updatedAt: now,
  };
  await ref.set(client);
  await logActivity(ref.id, user.uid, user.displayName, "Tạo hồ sơ khách hàng");
  if (body.scan) await enqueueScan(user, client);
  return { id: ref.id };
});
