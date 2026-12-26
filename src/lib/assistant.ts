// Trợ lý hỏi đáp cho sale: thuần logic, dùng chung cho server (soạn dữ liệu gửi Gemini) và trình duyệt
// (gắn giá từ bảng giá đã đồng bộ). Quy ước an toàn cho gói Gemini miễn phí:
// - Gemini chỉ thấy tiêu chí, case, gói (mã + hạng mục + số lượng) và danh mục dịch vụ KHÔNG có đơn giá;
// - không gửi thông tin khách hàng;
// - câu trả lời có số tiền bị bỏ (AI không biết giá nên số tiền nào cũng là đoán), giá hiện bên dưới do app tự gắn.
import type { CaseDef, Criterion, PriceItem, ServiceTeam, StandardPackage, StatItem } from "./types";

export type AssistantStep = "brand" | "research" | "goal" | "solution" | "quote" | "general";

export interface AssistantStepInfo {
  /** Số bước trong quy trình 5 bước "Từ link thương hiệu đến chốt sale"; 0 = ngoài quy trình. */
  number: number;
  label: string;
  /** Gợi ý cho AI: sale đang làm gì ở bước này, thường cần biết gì. */
  aiHint: string;
  /** Câu hỏi mẫu hiện sẵn trong khung chat. */
  suggestions: string[];
}

export const ASSISTANT_STEPS: Record<AssistantStep, AssistantStepInfo> = {
  brand: {
    number: 1,
    label: "Link thương hiệu",
    aiHint: "Sale đang tạo hồ sơ khách và dán link website, Google Maps, Fanpage, TikTok, Instagram. Thường cần biết nên thu thập kênh nào và Bộ chuẩn chấm những gì trên từng kênh.",
    suggestions: [
      "Bộ chuẩn chấm những tiêu chí nào trên Google Maps?",
      "Cần dán những link nào để app chấm đủ tiêu chí?",
      "Kênh nào app không tự thu thập, sale phải tự nhập?",
    ],
  },
  research: {
    number: 2,
    label: "Kết quả Research",
    aiHint: "Sale đang xem kết quả quét theo Bộ chuẩn: từng tiêu chí Yếu / Trung bình / Mạnh. Thường cần hiểu ngưỡng, ý nghĩa của tiêu chí và cách giải thích cho khách.",
    suggestions: [
      "Ngưỡng Yếu, Trung bình, Mạnh của số review Google là bao nhiêu?",
      "Tiêu chí nào có trọng số cao nhất?",
      "Giải thích cho khách thế nào khi website chậm trên điện thoại?",
    ],
  },
  goal: {
    number: 3,
    label: "Nhận định và mục tiêu",
    aiHint: "Sale đang chọn mục tiêu cho khách (Team Agency: tăng nhận diện, tăng chuyển đổi hoặc cả hai; Team X: đẩy SEO kỹ thuật, đẩy thương hiệu), xem điểm mạnh, điểm yếu và ghi chú buổi gặp. Thường cần biết điểm yếu nào ảnh hưởng mục tiêu và nên hỏi khách thêm gì.",
    suggestions: [
      "Khách muốn tăng chuyển đổi thì nên ưu tiên cải thiện tiêu chí nào?",
      "Khi gặp khách nên hỏi thêm những thông tin gì?",
      "Case nào hợp với khách có nhiều review nhưng ít ảnh?",
    ],
  },
  solution: {
    number: 4,
    label: "Giải pháp cho sale",
    aiHint: "Sale đang dựng giải pháp: Hiện trạng → Vấn đề → Nguyên nhân → Giải pháp → Hướng triển khai, dựa trên case và gói. Thường cần biết case nào khớp, gói gồm gì và nói với khách thế nào.",
    suggestions: [
      "Case A1 và A2 khác nhau chỗ nào?",
      "Trình bày giải pháp cho khách theo khung Hiện trạng, Vấn đề, Giải pháp thế nào?",
      "Gói nào phù hợp nếu khách chỉ muốn làm Google Maps?",
    ],
  },
  quote: {
    number: 5,
    label: "Báo giá và theo dõi khách",
    aiHint: "Sale đang chọn gói, xuất bảng giá, gửi báo giá và theo dõi khách tới khi chốt (khách chốt, đang cân nhắc về giá, hiệu quả, người quyết định, hoặc từ chối). Thường cần biết gói gồm hạng mục nào và cách xử lý từ chối.",
    suggestions: [
      "Gói mức Tiết kiệm và Premium của cùng case khác nhau những hạng mục nào?",
      "Khách chê đắt thì nên trả lời thế nào?",
      "Hạng mục nào là giá linh hoạt, phải báo giá riêng?",
    ],
  },
  general: {
    number: 0,
    label: "Tra cứu chung",
    aiHint: "Sale đang ở màn hình chung của app.",
    suggestions: [
      "Bộ chuẩn của team mình có những case nào?",
      "Gói của case A1 gồm những hạng mục gì?",
      "Tiêu chí nào thuộc kênh Website?",
    ],
  },
};

/**
 * Bước hiện tại theo màn hình đang mở. Giao diện mới chỉ cần đổi bảng này cho khớp route mới.
 * `/clients` (danh sách, tạo khách) = bước 1; tab trong hồ sơ khách = bước 2–5.
 */
export function stepFromLocation(pathname: string, tab: string | null): AssistantStep {
  if (pathname === "/clients" || pathname === "/clients/") return "brand";
  if (/^\/clients\/[^/]+/.test(pathname)) {
    switch (tab ?? "research") {
      case "research":
        return "research";
      case "assessment":
      case "meeting":
        return "goal";
      case "services":
        return "solution";
      case "quotes":
        return "quote";
    }
  }
  return "general";
}

export interface KnowledgeInput {
  team: ServiceTeam;
  criteria: Criterion[];
  cases: CaseDef[];
  packages: StandardPackage[];
  prices: PriceItem[];
  stats?: StatItem[];
}

const clean = (s: unknown) => String(s ?? "").replace(/\s+/g, " ").trim();
const line = (parts: [string, unknown][]) =>
  parts
    .map(([k, v]) => [k, clean(v)] as const)
    .filter(([, v]) => v)
    .map(([k, v]) => (k ? `${k}: ${v}` : v))
    .join(" | ");

/** Bộ chuẩn dạng chữ để gửi kèm câu hỏi. Không có đơn giá, tổng tiền hay thông tin khách. */
export function buildKnowledge(k: KnowledgeInput): string {
  const names = new Map(k.prices.map((p) => [p.code, p.name]));
  const out: string[] = [`# Bộ chuẩn Agent Sale - ${k.team === "x" ? "Team X" : "Team Agency"}`];

  out.push("\n## Tiêu chí chấm điểm (tab Tiêu chí)");
  for (const c of k.criteria) {
    out.push(
      "- " +
        line([
          ["", c.code],
          ["Kênh", c.channel],
          ["Chỉ số", c.label],
          ["Cách lấy dữ liệu", c.how],
          ["Yếu", c.weak],
          ["Trung bình", c.mid],
          ["Mạnh", c.strong],
          ["Ghi chú", c.note],
          ["Trọng số", c.weight],
          ["Tính điểm", c.scored === false ? "Không" : ""],
        ]),
    );
  }

  out.push("\n## Case khách hàng (tab Case)");
  for (const c of k.cases) {
    out.push(
      "- " +
        line([
          ["", c.code],
          ["Ngành tham chiếu", c.name],
          ["Điều kiện nhận diện", c.signals],
          ["Nhóm dịch vụ", c.group],
          ["Mục tiêu tư vấn", c.goal],
          ["Hiện trạng", c.situation],
          ["Vấn đề", c.problem],
          ["Vì sao chọn giải pháp", c.why],
          ["Kết quả", c.result],
          ["Hiệu quả dài hạn", c.longTerm],
        ]),
    );
    for (const v of c.variants ?? []) {
      out.push(
        "  - " +
          line([
            ["Trường hợp", v.code],
            ["Mức", v.tier],
            ["Phù hợp khi", v.fit],
            ["Giải pháp", v.solution],
            ["Kết quả", v.result],
            ["Hiệu quả dài hạn", v.longTerm],
          ]),
      );
    }
  }

  out.push("\n## Gói chuẩn (tab Gói) — mã gói, case, mức và các hạng mục (mã dịch vụ × số lượng)");
  for (const p of k.packages) {
    const items = p.items
      .map((i) => `${i.code}${names.has(i.code) ? ` (${clean(names.get(i.code))})` : ""} × ${i.quantity}${i.note ? ` [${clean(i.note)}]` : ""}`)
      .join("; ");
    out.push("- " + line([["", p.code], ["Case", p.caseCode], ["Mức", p.tier], ["Hạng mục", items]]));
  }

  out.push("\n## Danh mục dịch vụ (không có giá)");
  for (const p of k.prices) {
    out.push("- " + line([["", p.code], ["Tên", p.name], ["Nhóm", p.group], ["Mô tả", p.description], ["Đơn vị", p.unit]]));
  }

  if (k.stats?.length) {
    out.push("\n## Thư viện số liệu thị trường (kèm nguồn)");
    for (const s of k.stats) {
      out.push("- " + line([["Ngành", s.industry], ["", s.stat_text], ["Giá trị", s.value], ["Nguồn", s.source_name], ["Năm", s.year]]));
    }
  }
  return out.join("\n");
}

export function systemPrompt(step: AssistantStep, knowledge: string): string {
  const s = ASSISTANT_STEPS[step];
  return [
    "Bạn là trợ lý tra cứu nội bộ cho đội sale BRANDO. Trả lời bằng tiếng Việt có dấu, ngắn gọn, dễ đọc, ưu tiên gạch đầu dòng.",
    "Chỉ dùng thông tin trong BỘ CHUẨN bên dưới. Không có trong Bộ chuẩn thì nói rõ: \"Bộ chuẩn chưa có thông tin này, hỏi trưởng nhóm.\" Không đoán, không bịa số liệu.",
    "Bạn KHÔNG biết đơn giá. Không bao giờ viết số tiền, giá, tổng tiền hay chiết khấu. Khi nói về gói hoặc dịch vụ, ghi đúng mã (vd. A1-T, mã dịch vụ) để app tự hiện giá từ bảng giá bên dưới câu trả lời.",
    "Khi trích tiêu chí, case hoặc gói, ghi mã và tên tab nguồn (Tiêu chí, Case, Gói).",
    "Không hỏi và không yêu cầu tên, số điện thoại hay thông tin cá nhân của khách hàng.",
    s.number ? `Sale đang ở bước ${s.number}/5 "${s.label}". ${s.aiHint}` : s.aiHint,
    "\n=== BỘ CHUẨN ===\n" + knowledge,
  ].join("\n");
}

/** Số tiền: "1.500.000đ", "2 triệu", "500k", "3tr", "1,2 tỷ", "VND 200.000"… */
const MONEY_RE =
  /(\d[\d.,]*\s*(?:đồng|đ|₫|vnđ|vnd|triệu|tr\b|tỷ|k\b|nghìn|ngàn))|((?:vnđ|vnd|₫)\s*\d)/i;

function splitSentences(text: string): string[] {
  return text.split(/(?<=[.!?…])\s+|\n/);
}

/** Bỏ câu/dòng có số tiền (AI không được biết giá). Trả về chữ đã lọc và số câu bị bỏ. */
export function stripMoney(text: string): { text: string; removed: number } {
  let removed = 0;
  const lines = text.split("\n").map((ln) => {
    const parts = splitSentences(ln);
    const kept = parts.filter((p) => {
      const bad = MONEY_RE.test(p);
      if (bad) removed++;
      return !bad;
    });
    return kept.length ? kept.join(" ") : parts.length && !parts.every((p) => !p.trim()) ? null : "";
  });
  const out = lines
    .filter((l): l is string => l !== null)
    .join("\n")
    .replace(/\n{3,}/g, "\n\n")
    .trim();
  return { text: out, removed };
}

const escapeRe = (s: string) => s.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");

function mentioned(text: string, code: string): boolean {
  if (!code) return false;
  return new RegExp(`(?<![\\p{L}\\p{N}_-])${escapeRe(code)}(?![\\p{L}\\p{N}_-])`, "u").test(text);
}

export interface PriceRefs {
  packages: StandardPackage[];
  services: PriceItem[];
}

/** Mã gói và mã dịch vụ được nhắc trong câu trả lời → để app tự gắn giá từ bảng giá đã đồng bộ. */
export function findPriceRefs(text: string, prices: PriceItem[], packages: StandardPackage[], max = 8): PriceRefs {
  const pk = packages.filter((p) => mentioned(text, p.code)).slice(0, max);
  const inPkg = new Set(pk.flatMap((p) => p.items.map((i) => i.code)));
  const sv = prices.filter((p) => !inPkg.has(p.code) && mentioned(text, p.code)).slice(0, max);
  return { packages: pk, services: sv };
}

const fold = (s: string) =>
  s
    .toLowerCase()
    .normalize("NFD")
    .replace(/[\u0300-\u036f]/g, "")
    .replace(/đ/g, "d");

/**
 * Câu trả lời giả lập (GOOGLE_MODE=mock, chạy test offline): liệt kê mục trong Bộ chuẩn có mã hoặc từ khoá trùng câu hỏi.
 */
export function mockAnswer(question: string, k: KnowledgeInput, step: AssistantStep): string {
  const q = fold(question);
  const words = q.split(/[^\p{L}\p{N}-]+/u).filter((w) => w.length >= 3);
  const hit = (...fields: unknown[]) => {
    const f = fold(fields.map((x) => String(x ?? "")).join(" "));
    return words.some((w) => f.includes(w));
  };
  const codeHit = (code: string) => mentioned(question.toUpperCase(), code.toUpperCase());
  const lines: string[] = [`(Trả lời mẫu, chế độ thử) Bước: ${ASSISTANT_STEPS[step].label}.`];
  const pk = k.packages.filter((p) => codeHit(p.code) || codeHit(p.caseCode)).slice(0, 3);
  for (const p of pk) lines.push(`- Gói ${p.code} (case ${p.caseCode}, mức ${p.tier}): ${p.items.map((i) => `${i.code} × ${i.quantity}`).join(", ")}. Nguồn: tab Gói.`);
  const cs = k.cases.filter((c) => codeHit(c.code)).slice(0, 3);
  for (const c of cs) lines.push(`- Case ${c.code}: ${clean(c.name)}. Điều kiện: ${clean(c.signals)}. Nguồn: tab Case.`);
  const cr = k.criteria.filter((c) => codeHit(c.code) || hit(c.label, c.channel)).slice(0, 3);
  for (const c of cr) lines.push(`- Tiêu chí ${c.code} (${clean(c.channel)}): ${clean(c.label)}. Yếu ${clean(c.weak)}; Trung bình ${clean(c.mid)}; Mạnh ${clean(c.strong)}. Nguồn: tab Tiêu chí.`);
  if (lines.length === 1) lines.push("Bộ chuẩn chưa có thông tin này, hỏi trưởng nhóm.");
  return lines.join("\n");
}
