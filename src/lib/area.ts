// Gợi ý khu vực kinh doanh (AREA) và ngôn ngữ review (MAP-LANG) từ dữ liệu đã thu thập. Thuần logic, không gọi mạng.
// Chỉ là gợi ý: sales chọn ở ô AREA thì giá trị sales luôn thắng.
import { slugify } from "./sheets-parse";

/** Tuyến phố Tây / phố đi bộ nhiều khách nước ngoài (theo slug địa chỉ). */
const PHO_TAY = ["bui-vien", "pham-ngu-lao", "de-tham", "ta-hien", "ma-may", "hang-be", "luong-ngoc-quyen", "hang-buom", "dinh-liet", "an-thuong", "biet-thu-nha-trang", "hung-vuong-nha-trang"];
/** Tỉnh, thành phố du lịch. */
const DU_LICH = ["hoi-an", "da-nang", "nha-trang", "khanh-hoa", "phu-quoc", "da-lat", "lam-dong", "ha-long", "quang-ninh", "sa-pa", "sapa", "lao-cai", "hue", "vung-tau", "phan-thiet", "mui-ne", "ninh-binh", "quy-nhon", "con-dao", "cat-ba", "ha-giang", "phong-nha"];

export type Lang = "Tiếng Việt" | "Tiếng Anh/Âu" | "Tiếng Hàn" | "Tiếng Nhật" | "Tiếng Trung" | "Tiếng Nga" | "Tiếng Thái";

const VI_CHARS = /[ăâđêôơưàáảãạằắẳẵặầấẩẫậèéẻẽẹềếểễệìíỉĩịòóỏõọồốổỗộờớởỡợùúủũụừứửữựỳýỷỹỵ]/i;

/** Tiếng Việt gõ không dấu: các từ hay gặp trong review mà tiếng Anh không có. */
const VI_NO_ACCENT = /\b(ngon|rat|qua|mon|quan|nhan vien|phuc vu|sach se|dep|thoai mai|khong|duoc|nhieu|gia ca|chu dao|nha hang|nuoc|tot|cam on|hai long)\b/i;

/** Đoán ngôn ngữ một review theo bộ chữ. Trống / chỉ emoji → null. */
export function detectLang(text: string): Lang | null {
  const t = text.trim();
  if (!t) return null;
  if (/[가-힯]/.test(t)) return "Tiếng Hàn";
  if (/[぀-ヿ]/.test(t)) return "Tiếng Nhật";
  if (/[一-鿿]/.test(t)) return "Tiếng Trung";
  if (/[Ѐ-ӿ]/.test(t)) return "Tiếng Nga";
  if (/[฀-๿]/.test(t)) return "Tiếng Thái";
  if (VI_CHARS.test(t) || VI_NO_ACCENT.test(t)) return "Tiếng Việt";
  if (/[a-z]{3,}/i.test(t)) return "Tiếng Anh/Âu";
  return null;
}

export interface LangStats {
  total: number;
  foreign: number;
  byLang: Partial<Record<Lang, number>>;
}

export function langStats(texts: string[]): LangStats {
  const byLang: Partial<Record<Lang, number>> = {};
  let total = 0;
  for (const t of texts) {
    const l = detectLang(t);
    if (!l) continue;
    total++;
    byLang[l] = (byLang[l] ?? 0) + 1;
  }
  return { total, foreign: total - (byLang["Tiếng Việt"] ?? 0), byLang };
}

export function describeLangs(s: LangStats): string {
  if (!s.total) return "";
  const parts = Object.entries(s.byLang)
    .sort((a, b) => b[1] - a[1])
    .map(([l, n]) => `${l} ${n}`);
  return `${s.foreign}/${s.total} review không phải tiếng Việt (${parts.join(", ")})`;
}

export type AreaKind = "pho-tay" | "du-lich" | "dan-cu";

/** Gợi ý nhóm khu vực từ địa chỉ + tỷ lệ review nước ngoài. */
export function suggestArea(address: string | undefined, foreignShare: number | null): { kind: AreaKind; reason: string } | null {
  if (!address) return null;
  const a = `-${slugify(address)}-`;
  const has = (s: string) => a.includes(`-${s}-`);
  const street = PHO_TAY.find(has);
  if (street) return { kind: "pho-tay", reason: `Địa chỉ trên tuyến phố nhiều khách Tây (${street.replace(/-/g, " ")})` };
  const city = DU_LICH.find(has);
  if (foreignShare != null && foreignShare >= 0.4) return { kind: city ? "pho-tay" : "du-lich", reason: `${Math.round(foreignShare * 100)}% review gần đây là khách nước ngoài` };
  if (city) return { kind: "du-lich", reason: `Địa chỉ ở điểm du lịch (${city.replace(/-/g, " ")})` };
  return { kind: "dan-cu", reason: "Không ở phố Tây / thành phố du lịch, ít review nước ngoài" };
}

/** Chọn đúng chữ trong danh sách phân loại của sheet ("khu phố Tây", "thành phố du lịch", "khu dân cư local"). */
export function matchAreaOption(kind: AreaKind, options: string[]): string | undefined {
  const key = kind === "pho-tay" ? "pho-tay" : kind === "du-lich" ? "du-lich" : "dan-cu";
  return options.find((o) => slugify(o).includes(key));
}
