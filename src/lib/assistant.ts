// Trợ lý hỏi đáp ở từng bước: thuần logic, dùng chung server và trình duyệt.
// Gói Gemini miễn phí cho Google dùng dữ liệu gửi lên, nên chỉ gửi: bước đang mở, team, mục tiêu, mã case, mức
// Yếu/Trung bình/Mạnh, mã gói app đang gợi ý và Bộ chuẩn (kèm bảng giá, anh Hoàng đã chốt). Không gửi tên, số điện thoại, link, ghi chú của khách.
import { goalLabel } from "./goals";
import { SERVICE_TEAM_LABELS, type CaseDef, type Client, type Criterion, type CriterionResult, type GoalKey, type PriceItem, type ServiceTeam, type StandardPackage } from "./types";

export const STEPS = [
  { n: 1, label: "Link thương hiệu", short: "Link" },
  { n: 2, label: "Kết quả Research", short: "Research" },
  { n: 3, label: "Nhận định và mục tiêu", short: "Nhận định" },
  { n: 4, label: "Giải pháp cho sale", short: "Giải pháp" },
  { n: 5, label: "Báo giá và theo dõi khách", short: "Báo giá" },
] as const;
export type StepNo = (typeof STEPS)[number]["n"];

export const SUGGESTED: Record<StepNo, string[]> = {
  1: ["Cần dán những link nào để chấm đủ tiêu chí?", "Bộ chuẩn chấm gì trên Google Maps?"],
  2: ["Mục Yếu nào nên nói với khách trước?", "Giải thích điểm tốc độ website cho khách thế nào?"],
  3: ["Mục tiêu này nên ưu tiên tiêu chí nào?", "Nên hỏi khách thêm gì trước khi tư vấn?"],
  4: ["Trình bày giải pháp này cho khách thế nào?", "Khách hỏi vì sao làm kênh này trước thì trả lời sao?"],
  5: ["Khách chê đắt thì nên nói gì?", "Gói đang gợi ý khác gói khác cùng case chỗ nào?"],
};

export interface AssistantContext {
  step: StepNo;
  team: ServiceTeam;
  goal: GoalKey | null;
  caseCode: string | null;
  /** Mã các gói Bước 4 và 5 đang gợi ý. */
  packageCodes: string[];
  results: Pick<CriterionResult, "code" | "level">[];
}
export interface Knowledge {
  criteria: Criterion[];
  cases: CaseDef[];
  packages: StandardPackage[];
  prices: PriceItem[];
}

const clean = (s: unknown) => String(s ?? "").replace(/\s+/g, " ").trim();
const line = (parts: [string, unknown][]) => parts.map(([k, v]) => [k, clean(v)]).filter(([, v]) => v).map(([k, v]) => (k ? `${k}: ${v}` : v)).join(" | ");

export function buildKnowledge(k: Knowledge): string {
  const names = new Map(k.prices.map((p) => [p.code, p.name]));
  return [
    "## Tiêu chí (tab Tiêu chí)",
    ...k.criteria.map((c) => `- ${line([["", c.code], ["Kênh", c.channel], ["Chỉ số", c.label], ["Yếu", c.weak], ["Trung bình", c.mid], ["Mạnh", c.strong], ["Ghi chú", c.note]])}`),
    "## Case (tab Case)",
    ...k.cases.flatMap((c) => [
      `- ${line([["", c.code], ["Ngành tham chiếu", c.name], ["Điều kiện", c.signals], ["Hiện trạng", c.situation], ["Vấn đề", c.problem], ["Nguyên nhân", c.cause], ["Vì sao chọn giải pháp", c.why], ["Kết quả", c.result], ["Dài hạn", c.longTerm]])}`,
      ...(c.variants ?? []).map((v) => `  - ${line([["", v.code], ["Mức", v.tier], ["Phù hợp khi", v.fit], ["Giải pháp", v.solution], ["Kết quả", v.result]])}`),
    ]),
    "## Gói (tab Gói)",
    ...k.packages.map((p) => `- ${line([["", p.code], ["Case", p.caseCode], ["Mức", p.tier], ["Tổng phần giá cố định, chưa VAT", p.fixedTotal], ["Hạng mục", p.items.map((i) => `${names.get(i.code) ?? i.code} × ${i.quantity}`).join("; ")]])}`),
    "## Bảng giá (VNĐ, chưa VAT; 0 = giá linh hoạt)",
    ...k.prices.map((p) => `- ${line([["", p.code], ["Tên", p.name], ["Mô tả", p.description], ["Đơn vị", p.unit]])} | Giá: ${p.price}`),
  ].join("\n");
}

/**
 * `handbook`: các đoạn cẩm nang bán hàng (SOP) liên quan tới câu hỏi, đã ghi nguồn (formatHits). Bộ chuẩn luôn thắng
 * cẩm nang về giá, hạng mục, ngưỡng và case; cẩm nang dùng cho cách tư vấn, kịch bản, xử lý từ chối, quy trình.
 */
export function systemPrompt(ctx: AssistantContext, knowledge: string, handbook = ""): string {
  const codes = (l: CriterionResult["level"]) => ctx.results.filter((r) => r.level === l).map((r) => r.code).join(", ") || "không có";
  return [
    "Bạn là trợ lý nội bộ cho sale của BRANDO. Trả lời bằng tiếng Việt có dấu, ngắn gọn, tối đa khoảng 150 chữ.",
    "Số liệu, ngưỡng, giá, hạng mục, case và kết quả chỉ được lấy từ BỘ CHUẨN bên dưới. Không đoán, không bịa số liệu, không hứa kết quả.",
    handbook
      ? "CẨM NANG BÁN HÀNG bên dưới là SOP nội bộ: dùng cho cách tư vấn, kịch bản nói, câu hỏi khai thác nhu cầu, xử lý từ chối, quy trình triển khai, cam kết và bảo hành. Khi dùng ý từ cẩm nang, cuối câu trả lời ghi một dòng \"Nguồn: <tên tài liệu> › <mục>\" lấy đúng từ dòng [Nguồn: …]. Giá, hạng mục gói, ngưỡng tiêu chí và case luôn theo BỘ CHUẨN; nếu cẩm nang ghi khác Bộ chuẩn thì theo Bộ chuẩn và nói rõ chỗ lệch để sale báo trưởng nhóm."
      : "",
    "Câu hỏi về cách nói với khách, cách trình bày, nên hỏi thêm gì, nên ưu tiên gì hoặc so sánh gói: luôn trả lời. Tự soạn gợi ý từ mức chấm, case và gói của khách này, kèm một câu mẫu sale nói được ngay.",
    "Khách chê đắt: nhắc lại vấn đề từ các mục Yếu, nói hạng mục nào xử lý mục đó, rồi gợi ý gói nhỏ hơn cùng case hoặc chia giai đoạn. Không giảm giá.",
    "So sánh gói: so hạng mục và mức của các gói cùng case trong tab Gói. App có thể chỉ gợi ý một gói; khi đó nói rõ như vậy rồi so gói đó với gói còn lại cùng case, không trả lời là thiếu thông tin.",
    "Câu mẫu nói với khách: không ghi mã, không nêu số tiền (tổng của gói chưa gồm VAT và các mục giá linh hoạt nên thấp hơn báo giá thật), không hứa \"triệt để\" hay \"chắc chắn\". Chỉ nói vấn đề mà gói có hạng mục xử lý.",
    "Chỉ khi sale hỏi một dữ kiện mà cả Bộ chuẩn và cẩm nang đều không có thì nói: \"Bộ chuẩn và cẩm nang chưa có thông tin này, hỏi trưởng nhóm.\"",
    "Khi nhắc tiêu chí, case hoặc gói thì ghi mã. Giá gửi khách phải lấy từ báo giá trong app: nếu nêu giá, nhắc sale tạo báo giá ở Bước 5. Không tự đề xuất giảm giá.",
    "Không hỏi tên, số điện thoại hay thông tin cá nhân của khách. Bạn không sửa được hồ sơ và không gửi được báo giá.",
    `Sale đang ở Bước ${ctx.step}: ${STEPS[ctx.step - 1].label}. ${SERVICE_TEAM_LABELS[ctx.team]}. Mục tiêu: ${goalLabel(ctx.goal)}. Case: ${ctx.caseCode ?? "chưa rõ"}. Gói app đang gợi ý: ${ctx.packageCodes.join(", ") || "chưa có"}.`,
    ctx.goal ? "" : "Khách chưa chọn mục tiêu nên chưa có case và gói gợi ý. Nếu câu hỏi cần case hoặc gói, nhắc sale chọn mục tiêu ở Bước 3.",
    `Mức chấm của khách. Yếu: ${codes("Yếu")}. Trung bình: ${codes("Trung bình")}. Mạnh: ${codes("Mạnh")}.`,
    "=== BỘ CHUẨN ===",
    knowledge,
    handbook ? "=== CẨM NANG BÁN HÀNG (các đoạn liên quan tới câu hỏi) ===" : "",
    handbook,
  ].filter(Boolean).join("\n");
}

const escapeRe = (s: string) => s.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");

/** Che thông tin nhận dạng khách trong câu sale gõ, trước khi gửi ra ngoài. */
export function redact(text: string, client?: Pick<Client, "name" | "place" | "business"> | null): string {
  let out = text
    .replace(/\S+@\S+\.\S+/g, "[email]")
    .replace(/(?:https?:\/\/|www\.)\S+|\b[a-z0-9-]+\.(?:com|vn|net|org|info|shop|store|site)(?:\.vn)?(?:\/\S*)?/gi, "[link]")
    .replace(/(?:\+?84|0)(?:[\s.-]?\d){8,10}(?!\d)/g, "[số điện thoại]");
  const names = [client?.name, client?.place?.name, client?.business?.decisionMaker].map((n) => n?.trim() ?? "").filter((n) => n.length >= 3);
  for (const n of names.sort((a, b) => b.length - a.length)) out = out.replace(new RegExp(escapeRe(n), "giu"), "[khách]");
  return out;
}

/** Khung chat hiện chữ thường, nên bỏ dấu ** và # của Markdown, đổi gạch đầu dòng * thành -. */
export function plainText(text: string): string {
  return text.replace(/\*\*/g, "").replace(/^#+\s+/gm, "").replace(/^(\s*)\*\s+/gm, "$1- ").trim();
}

/** Câu trả lời mẫu khi chạy thử (GOOGLE_MODE=mock), không gọi mạng. */
export function mockAnswer(question: string, ctx: AssistantContext, sources: string[] = []): string {
  const weak = ctx.results.filter((r) => r.level === "Yếu").map((r) => r.code);
  return `(Trả lời mẫu, chế độ thử) Bước ${ctx.step}, mục tiêu ${goalLabel(ctx.goal)}, case ${ctx.caseCode ?? "chưa rõ"}. Mục Yếu: ${weak.join(", ") || "không có"}. Câu hỏi đã nhận: ${question}${sources.length ? `\nNguồn: ${sources.join("; ")}` : ""}`;
}
