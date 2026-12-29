import { z } from "zod";
import { SCAN_PLATFORMS } from "@/lib/scan";
import { canRun } from "@/lib/scan-queue";
import { HttpError, requireUser } from "@/server/auth";
import { handle } from "@/server/http";
import { raiseAlert } from "@/server/scan";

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
  return { ok: true, ...(await raiseAlert(user, body)) };
});
