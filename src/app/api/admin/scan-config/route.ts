import { FieldValue } from "firebase-admin/firestore";
import { z } from "zod";
import { SCAN_PLATFORMS } from "@/lib/scan";
import { requireUser } from "@/server/auth";
import { adminDb } from "@/server/firebase-admin";
import { handle } from "@/server/http";

const KEYS = SCAN_PLATFORMS.map((p) => p.key) as [string, ...string[]];
const Body = z.object({ platform: z.enum(KEYS), paused: z.boolean() });

// Admin tạm ngừng hoặc bật lại một nền tảng trong mẫu lệnh quét.
export const POST = handle(async (req: Request) => {
  const user = await requireUser(["admin"]);
  const body = Body.parse(await req.json());
  await adminDb()
    .collection("config")
    .doc("scan")
    .set(
      {
        pausedPlatforms: body.paused ? FieldValue.arrayUnion(body.platform) : FieldValue.arrayRemove(body.platform),
        updatedAt: Date.now(),
        updatedBy: user.uid,
      },
      { merge: true },
    );
  return { ok: true };
});
