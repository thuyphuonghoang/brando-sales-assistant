import { FieldValue } from "firebase-admin/firestore";
import { z } from "zod";
import { SCAN_PLATFORMS } from "@/lib/scan";
import { canRun } from "@/lib/scan-queue";
import { HttpError, requireUser } from "@/server/auth";
import { adminDb } from "@/server/firebase-admin";
import { handle } from "@/server/http";
import { sendMail } from "@/server/mail";
import { adminRecipients } from "@/server/scan";

const KEYS = SCAN_PLATFORMS.map((p) => p.key) as [string, ...string[]];
const Body = z.object({
  kind: z.enum(["limit", "risk"]),
  platform: z.enum(KEYS).optional(),
  note: z.string().trim().max(1000).optional().default(""),
});

// Người chạy báo cho admin: Claude sắp chạm giới hạn dùng, hoặc một nền tảng chặn (CAPTCHA, đòi xác minh, đăng xuất,
// cảnh báo hành vi tự động). Báo rủi ro kèm nền tảng thì tạm ngừng nền tảng đó cho mọi yêu cầu sau, như skill quy định,
// cho tới khi admin bật lại ở trang Quản trị.
export const POST = handle(async (req: Request) => {
  const user = await requireUser();
  if (!canRun(user)) throw new HttpError(403, "Chỉ người chạy cố định hoặc admin gửi được cảnh báo");
  const body = Body.parse(await req.json());
  if (body.kind === "risk" && !body.platform && !body.note) throw new HttpError(400, "Chọn nền tảng hoặc ghi rủi ro gặp phải");
  const db = adminDb();
  const label = SCAN_PLATFORMS.find((p) => p.key === body.platform)?.label;
  const pause = body.kind === "risk" && !!body.platform;

  if (pause) {
    await db.collection("config").doc("scan").set(
      { pausedPlatforms: FieldValue.arrayUnion(body.platform), updatedAt: Date.now(), updatedBy: user.uid },
      { merge: true },
    );
  }
  await db.collection("scanAlerts").add({ ...body, by: user.uid, byName: user.displayName, paused: pause, at: Date.now() });

  const subject = body.kind === "limit" ? "Claude trên PC quét sắp chạm giới hạn dùng" : `Rủi ro khi quét${label ? `: ${label}` : ""}`;
  const lines = [
    `${user.displayName} báo từ Hàng chờ quét lúc ${new Date().toLocaleString("vi-VN", { timeZone: "Asia/Ho_Chi_Minh" })}.`,
    body.kind === "limit"
      ? "Tài khoản Claude của người chạy sắp chạm giới hạn dùng. Các yêu cầu sau có thể phải chờ tới khi giới hạn mở lại."
      : `${label ? `${label} đã được tạm ngừng cho mọi yêu cầu sau. ` : ""}Kiểm tra tài khoản quét trên PC trước khi bật lại ở trang Quản trị.`,
    ...(body.note ? [`Ghi chú: ${body.note}`] : []),
  ];
  const to = await adminRecipients();
  await sendMail(to, subject, lines, pause ? "/admin" : "/queue");
  return { ok: true, paused: pause, mailed: to.length };
});
