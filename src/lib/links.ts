// Bước 1: sale dán nhiều link một lần, app tự nhận ra kênh theo địa chỉ. Link lạ thì để sale chọn kênh.
import type { ClientInputs } from "./types";

export type ChannelKey = keyof ClientInputs;

export const CHANNELS: { key: ChannelKey; label: string }[] = [
  { key: "website", label: "Website" },
  { key: "mapsUrl", label: "Google Maps" },
  { key: "fanpage", label: "Fanpage" },
  { key: "tiktok", label: "TikTok" },
  { key: "instagram", label: "Instagram" },
  { key: "tripadvisor", label: "Tripadvisor" },
  { key: "booking", label: "Booking" },
  { key: "agoda", label: "Agoda" },
  { key: "taxCode", label: "Mã số thuế" },
];
export const channelLabel = (k: string) => CHANNELS.find((c) => c.key === k)?.label ?? k;

export interface LinkRow {
  value: string;
  /** null = app không nhận ra (hoặc kênh đã có link khác), sale phải chọn. */
  channel: ChannelKey | null;
}

export const onHost = (host: string, ...domains: string[]) => domains.some((d) => host === d || host.endsWith(`.${d}`));
/** Trang mạng xã hội, sàn và link rút gọn không phải website riêng của khách. */
export const NOT_WEBSITE = ["youtube.com", "youtu.be", "zalo.me", "shopee.vn", "lazada.vn", "linkedin.com", "threads.net", "threads.com", "x.com", "twitter.com", "linktr.ee", "bit.ly", "tinyurl.com", "goo.gl", "google.com", "google.com.vn", "foody.vn", "traveloka.com", "airbnb.com"];

export function detectChannel(value: string): ChannelKey | null {
  if (/^\d{10}(-\d{3})?$/.test(value)) return "taxCode";
  let u: URL;
  try {
    u = new URL(/^https?:\/\//i.test(value) ? value : `https://${value}`);
  } catch {
    return null;
  }
  const host = u.hostname.toLowerCase().replace(/^(www|m)\./, "");
  if (!host.includes(".")) return null;
  if (onHost(host, "maps.app.goo.gl", "g.page") || host.startsWith("maps.google.") || (/(^|\.)(google\.[a-z.]+|goo\.gl)$/.test(host) && u.pathname.startsWith("/maps"))) return "mapsUrl";
  if (onHost(host, "facebook.com", "fb.com", "fb.me")) return "fanpage";
  if (onHost(host, "tiktok.com")) return "tiktok";
  if (onHost(host, "instagram.com")) return "instagram";
  if (/(^|\.)tripadvisor\.[a-z.]+$/.test(host)) return "tripadvisor";
  if (onHost(host, "booking.com")) return "booking";
  if (onHost(host, "agoda.com")) return "agoda";
  return onHost(host, ...NOT_WEBSITE) ? null : "website";
}

/** Tách ô dán thành từng link. Kênh đã có link thì link sau để sale chọn, không ghi đè im lặng. */
export function parseLinks(text: string): LinkRow[] {
  const seen = new Set<string>();
  const used = new Set<ChannelKey>();
  const rows: LinkRow[] = [];
  for (const raw of text.split(/[\s;]+/)) {
    const value = raw.replace(/^[,<("']+|[,>)"']+$/g, "");
    if (!value || seen.has(value)) continue;
    // Chữ thường lẫn trong đoạn dán ("Fanpage:", "đây ạ") không phải link.
    if (!/^\d{10}(-\d{3})?$/.test(value) && !/^(https?:\/\/)?[a-z0-9-]+(\.[a-z0-9-]+)+([/?#:].*)?$/i.test(value)) continue;
    seen.add(value);
    let channel = detectChannel(value);
    if (channel && used.has(channel)) channel = null;
    if (channel) used.add(channel);
    rows.push({ value, channel });
  }
  return rows;
}

export function rowsToInputs(rows: LinkRow[]): ClientInputs {
  return Object.fromEntries(rows.filter((r) => r.channel).map((r) => [r.channel, r.value]));
}
