import { HttpError, loadClientFor, loadClientTeam, requireUser } from "@/server/auth";
import { adminDb } from "@/server/firebase-admin";
import { ConfigError } from "@/server/google";
import { findOnMapsViaGemini } from "@/server/google/maps-gemini";
import { findBusiness, findCompetitors } from "@/server/google/places";
import { fetchMapsExtra } from "@/server/google/outscraper";
import { auditPhotos } from "@/server/google/photos";
import { fetchSeoMetrics } from "@/server/google/dataforseo";
import type { BrandIdentity } from "@/lib/brand-match";
import type { PlaceInfo } from "@/lib/types";
import { ownDomain } from "@/lib/seo-metrics";
import { findBrandSignals, findOnMapsViaSerper, findOtaHints, serperKey } from "@/server/google/serper";
import { researchOnGoogle } from "@/server/google/web-search";
import { handle } from "@/server/http";
import { logActivity } from "@/server/mail";
import { auditWebsite } from "@/server/website";
import { loadScanConfig } from "@/server/scan";

export const maxDuration = 60;

const identityOf = (p: PlaceInfo): BrandIdentity => ({ names: [p.name], address: p.address, phone: p.phone, website: p.website });

// Thu thập dữ liệu: Google Business Profile + 3–5 đối thủ cùng loại, cùng khu vực, khám website (nếu có link),
// và tra Google bằng Gemini (mạng xã hội, báo chí, đánh giá ngoài Maps). Tra Google lỗi thì vẫn lưu phần còn lại.
// Thiếu khoá Places thì vẫn khám website; phần Maps báo rõ là chưa cấu hình (không dùng dữ liệu mẫu).
export const POST = handle(async (_req: Request, ctx: RouteContext<"/api/clients/[id]/research">) => {
  const user = await requireUser();
  const { id } = await ctx.params;
  const client = await loadClientFor(user, id);
  if ((await loadScanConfig()).apiResearch === false) {
    throw new HttpError(409, "Thu thập tự động bằng API đã tắt ở trang Quản trị. Gửi yêu cầu quét các kênh bằng Claude ở đầu tab Research.");
  }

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
  // Sau khi có địa điểm: Outscraper (xác minh, phân bố sao, bài viết, phản hồi review), phân loại ảnh, gợi ý Trip/OTA.
  // Khách của Team X: thêm tìm báo chí, hồ sơ mạng xã hội, báo của đối thủ (Serper). Khách Agency không tốn lượt này.
  const teamX = (await loadClientTeam(client, user)) === "x";
  const extras = maps.then(async ({ place, competitors }) => {
    // Team X: DR, backlink, traffic tự nhiên của website (DataForSEO), chỉ khi bật DATAFORSEO_ENABLED.
    const domain = ownDomain(client.inputs.website) ?? ownDomain(place?.website);
    // Hồ sơ nhận diện để lọc đúng thương hiệu, không lẫn nơi trùng tên. Maps không ra lần này thì dùng địa điểm đã lưu.
    const at = place ?? client.place;
    const { website, fanpage, tiktok, instagram } = client.inputs;
    const brand: BrandIdentity = {
      names: [...new Set([at?.name, client.name].filter((n): n is string => !!n))],
      address: at?.address,
      phone: at?.phone,
      website: ownDomain(website) ? website : at?.website,
      channels: [fanpage, tiktok, instagram].filter((c): c is string => !!c),
    };
    const [mapsExtra, photoAudit, otaHints, brandSignals, seoMetrics] = await Promise.all([
      place ? fetchMapsExtra(place) : Promise.resolve(null),
      auditPhotos(place),
      findOtaHints(brand),
      teamX ? findBrandSignals(brand, competitors.map(identityOf)) : Promise.resolve(null),
      teamX && domain ? fetchSeoMetrics(domain) : Promise.resolve(null),
    ]);
    return { mapsExtra, photoAudit, otaHints, brandSignals, seoMetrics };
  });
  // Chờ Maps tối đa 8 giây để tra Google kèm địa chỉ; lâu hơn thì dùng địa điểm đã lưu lần trước.
  const google = Promise.race([maps.then((m) => m.place), new Promise<null>((r) => setTimeout(() => r(null), 8_000))]).then((p) => researchOnGoogle(client, p ?? client.place));
  const site = client.inputs.website ? auditWebsite(client.inputs.website) : Promise.resolve(null);
  const [{ place, competitors, mapsError }, website, webResearch, { mapsExtra, photoAudit, otaHints, brandSignals, seoMetrics }] = await Promise.all([maps, site, google, extras]);

  const update: Record<string, unknown> = { website, mapsError, researchedAt: Date.now(), updatedAt: Date.now() };
  // Chưa có khoá Places thì giữ dữ liệu Maps cũ (nếu có), không ghi đè bằng rỗng.
  if (!mapsError) Object.assign(update, { place: place ?? null, competitors });
  // Dịch vụ phụ không chạy (thiếu khoá) → giữ kết quả cũ; chạy mà lỗi thì chỉ ghi khi chưa có gì.
  for (const [k, v, old] of [
    ["mapsExtra", mapsExtra, client.mapsExtra],
    ["photoAudit", photoAudit, client.photoAudit],
    ["otaHints", otaHints, client.otaHints],
    ["brandSignals", brandSignals, client.brandSignals],
    ["seoMetrics", seoMetrics, client.seoMetrics],
  ] as const) {
    if (v && (!v.error || !old || old.error)) update[k] = v;
  }
  // Số SEO cũ đo nhầm domain dùng chung (vd. facebook.com khi khách chưa có website) → bỏ.
  if (!update.seoMetrics && client.seoMetrics && !ownDomain(client.seoMetrics.domain)) update.seoMetrics = null;
  // Tra Google lỗi (hết lượt, thiếu khoá) thì giữ kết quả cũ nếu có, chỉ ghi lỗi khi chưa có gì.
  if (!webResearch.error || !client.webResearch?.summary) update.webResearch = webResearch;
  await adminDb().collection("clients").doc(id).update(update);
  await logActivity(id, user.uid, user.displayName, website ? "Thu thập dữ liệu Google Maps, đối thủ, website và tra Google" : "Thu thập dữ liệu Google Maps, đối thủ và tra Google");
  return { mapsExtra: mapsExtra ? (mapsExtra.error ?? "ok") : null, found: !!place, competitors: competitors.length, website: !!website, mapsError, webSearch: !webResearch.error, webSearchError: webResearch.error ?? null };
});
