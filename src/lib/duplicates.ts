import type { Client } from "./types";

/** Khoá so sánh tên doanh nghiệp: bỏ dấu tiếng Việt, hoa thường, ký tự đặc biệt và khoảng trắng thừa. */
export function nameKey(name: string): string {
  return name
    .normalize("NFD")
    .replace(/[̀-ͯ]/g, "")
    .replace(/[đĐ]/g, "d")
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, " ")
    .trim();
}

/** Tìm hồ sơ trùng theo tên (đã chuẩn hoá) hoặc link Google Maps. Trả về hồ sơ đầu tiên và lý do trùng. */
export function findDuplicate(
  input: { name: string; mapsUrl?: string },
  existing: Pick<Client, "name" | "inputs" | "ownerName" | "createdAt">[],
): { client: Pick<Client, "name" | "inputs" | "ownerName" | "createdAt">; reason: string } | null {
  const key = nameKey(input.name);
  const maps = input.mapsUrl?.trim();
  for (const c of existing) {
    if (maps && c.inputs?.mapsUrl?.trim() === maps) return { client: c, reason: "trùng link Google Maps" };
  }
  for (const c of existing) {
    if (key && nameKey(c.name) === key) return { client: c, reason: "trùng tên doanh nghiệp" };
  }
  return null;
}
