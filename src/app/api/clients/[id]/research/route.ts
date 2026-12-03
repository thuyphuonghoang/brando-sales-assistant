import { loadClientFor, requireUser } from "@/server/auth";
import { adminDb } from "@/server/firebase-admin";
import { ConfigError } from "@/server/google";
import { findOnMapsViaGemini } from "@/server/google/maps-gemini";
import { findBusiness, findCompetitors } from "@/server/google/places";
import { findOnMapsViaSerper, serperKey } from "@/server/google/serper";
import { researchOnGoogle } from "@/server/google/web-search";
import { handle } from "@/server/http";
import { logActivity } from "@/server/mail";
import { auditWebsite } from "@/server/website";

export const maxDuration = 60;

// Thu thập dữ liệu: Google Business Profile + 3–5 đối thủ cùng loại, cùng khu vực, khám website (nếu có link),
// và tra Google bằng Gemini (mạng xã hội, báo chí, đánh giá ngoài Maps). Tra Google lỗi thì vẫn lưu phần còn lại.
// Thiếu khoá Places thì vẫn khám website; phần Maps báo rõ là chưa cấu hình (không dùng dữ liệu mẫu).
export const POST = handle(async (_req: Request, ctx: RouteContext<"/api/clients/[id]/research">) => {
  const user = await requireUser();
  const { id } = await ctx.params;
  const client = await loadClientFor(user, id);

  const maps = (async () => {
    try {
      const place = await findBusiness({ name: client.name, mapsUrl: client.inputs.mapsUrl });
      const competitors = place ? await findCompetitors(place, 5) : [];
      return { place, competitors, mapsError: null as string | null };
    } catch (e) {
      if (!(e instanceof ConfigError)) throw e;
      // Chưa có khoá Places → Serper.dev (nếu có khoá), không thì nhờ Gemini đọc Google Maps (số liệu có thể lệch).
      try {
        const q = { name: client.name, mapsUrl: client.inputs.mapsUrl };
        const r = serperKey() ? await findOnMapsViaSerper(q) : await findOnMapsViaGemini(q);
        return { ...r, mapsError: null as string | null };
      } catch (e2) {
        return { place: null, competitors: [], mapsError: (e2 as Error).message || "Không đọc được Google Maps — sales nhập tay số liệu Maps." };
      }
    }
  })();
  const site = client.inputs.website ? auditWebsite(client.inputs.website) : Promise.resolve(null);
  const [{ place, competitors, mapsError }, website, webResearch] = await Promise.all([maps, site, researchOnGoogle(client)]);

  const update: Record<string, unknown> = { website, mapsError, researchedAt: Date.now(), updatedAt: Date.now() };
  // Chưa có khoá Places thì giữ dữ liệu Maps cũ (nếu có), không ghi đè bằng rỗng.
  if (!mapsError) Object.assign(update, { place: place ?? null, competitors });
  // Tra Google lỗi (hết lượt, thiếu khoá) thì giữ kết quả cũ nếu có, chỉ ghi lỗi khi chưa có gì.
  if (!webResearch.error || !client.webResearch?.summary) update.webResearch = webResearch;
  await adminDb().collection("clients").doc(id).update(update);
  await logActivity(id, user.uid, user.displayName, website ? "Thu thập dữ liệu Google Maps, đối thủ, website và tra Google" : "Thu thập dữ liệu Google Maps, đối thủ và tra Google");
  return { found: !!place, competitors: competitors.length, website: !!website, mapsError, webSearch: !webResearch.error, webSearchError: webResearch.error ?? null };
});
