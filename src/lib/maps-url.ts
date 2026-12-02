// Đọc link Google Maps mà sales dán vào: tên địa điểm, toạ độ ghim, place_id (nếu có).
// Dùng để tìm đúng doanh nghiệp trên Places API thay vì chỉ tìm theo tên (dễ ra chi nhánh/doanh nghiệp trùng tên).

export interface MapsLink {
  name?: string;
  lat?: number;
  lng?: number;
  placeId?: string;
}

/** Link rút gọn cần mở ra mới đọc được (maps.app.goo.gl, goo.gl/maps). */
export function isShortMapsUrl(url: string): boolean {
  try {
    const u = new URL(url);
    return u.hostname === "maps.app.goo.gl" || (u.hostname === "goo.gl" && u.pathname.startsWith("/maps"));
  } catch {
    return false;
  }
}

/** Chỉ đi theo chuyển hướng tới tên miền Google (tránh bị dắt sang máy khác). */
export function isGoogleHost(url: string): boolean {
  try {
    const h = new URL(url).hostname;
    return /(^|\.)google\.[a-z.]+$/.test(h) || h === "maps.app.goo.gl" || h === "goo.gl";
  } catch {
    return false;
  }
}

const num = (s: string | undefined) => (s != null && Number.isFinite(Number(s)) ? Number(s) : undefined);

export function parseMapsUrl(raw?: string): MapsLink {
  if (!raw) return {};
  const out: MapsLink = {};
  let url: URL | null = null;
  try {
    url = new URL(raw.trim());
  } catch {
    return {};
  }
  const full = decodeURIComponent(url.href);

  const name = url.pathname.match(/\/maps\/place\/([^/@?]+)/)?.[1];
  if (name) out.name = decodeURIComponent(name).replace(/\+/g, " ").trim();
  const q = url.searchParams.get("q") ?? url.searchParams.get("query");
  if (!out.name && q && !/^-?\d+(\.\d+)?,\s*-?\d+(\.\d+)?$/.test(q)) out.name = q.replace(/^place_id:\S+\s*/, "").trim() || undefined;

  const pid = url.searchParams.get("query_place_id") ?? full.match(/place_id[:=](ChIJ[\w-]+)/)?.[1];
  if (pid && /^ChIJ[\w-]+$/.test(pid)) out.placeId = pid;

  // !3d<lat>!4d<lng> là toạ độ ghim của địa điểm; @lat,lng chỉ là tâm bản đồ (dùng khi không có ghim).
  const pin = full.match(/!3d(-?\d+(?:\.\d+)?)!4d(-?\d+(?:\.\d+)?)/);
  const center = full.match(/@(-?\d+(?:\.\d+)?),(-?\d+(?:\.\d+)?)/);
  const qll = q?.match(/^(-?\d+(?:\.\d+)?),\s*(-?\d+(?:\.\d+)?)$/);
  const ll = pin ?? qll ?? center;
  if (ll) {
    const lat = num(ll[1]);
    const lng = num(ll[2]);
    if (lat != null && lng != null && Math.abs(lat) <= 90 && Math.abs(lng) <= 180) Object.assign(out, { lat, lng });
  }
  return out;
}

/** Khoảng cách (mét) giữa hai toạ độ. */
export function distanceMeters(a: { lat: number; lng: number }, b: { lat: number; lng: number }): number {
  const R = 6371000;
  const rad = (d: number) => (d * Math.PI) / 180;
  const dLat = rad(b.lat - a.lat);
  const dLng = rad(b.lng - a.lng);
  const h = Math.sin(dLat / 2) ** 2 + Math.cos(rad(a.lat)) * Math.cos(rad(b.lat)) * Math.sin(dLng / 2) ** 2;
  return 2 * R * Math.asin(Math.sqrt(h));
}
