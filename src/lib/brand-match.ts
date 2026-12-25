// Nhận diện đúng thương hiệu của khách trong kết quả Google. Trùng tên KHÔNG đủ để tính là của khách
// (vd. Phở Thìn 13 Lò Đúc và Phở Thìn Bờ Hồ là hai thương hiệu). Thuần logic, dùng chung server và test.
//  - "match": đúng tên và khớp thêm đường, số điện thoại, website hoặc kênh chính thức của khách.
//  - "unsure": có tên nhưng chưa đủ dấu hiệu, hoặc có dấu hiệu của nơi khác → sales mở link xác nhận, không tính số liệu.
//  - "other": không nhắc tên khách.
import { slugify } from "./sheets-parse";

export interface BrandIdentity {
  /** Tên trên Google Maps trước, rồi tên sales gõ. */
  names: string[];
  address?: string;
  phone?: string;
  /** Website riêng của khách (link mạng xã hội / OTA thì bỏ qua). */
  website?: string;
  /** Link kênh chính thức sales đã khai báo (fanpage, TikTok, Instagram…). */
  channels?: string[];
}

export interface MatchResult {
  status: "match" | "unsure" | "other";
  /** Vì sao: dấu hiệu khớp, hoặc điều sales cần kiểm tra. */
  reason: string;
  /** Có dấu hiệu của nơi khác cùng tên. */
  conflict?: boolean;
}

/** Từ chỉ loại hình, không giúp phân biệt thương hiệu. */
export const GENERIC = new Set(
  "nha hang quan an cafe coffee ca phe khach san hotel hotels resort homestay spa salon restaurant bar the cua tiem co so chi nhanh cong ty tnhh".split(" "),
);

/** Trang dùng chung: domain của chúng không phải website riêng của khách. */
const SHARED_HOSTS =
  /(^|\.)(facebook\.com|fb\.com|fb\.me|instagram\.com|tiktok\.com|youtube\.com|zalo\.me|linktr\.ee|shopee\.vn|lazada\.vn|google\.com|goo\.gl|g\.page|booking\.com|agoda\.com|traveloka\.com|trip\.com|airbnb\.[a-z.]+|expedia\.[a-z.]+|hotels\.com|tripadvisor\.[a-z.]+|foody\.vn|shopeefood\.vn|grab\.com)$/;

export function hostOf(url: string | undefined | null): string {
  if (!url?.trim()) return "";
  try {
    return new URL(/^https?:\/\//i.test(url.trim()) ? url.trim() : `https://${url.trim()}`).hostname.toLowerCase().replace(/^www\./, "");
  } catch {
    return "";
  }
}

export const isSharedHost = (host: string) => SHARED_HOSTS.test(host);

const wrap = (slug: string) => `-${slug}-`;
const has = (textSlug: string, slug: string) => !!slug && wrap(textSlug).includes(wrap(slug));
const digits = (s: string) => s.replace(/\D/g, "").replace(/^84(?=\d{9}$)/, "0");

/** "13 P. Lò Đúc, Hai Bà Trưng, Hà Nội" → { number: "13", street: "lo-duc", areas: ["hai-ba-trung", "ha-noi"] }. */
export function parseAddress(address: string | undefined): { number: string; street: string; areas: string[] } {
  const segs = (address ?? "").split(",").map((s) => s.trim()).filter(Boolean);
  const areaSlugs = (list: string[]) =>
    list
      .map((s) => slugify(s).replace(/(-\d{4,6})+$/, "").replace(/^(?:quan|huyen|phuong|xa|thanh-pho|tinh|tp|q|p)-(?=[a-z])/, ""))
      .filter((s) => s.length > 2 && s !== "viet-nam" && s !== "vietnam" && !/^\d/.test(s));
  for (let i = 0; i < Math.min(segs.length, 3); i++) {
    // Số nhà có thể là "13", "12A", "123/4B"; bỏ mọi thứ trước số nhà cuối cùng ("Tầng 2, 15 ...", "Ngõ 12 ...").
    const m = segs[i].match(/^(.*?)(\d+[A-Za-z]?(?:[/-]\d+[A-Za-z]?)*)\s+(\D{2,})$/);
    const named = segs[i].match(/^(?:phố|đường|P\.|Đ\.)\s*(\D{2,})$/i);
    const raw = m?.[3] ?? named?.[1];
    if (!raw) continue;
    // "Lò Đúc" không phải tiền tố "lô": chỉ bỏ tiền tố viết tắt / phố / đường đứng đầu tên đường.
    const street = slugify(raw).replace(/^(?:(?:pho|duong|p|d)-)+/, "").replace(/-(?:street|st|road|rd)$/, "");
    if (street.length > 1) return { number: m ? slugify(m[2]) : "", street, areas: areaSlugs(segs.slice(i + 1)) };
  }
  return { number: "", street: "", areas: areaSlugs(segs.slice(1)) };
}

/** Các từ riêng trong tên (bỏ từ chỉ loại hình). Tên toàn từ chung thì giữ nguyên. */
export function ownWords(name: string): string[] {
  const all = slugify(name).split("-").filter(Boolean);
  const own = all.filter((w) => !GENERIC.has(w));
  return own.length ? own : all;
}

/** Tên rút gọn để dò trong bài: bỏ địa chỉ và từ loại hình ở hai đầu ("Nhà hàng Phở Thìn 13 Lò Đúc" → "pho-thin"). */
export function coreName(name: string, address?: string): string {
  const { number, street } = parseAddress(address);
  let s = slugify(name);
  if (street) {
    const cut = wrap(s).indexOf(wrap(street));
    if (cut > 0) s = s.slice(0, cut - 1);
    if (number && s.endsWith(`-${number}`)) s = s.slice(0, -number.length - 1);
  }
  const words = s.split("-");
  while (words.length > 1 && GENERIC.has(words[0])) words.shift();
  while (words.length > 1 && GENERIC.has(words[words.length - 1])) words.pop();
  // Chỉ còn một từ thì quá chung ("Hoa"), dùng lại tên đầy đủ.
  const core = words.join("-");
  return words.length > 1 || !slugify(name).includes("-") ? core : slugify(name);
}

/** Tên dùng để tìm Google: giữ nguyên dấu, bỏ phần địa chỉ ở cuối ("Phở Thìn 13 Lò Đúc" → "Phở Thìn"). */
export function searchName(id: BrandIdentity): string {
  const name = id.names[0] ?? "";
  const core = coreName(name, id.address);
  const words = name.split(/\s+/);
  for (let n = words.length; n > 0; n--) {
    const head = words.slice(0, n).join(" ");
    if (slugify(head).endsWith(core)) return head.replace(/[\s,\-–|]+$/, "");
  }
  return name;
}

/** Tỉnh / thành phố hay gặp trong tin tức, để nhận ra bài viết về nơi khác. */
const CITIES = [
  "ha-noi", "hanoi", "ho-chi-minh", "tp-hcm", "tphcm", "sai-gon", "saigon", "da-nang", "hai-phong", "can-tho", "nha-trang", "da-lat", "hoi-an",
  "phu-quoc", "vung-tau", "ha-long", "sa-pa", "sapa", "quy-nhon", "phan-thiet", "ninh-binh", "bac-ninh", "thanh-hoa", "nghe-an",
];
const CITY_ALIAS: Record<string, string> = { hanoi: "ha-noi", "tp-hcm": "ho-chi-minh", tphcm: "ho-chi-minh", "sai-gon": "ho-chi-minh", saigon: "ho-chi-minh", sapa: "sa-pa" };
const citiesIn = (slug: string) => new Set(CITIES.filter((c) => has(slug, c)).map((c) => CITY_ALIAS[c] ?? c));

/** Chữ viết hoa đứng ngay sau tên mà không thuộc về khách: "Phở Thìn Bờ Hồ" → "Bờ Hồ". */
function otherQualifier(text: string, core: string, known: string): string | null {
  const tokens = [...text.matchAll(/[\p{L}\p{N}]+/gu)].map((m) => ({ raw: m[0], slug: slugify(m[0]), at: m.index, end: m.index + m[0].length }));
  const words = core.split("-");
  for (let i = 0; i + words.length <= tokens.length; i++) {
    if (!words.every((w, j) => tokens[i + j].slug === w)) continue;
    const nameRaw = tokens.slice(i, i + words.length).map((t) => t.raw).join("");
    // Tiêu đề viết hoa toàn bộ thì không phân biệt được tên riêng.
    if (nameRaw === nameRaw.toUpperCase()) continue;
    const extra: string[] = [];
    for (let k = i + words.length; k < tokens.length && extra.length < 4; k++) {
      const gap = text.slice(tokens[k - 1].end, tokens[k].at);
      if (!/^\s+$/.test(gap) || !/^\p{Lu}/u.test(tokens[k].raw)) break;
      extra.push(tokens[k].raw);
    }
    const slug = slugify(extra.join(" "));
    if (extra.length && !extra.every((e) => GENERIC.has(slugify(e))) && !has(known, slug) && !citiesIn(slug).size) return extra.join(" ");
  }
  return null;
}

/** So một kết quả Google (tiêu đề + đoạn trích + link) với hồ sơ nhận diện của khách. */
export function matchBrand(text: string, url: string | undefined, id: BrandIdentity): MatchResult {
  const slug = slugify(text);
  const { number, street, areas } = parseAddress(id.address);
  const host = hostOf(url);
  const site = hostOf(id.website);
  const ownSite = site && !isSharedHost(site) ? site : "";

  const link = (u: string) => u.toLowerCase().replace(/^https?:\/\/(www\.|m\.|vi-vn\.)?/, "").replace(/[/?#]+$/, "");
  if (url && id.channels?.some((c) => c && link(c) === link(url))) return { status: "match", reason: "Đúng link kênh khách khai báo" };
  if (ownSite && (host === ownSite || host.endsWith(`.${ownSite}`))) return { status: "match", reason: `Trang của khách (${ownSite})` };

  const cores = [...new Set(id.names.filter(Boolean).map((n) => coreName(n, id.address)))].filter(Boolean);
  // Tên tài khoản viết liền: tiktok.com/@spahoamai
  const joinedUrl = url ? slugify(url).replace(/-/g, "") : "";
  const core = cores.find((c) => has(slug, c)) ?? cores.find((c) => c.replace(/-/g, "").length >= 6 && joinedUrl.includes(c.replace(/-/g, "")));
  if (!core) return { status: "other", reason: "Không nhắc tên khách" };

  const known = [slugify(id.address ?? ""), ...id.names.map(slugify), ...areas].join("-");
  const phone = digits(id.phone ?? "");
  if (phone.length >= 9 && digits(text).includes(phone.slice(-9))) return { status: "match", reason: "Khớp số điện thoại" };
  if (ownSite && text.toLowerCase().includes(ownSite)) return { status: "match", reason: `Nhắc website ${ownSite}` };

  const qualifier = otherQualifier(text, core, known);
  if (qualifier) return { status: "unsure", conflict: true, reason: `Có thể là nơi khác cùng tên: “${qualifier}” đi kèm tên` };
  const mine = citiesIn(slugify(id.address ?? ""));
  const seen = citiesIn(slug);
  if (mine.size && seen.size && ![...seen].some((c) => mine.has(c))) return { status: "unsure", conflict: true, reason: "Nhắc tỉnh / thành phố khác với địa chỉ khách" };

  // Tên đường một chữ (phố Huế) dễ trùng nên phải kèm số nhà.
  if (street) {
    if (number && has(slug.replace(/-(?:pho|duong|p)-/g, "-"), `${number}-${street}`)) return { status: "match", reason: "Khớp số nhà và tên đường" };
    if (street.includes("-") && has(slug, street)) return { status: "match", reason: "Khớp tên đường" };
  }
  return { status: "unsure", reason: "Chỉ trùng tên, chưa thấy địa chỉ hoặc số điện thoại của khách" };
}
