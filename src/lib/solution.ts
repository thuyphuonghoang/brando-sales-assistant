// Bước 4: bài giải pháp cho sale, ghép từ số đã đo và chữ Leader viết trong Bộ chuẩn. Không dùng AI, không bịa số.
import type { GoalFindings } from "./goals";
import type { CaseDef, Client, PriceItem, SolutionKey, StandardPackage } from "./types";

export const SOLUTION_PARTS: { key: SolutionKey; label: string; hint: string }[] = [
  { key: "situation", label: "Hiện trạng", hint: "Các kênh của khách đang ra sao" },
  { key: "problem", label: "Vấn đề", hint: "Điều gì đang cản mục tiêu của khách" },
  { key: "cause", label: "Nguyên nhân", hint: "Vì sao có vấn đề đó" },
  { key: "solution", label: "Giải pháp", hint: "Phát triển kênh nào, vì sao" },
  { key: "plan", label: "Hướng triển khai", hint: "Việc cụ thể theo thứ tự và kết quả kỳ vọng" },
];

const bullets = (xs: string[]) => xs.map((x) => `- ${x}`).join("\n");
const para = (...xs: (string | undefined | false)[]) => xs.filter((x): x is string => !!x && !!x.trim()).join("\n");

export function buildSolution(input: { findings: GoalFindings; caseDef: CaseDef | null; pkg: StandardPackage | null; prices: Map<string, PriceItem> }): Record<SolutionKey, string> {
  const { findings: f, caseDef: c, pkg, prices } = input;
  const variant = c?.variants?.find((v) => v.code === pkg?.code) ?? c?.variants?.[0];
  const row = (r: GoalFindings["weaknesses"][number]) => `${r.channel}, ${r.label.toLowerCase()}: ${r.value ?? r.level}${r.value && r.value !== r.level ? ` (${r.level})` : ""}`;
  const weak = f.weaknesses.slice(0, 6);
  const work = (pkg?.items ?? []).map((i) => {
    const p = prices.get(i.code);
    const qty = i.quantity > 1 ? ` × ${i.quantity}${p?.unit ? ` ${p.unit.toLowerCase()}` : ""}` : "";
    return `${p?.group ? `${p.group}: ` : ""}${p?.name ?? i.code}${qty}${i.note ? ` (${i.note})` : ""}`;
  });
  return {
    situation: para(weak.length + f.strengths.length > 0 && bullets([...f.strengths.slice(0, 3), ...weak].map(row)), !weak.length && !f.strengths.length && c?.situation),
    problem: para(c?.problem, !c?.problem && weak.length > 0 && `Các điểm cần cải thiện trước: ${weak.slice(0, 3).map((w) => `${w.label.toLowerCase()} (${w.channel})`).join(", ")}.`),
    cause: para(c?.cause),
    solution: para(variant?.solution, c?.why),
    plan: para(work.length > 0 && work.map((w, i) => `${i + 1}. ${w}`).join("\n"), (variant?.result || c?.result) && `Kết quả kỳ vọng: ${variant?.result || c?.result}`),
  };
}

/** Các đầu vào mà Bước 4 và 5 dựa vào. Khác với lúc sale lưu thì hiện "Cần xem lại". */
export function basisOf(client: Pick<Client, "scan" | "business">, caseCode: string | null): string {
  return [client.business?.goal ?? "", caseCode ?? "", client.scan?.requestId ?? ""].join("|");
}
export const needsReview = (saved: string | undefined | null, current: string) => !!saved && saved !== current;

export interface PackagePick {
  packages: StandardPackage[];
  note: string | null;
  /** Ngân sách không đủ gói nhỏ nhất: gợi ý thu hẹp, không tự giảm giá. */
  belowMin: boolean;
}

/** Hai gói trong case: gói cao nhất không vượt ngân sách cả đợt, và gói liền trên. So phần giá cố định, chưa VAT. */
export function recommendPackages(packages: StandardPackage[], caseCode: string | null, budget?: number | null): PackagePick {
  const list = packages.filter((p) => p.caseCode === caseCode).sort((a, b) => a.fixedTotal - b.fixedTotal);
  if (!list.length) return { packages: [], note: null, belowMin: false };
  if (!budget) return { packages: list.slice(0, 2), note: "Chưa có ngân sách cả đợt nên đang hiện hai gói nhỏ nhất.", belowMin: false };
  const fit = list.filter((p) => p.fixedTotal <= budget);
  if (!fit.length) {
    return {
      packages: list.slice(0, 1),
      note: "Ngân sách thấp hơn gói nhỏ nhất. Nên bớt hạng mục hoặc chia giai đoạn, làm việc quan trọng nhất trước.",
      belowMin: true,
    };
  }
  return { packages: list.slice(fit.length - 1, fit.length + 1), note: null, belowMin: false };
}
