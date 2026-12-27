// Bước 5: theo dõi khách sau khi gửi báo giá và nhắc sale. Thuần logic, dùng chung danh sách khách và hồ sơ khách.
import type { ConcernTopic, FollowUp } from "./types";

const DAY = 86_400_000;
/** Đổi mốc nhắc ở đây. */
export const FOLLOW_UP_LIMITS = { silentDays: 3, expiryDays: 2 };

export const CONCERNS: { key: ConcernTopic; label: string; ask: string; next: string }[] = [
  { key: "price", label: "Giá", ask: "Khách muốn mức nào?", next: "Soạn bản mới với gói thấp hơn hoặc chia giai đoạn. Không tự giảm giá." },
  { key: "result", label: "Hiệu quả", ask: "Khách nghi ngờ điều gì?", next: "Dùng phần Kết quả kỳ vọng ở Bước 4 và số liệu có nguồn để giải thích." },
  { key: "decider", label: "Người quyết định", ask: "Ai quyết định, cần gì để duyệt?", next: "Hẹn ngày gặp người quyết định và mở trang trình bày cho họ xem." },
  { key: "other", label: "Lý do khác", ask: "Khách băn khoăn điều gì?", next: "Ghi rõ rồi hẹn ngày liên hệ lại." },
];

export interface Reminder {
  text: string;
  urgent: boolean;
}

/** null = chưa cần nhắc. Khách đã chốt hoặc từ chối thì không nhắc nữa. */
export function reminderFor(f: FollowUp | null | undefined, now: number): Reminder | null {
  if (!f || (f.state !== "sent" && f.state !== "considering")) return null;
  if (f.nextAt && now >= f.nextAt) return { text: "Đến hẹn liên hệ lại khách", urgent: true };
  if (now > f.expiresAt) return { text: `Báo giá v${f.version} đã hết hiệu lực`, urgent: true };
  const left = Math.ceil((f.expiresAt - now) / DAY);
  if (left <= FOLLOW_UP_LIMITS.expiryDays) return { text: `Báo giá v${f.version} còn ${left} ngày hiệu lực`, urgent: true };
  // Đã có lịch hẹn phía trước thì không nhắc "chưa cập nhật".
  const silent = Math.floor((now - f.updatedAt) / DAY);
  if (!f.nextAt && silent >= FOLLOW_UP_LIMITS.silentDays) return { text: `${silent} ngày chưa cập nhật tình hình khách`, urgent: false };
  return null;
}

export const FOLLOW_UP_LABELS: Record<FollowUp["state"], string> = { sent: "Đã gửi, chờ phản hồi", considering: "Đang cân nhắc", won: "Khách chốt", lost: "Khách từ chối" };
