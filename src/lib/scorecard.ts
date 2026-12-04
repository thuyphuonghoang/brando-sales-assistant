// Ghép kết quả đo được (Bộ chuẩn: số đo tự động + sales nhập) vào bảng chấm điểm của AI.
// Số đo thật luôn thắng phán đoán của AI; mục Google Maps không có dữ liệu thì không cho AI tự cho "Đạt".
import type { Assessment, CheckResult, CriterionLevel, CriterionResult } from "./types";

type Row = Assessment["scorecard"][number];

export function levelToResult(level: CriterionLevel): CheckResult {
  return level === "Yếu" ? "Chưa đạt" : level === "Không rõ" ? "Không rõ" : "Đạt";
}

const NO_EVIDENCE = /^\s*(không rõ|chưa rõ|chưa có (thông tin|dữ liệu))?\s*\.?\s*$/i;

export function applyMeasured(rows: Row[], measured: CriterionResult[] = []): Row[] {
  const byCode = new Map(measured.map((m) => [m.code, m]));
  return rows.map((r) => {
    const m = byCode.get(r.item_code);
    if (m && m.level !== "Không rõ") {
      const value = m.value && m.value !== m.level ? `${m.value} (${m.level})` : m.level;
      return { ...r, result: levelToResult(m.level), evidence: `${value} — ${m.evidence}` };
    }
    if (m && m.source === "Chưa có dữ liệu" && /maps/i.test(m.channel) && r.result !== "Không rõ") {
      return { ...r, result: "Không rõ", evidence: "Công cụ không đọc được mục này trên Google Maps — sales mở Maps kiểm tra rồi chọn kết quả." };
    }
    if (r.result === "Đạt" && NO_EVIDENCE.test(r.evidence ?? "")) return { ...r, result: "Không rõ", evidence: "Không rõ" };
    return r;
  });
}

/** Các số trong kết quả đo, được phép xuất hiện trong căn cứ của bảng chấm điểm. */
export function measuredNumbers(measured: CriterionResult[] = []): string[] {
  return measured.flatMap((m) => [m.value ?? "", m.evidence]);
}
