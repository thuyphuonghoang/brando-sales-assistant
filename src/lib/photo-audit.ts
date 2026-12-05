// Phân loại ảnh Google Maps (MAP-PHOTO): phần thuần dựng câu lệnh và đọc kết quả Gemini.
import type { PhotoAudit, PhotoGroup } from "./types";

export const PHOTO_GROUPS: PhotoGroup[] = ["sản phẩm", "không gian", "nhân viên", "khách hàng"];

export const PHOTO_PROMPT = `Mỗi ảnh dưới đây lấy từ hồ sơ Google Maps của một doanh nghiệp. Xếp từng ảnh (theo thứ tự) vào đúng một nhóm:
- "sản phẩm": món ăn, đồ uống, sản phẩm, dịch vụ đang làm, menu
- "không gian": mặt tiền, bên trong, phòng, bàn ghế, cảnh quan
- "nhân viên": nhân viên, đầu bếp, kỹ thuật viên đang làm việc
- "khách hàng": khách đang dùng dịch vụ, nhóm khách chụp chung
- "khác": logo, ảnh chữ, ảnh không rõ
Trả JSON {"photos":[{"group":"..."}]} đúng số ảnh.`;

export const PHOTO_SCHEMA = {
  type: "object",
  properties: {
    photos: { type: "array", items: { type: "object", properties: { group: { type: "string", enum: [...PHOTO_GROUPS, "khác"] } }, required: ["group"] } },
  },
  required: ["photos"],
};

export function readPhotoGroups(json: unknown, checked: number, now = Date.now()): PhotoAudit {
  const photos = (json as { photos?: { group?: string }[] } | null)?.photos ?? [];
  const groups: PhotoAudit["groups"] = {};
  for (const p of photos) {
    const g = p.group as PhotoGroup;
    if (PHOTO_GROUPS.includes(g)) groups[g] = (groups[g] ?? 0) + 1;
  }
  return { groups, checked, checkedAt: now };
}

/** Các nhóm còn thiếu ảnh. */
export const missingGroups = (a: PhotoAudit) => PHOTO_GROUPS.filter((g) => !a.groups[g]);
