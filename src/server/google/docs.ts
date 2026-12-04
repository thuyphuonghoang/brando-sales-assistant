import "server-only";
// Lưu báo giá lên Drive: dựng PDF theo nhận diện BRANDO (src/server/quote-pdf.tsx) → tải lên
// Drive: ROOT_FOLDER_ID/<tên khách>/. Không còn dùng mẫu Google Docs (TEMPLATE_DOC_ID).
// scalarValues/lineValues vẫn được ghi vào bản mock để e2e kiểm tra dữ liệu báo giá.
import { Readable } from "node:stream";
import { drive as driveApi } from "@googleapis/drive";
import { formatVnd } from "@/lib/pricing";
import type { Quote } from "@/lib/types";
import { adminDb } from "../firebase-admin";
import { renderQuotePdf } from "../quote-pdf";
import { googleAuth, googleMode, requireEnv } from "./index";

export interface QuoteFiles {
  pdfUrl: string;
  docUrl: string | null;
  folderUrl: string;
  folderId: string;
  path: string;
}

export function lineValues(q: Quote) {
  return q.lines.map((l) => ({
    item_name: l.name,
    item_desc: l.description,
    item_qty: `${l.quantity} ${l.unit}`,
    item_unit_price: l.unitPrice === 0 ? "Báo giá riêng" : formatVnd(l.unitPrice),
    item_amount: l.unitPrice === 0 ? "Báo giá riêng" : formatVnd(l.amount),
  }));
}

export function scalarValues(q: Quote): Record<string, string> {
  const t = q.totals;
  return {
    client_name: q.clientSnapshot.name,
    client_industry: q.clientSnapshot.industry,
    client_address: q.clientSnapshot.address || "",
    client_phone: q.clientSnapshot.phone || "",
    quote_number: `v${q.version}`,
    issue_date: q.issueDate,
    valid_until: q.validUntil,
    validity_days: String(q.validityDays),
    owner_name: q.ownerName,
    owner_email: q.ownerEmail,
    subtotal: formatVnd(t.subtotal),
    discount_percent: `${t.discountPercent}%`,
    discount_amount: formatVnd(t.discountAmount),
    vat_percent: `${t.vatPercent}%`,
    vat_amount: formatVnd(t.vatAmount),
    total: formatVnd(t.total),
    benefits: q.showBenefits
      ? q.benefits
          .map((b) => `• ${b.text}${b.stat ? ` (Nguồn: ${b.stat.source_name}, ${b.stat.year})` : ""}`)
          .join("\n")
      : "",
    payment_terms: q.paymentTerms,
    timeline: q.timeline,
  };
}

/** Tên thư mục an toàn cho Drive. */
export function folderName(clientName: string): string {
  return clientName.replace(/[\\/:*?"<>|]/g, " ").replace(/\s+/g, " ").trim() || "Khách hàng";
}

export async function generateQuoteFiles(q: Quote, existingFolderId?: string | null): Promise<QuoteFiles> {
  const name = folderName(q.clientSnapshot.name);
  const fileName = `Bao gia ${name} v${q.version}`;
  if (googleMode() === "mock") {
    const root = process.env.ROOT_FOLDER_ID || "MOCK_ROOT";
    const path = `${root}/${name}/${fileName}.pdf`;
    const pdf = await renderQuotePdf(q); // dựng thật để e2e bắt lỗi font/bố cục
    await adminDb().collection("_mock").doc("drive").collection("files").add({
      path,
      folder: `${root}/${name}`,
      quoteId: q.id,
      clientId: q.clientId,
      placeholders: scalarValues(q),
      lines: lineValues(q),
      pdfBytes: pdf.length,
      createdAt: Date.now(),
    });
    const url = (p: string) => "/mock-drive/" + p.split("/").map(encodeURIComponent).join("/");
    return {
      pdfUrl: url(path),
      docUrl: null,
      folderUrl: url(`${root}/${name}`),
      folderId: `mock-folder-${name}`,
      path,
    };
  }

  const auth = googleAuth();
  const drive = driveApi({ version: "v3", auth });
  const root = requireEnv("ROOT_FOLDER_ID");
  const common = { supportsAllDrives: true } as const;

  // 1. Thư mục khách hàng (tìm hoặc tạo).
  let folderId = existingFolderId ?? null;
  if (!folderId) {
    const esc = name.replace(/\\/g, "\\\\").replace(/'/g, "\\'");
    const found = await drive.files.list({
      q: `'${root}' in parents and name = '${esc}' and mimeType = 'application/vnd.google-apps.folder' and trashed = false`,
      fields: "files(id)",
      includeItemsFromAllDrives: true,
      ...common,
    });
    folderId = found.data.files?.[0]?.id ?? null;
    if (!folderId) {
      const created = await drive.files.create({
        requestBody: { name, mimeType: "application/vnd.google-apps.folder", parents: [root] },
        fields: "id",
        ...common,
      });
      folderId = created.data.id!;
    }
  }

  // 2. Dựng PDF theo nhận diện BRANDO và lưu vào thư mục khách.
  const pdf = await renderQuotePdf(q);
  const uploaded = await drive.files.create({
    requestBody: { name: `${fileName}.pdf`, parents: [folderId], mimeType: "application/pdf" },
    media: { mimeType: "application/pdf", body: Readable.from(pdf) },
    fields: "id, webViewLink",
    ...common,
  });

  return {
    pdfUrl: uploaded.data.webViewLink!,
    docUrl: null,
    folderUrl: `https://drive.google.com/drive/folders/${folderId}`,
    folderId,
    path: `${root}/${name}/${fileName}.pdf`,
  };
}
