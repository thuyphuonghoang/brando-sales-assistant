// Tách một lần quét thành hai phần: website (Claude tự chạy theo lịch, kết quả chờ sale kiểm) và các kênh còn lại
// (người chạy cố định quét). Thuần logic, dùng chung server + client. Không import từ ./scan hay ./standard.
import type { Criterion, ScanPart, ScanRequest, ScanResult, ScanScope } from "./types";

export type ScanLane = "auto" | "runner";

/** Mã tiêu chí đọc được ngay trên website của khách (cả hai team đều dùng tiền tố WEB-). */
export function isWebCode(code: string): boolean {
  return code.startsWith("WEB-");
}

/** Tripadvisor không cho hệ thống AI truy cập: Claude không mở, sale tự đọc rồi nhập ở bảng Chấm theo Bộ chuẩn. */
export function isSaleOnlyCode(code: string): boolean {
  return code.startsWith("TRIP-");
}

/** Yêu cầu cũ và câu hỏi thêm không có scope: người chạy làm, quét mọi kênh. */
export function laneOf(r: Pick<ScanRequest, "scope">): ScanLane {
  return r.scope === "web" ? "auto" : "runner";
}

export function inScope(code: string, scope: ScanScope | null | undefined): boolean {
  if (isSaleOnlyCode(code)) return false;
  if (!scope) return true;
  return scope === "web" ? isWebCode(code) : !isWebCode(code);
}

export function scopeCriteria(criteria: Criterion[], scope: ScanScope | null | undefined): Criterion[] {
  return criteria.filter((c) => inScope(c.code, scope));
}

/** Các phần cần tạo khi sale gửi yêu cầu. Khách chưa có link website thì không tách, người chạy quét tất cả. */
export function splitScan(criteria: Criterion[], website: string | null | undefined): (ScanScope | null)[] {
  if (!website?.trim() || scopeCriteria(criteria, "web").length === 0) return [null];
  return scopeCriteria(criteria, "other").length === 0 ? ["web"] : ["web", "other"];
}

export const PART_LABELS: Record<"web" | "other" | "all", string> = {
  web: "Website",
  other: "Các kênh khác",
  all: "Mọi kênh",
};
const PART_ORDER = ["web", "other", "all"] as const;

/** Các phần đã lưu theo thứ tự hiển thị. Kết quả lưu trước khi tách phần được coi là một phần "mọi kênh". */
export function scanParts(scan: ScanResult): { key: "web" | "other" | "all"; part: ScanPart }[] {
  const parts = scan.parts ?? { all: toPart(scan) };
  return PART_ORDER.flatMap((key) => (parts[key] ? [{ key, part: parts[key] }] : []));
}

function toPart(s: ScanResult, checked?: Pick<ScanPart, "checkedAt" | "checkedByName">): ScanPart {
  return { summary: s.summary, problems: s.problems, needsConfirm: s.needsConfirm, pastedAt: s.pastedAt, pastedByName: s.pastedByName, ...checked };
}

/**
 * Gộp kết quả một phần vào kết quả đang có: chỉ thay các mã thuộc phần đó, giữ số của phần kia.
 * Quét mọi kênh (không có scope), chưa có kết quả, hoặc khách đổi team thì thay toàn bộ.
 */
export function mergeScan(
  prev: ScanResult | null | undefined,
  next: ScanResult,
  scope: ScanScope | null | undefined,
  checked?: Pick<ScanPart, "checkedAt" | "checkedByName">,
): ScanResult {
  const key = scope ?? "all";
  if (!scope || !prev || prev.team !== next.team) return { ...next, parts: { [key]: toPart(next, checked) } };

  const keep = <T,>(o: Record<string, T> | undefined) => Object.fromEntries(Object.entries(o ?? {}).filter(([code]) => !inScope(code, scope)));
  const parts: NonNullable<ScanResult["parts"]> = { ...(prev.parts ?? { all: toPart(prev) }), [key]: toPart(next, checked) };
  // Đủ hai phần mới thì nhận định của lần quét mọi kênh trước đó không còn đúng nữa.
  if (parts.web && parts.other) delete parts.all;
  const ordered = PART_ORDER.flatMap((k) => (parts[k] ? [parts[k]] : []));
  return {
    ...next,
    values: { ...keep(prev.values), ...next.values },
    unknown: { ...keep(prev.unknown), ...next.unknown },
    summary: ordered.map((p) => p.summary).join("\n\n"),
    problems: ordered.flatMap((p) => p.problems),
    needsConfirm: ordered.flatMap((p) => p.needsConfirm),
    parts,
  };
}

/** Ngày đọc của một mã: theo phần chứa mã đó, để số cũ không mang ngày của phần vừa quét. */
export function scannedAt(scan: ScanResult | null | undefined, code: string): number | undefined {
  if (!scan) return undefined;
  return (scan.parts?.[isWebCode(code) ? "web" : "other"] ?? scan.parts?.all)?.pastedAt ?? scan.pastedAt;
}
