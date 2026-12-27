// Cẩm nang bán hàng (SOP) cho trợ lý: thuần logic, không gọi mạng.
// Admin dán link Google Docs ở trang Quản trị → server xuất Markdown → cleanHandbook() → splitSections() → lưu Firestore.
// Mỗi câu hỏi: searchHandbook() chọn vài đoạn liên quan nhất (không gửi cả cẩm nang) để vừa hạn mức Gemini miễn phí.

export interface HandbookSection {
  /** Đường dẫn mục, vd. "4. Thuyết phục và xử lý từ chối › b. Về giá". */
  path: string;
  text: string;
}

export interface HandbookDoc {
  id: string; // id Google Docs
  title: string;
  /** "all" = cả hai team. */
  team: "all" | "agency" | "x";
  sections: HandbookSection[];
  /** Số mục bị bỏ vì có thông tin nội bộ nhạy cảm (chiết khấu đối tác, giá vốn…). */
  skipped: string[];
  syncedAt: number;
}

export interface HandbookHit extends HandbookSection {
  title: string;
  score: number;
}

/** Lấy id Google Docs từ link (hoặc chính id). */
export function docIdFromUrl(input: string): string | null {
  const s = input.trim();
  const m = s.match(/\/document\/(?:u\/\d+\/)?d\/([a-zA-Z0-9_-]{20,})/) ?? s.match(/^([a-zA-Z0-9_-]{25,})$/);
  return m ? m[1] : null;
}

/**
 * Markdown xuất từ Google Docs → chữ gọn: bỏ ảnh (base64), bỏ link (giữ chữ hiển thị, để không gửi link file nội bộ,
 * nhóm Zalo ra ngoài), bỏ ký tự thoát, in đậm, neo tiêu đề.
 */
export function cleanHandbook(md: string): string {
  return md
    .replace(/\r/g, "")
    .replace(/!\[[^\]]*\]\([^)]*\)/g, "")
    .replace(/^\[[^\]]+\]:\s*<?data:[^\n]*$/gm, "")
    .replace(/!\[[^\]]*\]\[[^\]]*\]/g, "")
    .replace(/\[([^\]]*)\]\((?:[^()]|\([^)]*\))*\)/g, "$1")
    .replace(/https?:\/\/\S+/g, "")
    .replace(/\s*\{#[^}]*\}/g, "")
    .replace(/\*\*|__/g, "")
    .replace(/\\([\\`*_{}[\]()#+\-.!&|>~])/g, "$1")
    .replace(/[ \t]+$/gm, "")
    .replace(/\n{3,}/g, "\n\n")
    .trim();
}

/** Tiêu đề mục chứa thông tin nội bộ không gửi cho AI. */
export const SENSITIVE_HEADING = /chiết khấu|giá vốn|giá nhập|hoa hồng|lương|công nợ nội bộ/i;

const MAX_CHUNK = 2800;

function chunk(text: string): string[] {
  if (text.length <= MAX_CHUNK) return [text];
  const out: string[] = [];
  let cur = "";
  for (const para of text.split(/\n(?=\S)/)) {
    if (cur && cur.length + para.length + 1 > MAX_CHUNK) {
      out.push(cur);
      cur = "";
    }
    // Một đoạn (vd. hàng bảng) quá dài thì cắt cứng.
    for (let i = 0; i < para.length; i += MAX_CHUNK) {
      const piece = para.slice(i, i + MAX_CHUNK);
      if (cur && cur.length + piece.length + 1 > MAX_CHUNK) {
        out.push(cur);
        cur = "";
      }
      cur = cur ? `${cur}\n${piece}` : piece;
    }
  }
  if (cur) out.push(cur);
  return out;
}

/** Chia cẩm nang theo tiêu đề (#…######); mục dài cắt thành nhiều đoạn cùng đường dẫn. Bỏ mục nhạy cảm. */
export function splitSections(md: string): { sections: HandbookSection[]; skipped: string[] } {
  const stack: { level: number; title: string }[] = [];
  const sections: HandbookSection[] = [];
  const skipped = new Set<string>();
  let body: string[] = [];
  let sensitive = false;

  const flush = () => {
    const text = body.join("\n").trim();
    body = [];
    if (!text) return;
    const path = stack.map((s) => s.title).join(" › ");
    if (sensitive) {
      skipped.add(path);
      return;
    }
    for (const part of chunk(text)) sections.push({ path, text: part });
  };

  for (const ln of md.split("\n")) {
    const h = ln.match(/^(#{1,6})\s+(.*)$/);
    if (!h) {
      body.push(ln);
      continue;
    }
    const title = h[2].replace(/[*_]/g, "").trim();
    if (!title) continue;
    flush();
    const level = h[1].length;
    while (stack.length && stack[stack.length - 1].level >= level) stack.pop();
    stack.push({ level, title });
    sensitive = stack.some((s) => SENSITIVE_HEADING.test(s.title));
  }
  flush();
  return { sections, skipped: [...skipped] };
}

export const fold = (s: string) =>
  s
    .toLowerCase()
    .normalize("NFD")
    .replace(/[\u0300-\u036f]/g, "")
    .replace(/đ/g, "d");

const STOP = new Set(
  "la va cua cho khi thi co khong nhung cac mot de voi nay do duoc trong se da cung nhu ve nao gi sao the lam ra tai theo hay hoac neu nen can phai toi ban em anh chi minh ho thu nhe a o rang vay ma".split(" "),
);

function terms(text: string): string[] {
  const words = fold(text)
    .split(/[^a-z0-9]+/)
    .filter((w) => w && !STOP.has(w));
  const out = [...words];
  for (let i = 0; i + 1 < words.length; i++) out.push(`${words[i]}_${words[i + 1]}`);
  return out;
}

/** Từ sale hay dùng → từ cẩm nang hay viết, để tìm trúng mục. */
const SYNONYMS: [RegExp, string][] = [
  [/đắt|mắc|giá cao|chê giá/i, "giá về giá đắt chi phí ngân sách"],
  [/không biết.*(cần|muốn)|chưa rõ nhu cầu|chưa biết làm gì/i, "nhu cầu khai thác câu hỏi gợi mở tư vấn insight phân loại khách hàng"],
  [/từ chối|không muốn|để suy nghĩ|để xem|cân nhắc/i, "xử lý từ chối thuyết phục"],
  [/chốt|ký hợp đồng/i, "chốt sales kỹ thuật chốt hợp đồng"],
  [/hiệu quả|cam kết|bảo hành/i, "hiệu quả cam kết bảo hành"],
  [/bao lâu|mấy ngày|mất bao|thời gian/i, "thời gian quy trình triển khai tổng quan"],
  [/mở đầu|chào hàng|gọi điện|first call|tiếp cận/i, "chào hàng kịch bản tiếp cận first call"],
];

/** Chọn các đoạn cẩm nang liên quan nhất tới câu hỏi (BM25 trên âm tiết bỏ dấu + cặp âm tiết). */
export function searchHandbook(docs: Pick<HandbookDoc, "title" | "sections">[], query: string, opts: { limit?: number; maxChars?: number } = {}): HandbookHit[] {
  const limit = opts.limit ?? 5;
  const maxChars = opts.maxChars ?? 9000;
  const extra = SYNONYMS.filter(([re]) => re.test(query)).map(([, s]) => s).join(" ");
  const q = [...new Set(terms(`${query} ${extra}`))];
  if (!q.length) return [];

  const all = docs.flatMap((d) => d.sections.map((s) => ({ ...s, title: d.title })));
  const tf = all.map((s) => {
    const m = new Map<string, number>();
    // Tiêu đề mục tính hai lần: trúng tiêu đề quan trọng hơn trúng thân bài.
    for (const t of [...terms(s.path), ...terms(s.path), ...terms(s.text)]) m.set(t, (m.get(t) ?? 0) + 1);
    let len = 0;
    for (const v of m.values()) len += v;
    return { m, len };
  });
  const N = all.length;
  const avg = tf.reduce((a, x) => a + x.len, 0) / Math.max(1, N);
  const df = new Map<string, number>();
  for (const t of q) df.set(t, tf.filter((x) => x.m.has(t)).length);

  const k1 = 1.2;
  const b = 0.75;
  const scored = all.map((s, i) => {
    let score = 0;
    for (const t of q) {
      const f = tf[i].m.get(t) ?? 0;
      if (!f) continue;
      const n = df.get(t) ?? 0;
      const idf = Math.log(1 + (N - n + 0.5) / (n + 0.5));
      const w = t.includes("_") ? 1.5 : 1;
      score += w * idf * ((f * (k1 + 1)) / (f + k1 * (1 - b + (b * tf[i].len) / avg)));
    }
    return { ...s, score };
  });

  const out: HandbookHit[] = [];
  let used = 0;
  for (const h of scored.filter((s) => s.score > 0).sort((a, b) => b.score - a.score)) {
    if (out.length >= limit) break;
    if (used + h.text.length > maxChars && out.length) continue;
    out.push(h);
    used += h.text.length;
  }
  return out;
}

/** Đoạn cẩm nang gửi kèm câu hỏi, mỗi đoạn ghi rõ nguồn để trợ lý trích. */
export function formatHits(hits: HandbookHit[]): string {
  return hits.map((h) => `[Nguồn: ${h.title} › ${h.path || "Mở đầu"}]\n${h.text}`).join("\n\n---\n\n");
}
