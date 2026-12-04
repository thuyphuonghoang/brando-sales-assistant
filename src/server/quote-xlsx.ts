import "server-only";
// Báo giá Excel (.xlsx) theo nhận diện BRANDO để sales gửi khách. Số tiền ghi dạng số (định dạng #,##0 ₫)
// để khách tính toán lại được; dòng giá linh hoạt ghi "Báo giá riêng".
import ExcelJS from "exceljs";
import type { Quote } from "@/lib/types";

const NAVY = "FF1F3153";
const ORANGE = "FFFD5115";
const AMBER = "FFFE9C39";
const ORANGE_SOFT = "FFFFF1EA";
const MUTED = "FF6B7280";
const LINE = "FFE5E7EB";
const WHITE = "FFFFFFFF";
const FONT = "Be Vietnam Pro";
const VND = '#,##0" ₫"';

const fill = (argb: string): ExcelJS.Fill => ({ type: "pattern", pattern: "solid", fgColor: { argb } });
const thin = { style: "thin" as const, color: { argb: LINE } };
const box = { top: thin, left: thin, bottom: thin, right: thin };

export async function renderQuoteXlsx(q: Quote): Promise<Buffer> {
  const wb = new ExcelJS.Workbook();
  wb.creator = "BRANDO Sales Assistant";
  wb.created = new Date(q.createdAt);
  const ws = wb.addWorksheet(`Báo giá v${q.version}`, {
    pageSetup: { paperSize: 9, orientation: "portrait", fitToPage: true, fitToWidth: 1, fitToHeight: 0, margins: { left: 0.4, right: 0.4, top: 0.5, bottom: 0.5, header: 0.2, footer: 0.2 } },
    views: [{ showGridLines: false }],
  });
  ws.columns = [{ width: 5 }, { width: 34 }, { width: 46 }, { width: 14 }, { width: 18 }, { width: 20 }];
  ws.properties.defaultRowHeight = 18;
  const LAST = 6;

  const band = (row: number, argb: string, from = 1, to = LAST) => {
    for (let c = from; c <= to; c++) ws.getCell(row, c).fill = fill(argb);
  };
  const font = (o: Partial<ExcelJS.Font> = {}): Partial<ExcelJS.Font> => ({ name: FONT, size: 10, color: { argb: "FF1F2937" }, ...o });

  // --- Header navy ---
  let r = 1;
  ws.getRow(r).height = 34;
  band(r, NAVY);
  ws.getCell(r, 1).value = "brando";
  ws.getCell(r, 1).font = font({ size: 22, bold: true, color: { argb: ORANGE } });
  ws.mergeCells(r, 1, r, 2);
  ws.getCell(r, 1).alignment = { vertical: "middle", indent: 1 };
  ws.getCell(r, 3).value = "BÁO GIÁ DỊCH VỤ MARKETING";
  ws.mergeCells(r, 3, r, LAST);
  ws.getCell(r, 3).font = font({ size: 14, bold: true, color: { argb: WHITE } });
  ws.getCell(r, 3).alignment = { vertical: "middle", horizontal: "right" };
  r++;
  band(r, NAVY);
  ws.getCell(r, 3).value = `Số báo giá: v${q.version} · ${q.packageName}`;
  ws.mergeCells(r, 3, r, LAST);
  ws.getCell(r, 3).font = font({ bold: true, color: { argb: AMBER } });
  ws.getCell(r, 3).alignment = { horizontal: "right" };
  ws.getCell(r, 1).value = "brando.vn";
  ws.mergeCells(r, 1, r, 2);
  ws.getCell(r, 1).font = font({ size: 9, color: { argb: "FFC7CEDD" } });
  ws.getCell(r, 1).alignment = { indent: 1 };
  r++;
  band(r, NAVY);
  ws.getCell(r, 3).value = `Ngày ${q.issueDate} · Hiệu lực ${q.validityDays} ngày (đến ${q.validUntil})`;
  ws.mergeCells(r, 3, r, LAST);
  ws.getCell(r, 3).font = font({ size: 9, color: { argb: "FFC7CEDD" } });
  ws.getCell(r, 3).alignment = { horizontal: "right" };
  r++;
  ws.getRow(r).height = 5;
  band(r, ORANGE, 1, 4);
  band(r, AMBER, 5, LAST);
  r += 2;

  // --- Khách hàng / phụ trách ---
  const c = q.clientSnapshot;
  const label = (row: number, col: number, text: string) => {
    ws.getCell(row, col).value = text;
    ws.getCell(row, col).font = font({ size: 8, bold: true, color: { argb: ORANGE } });
  };
  label(r, 2, "KÍNH GỬI");
  label(r, 4, "NGƯỜI PHỤ TRÁCH");
  r++;
  ws.getCell(r, 2).value = c.name;
  ws.getCell(r, 2).font = font({ size: 12, bold: true, color: { argb: NAVY } });
  ws.mergeCells(r, 2, r, 3);
  ws.getCell(r, 4).value = q.ownerName;
  ws.getCell(r, 4).font = font({ size: 12, bold: true, color: { argb: NAVY } });
  ws.mergeCells(r, 4, r, LAST);
  r++;
  const left = [c.industry && `Ngành: ${c.industry}`, c.address && `Địa chỉ: ${c.address}`, c.phone && `Điện thoại: ${c.phone}`].filter(Boolean) as string[];
  const right = [q.ownerEmail, "BRANDO · brando.vn"];
  for (let i = 0; i < Math.max(left.length, right.length); i++, r++) {
    if (left[i]) {
      ws.getCell(r, 2).value = left[i];
      ws.mergeCells(r, 2, r, 3);
      ws.getCell(r, 2).font = font({ size: 9, color: { argb: MUTED } });
    }
    if (right[i]) {
      ws.getCell(r, 4).value = right[i];
      ws.mergeCells(r, 4, r, LAST);
      ws.getCell(r, 4).font = font({ size: 9, color: { argb: MUTED } });
    }
  }
  r++;

  // --- Bảng hạng mục ---
  const head = ["#", "Hạng mục", "Mô tả", "Số lượng", "Đơn giá", "Thành tiền"];
  ws.getRow(r).height = 22;
  head.forEach((h, i) => {
    const cell = ws.getCell(r, i + 1);
    cell.value = h.toUpperCase();
    cell.fill = fill(NAVY);
    cell.font = font({ size: 9, bold: true, color: { argb: WHITE } });
    cell.alignment = { vertical: "middle", horizontal: i >= 3 ? "right" : i === 0 ? "center" : "left" };
    cell.border = box;
  });
  r++;
  q.lines.forEach((l, i) => {
    const row = ws.getRow(r);
    row.height = l.description ? 32 : 20;
    const flexible = l.unitPrice === 0;
    row.values = [i + 1, l.name, l.description, `${l.quantity} ${l.unit}`, flexible ? "Báo giá riêng" : l.unitPrice, flexible ? "Báo giá riêng" : l.amount];
    row.eachCell({ includeEmpty: true }, (cell, col) => {
      if (col > LAST) return;
      cell.border = box;
      cell.font = font(col === 2 ? { bold: true, color: { argb: NAVY } } : col === 3 ? { size: 9, color: { argb: MUTED } } : {});
      cell.alignment = { vertical: "top", wrapText: col === 2 || col === 3, horizontal: col >= 4 ? "right" : col === 1 ? "center" : "left" };
      if (i % 2) cell.fill = fill("FFFAFAFB");
    });
    if (flexible) {
      ws.getCell(r, 5).font = font({ color: { argb: ORANGE } });
      ws.getCell(r, 6).font = font({ color: { argb: ORANGE } });
    } else {
      ws.getCell(r, 5).numFmt = VND;
      ws.getCell(r, 6).numFmt = VND;
      ws.getCell(r, 6).font = font({ bold: true });
    }
    r++;
  });
  r++;

  // --- Tổng ---
  const t = q.totals;
  const total = (text: string, value: number, opts: { discount?: boolean; grand?: boolean } = {}) => {
    ws.getCell(r, 5).value = text;
    ws.getCell(r, 6).value = opts.discount ? -value : value;
    ws.getCell(r, 6).numFmt = VND;
    ws.getCell(r, 5).alignment = { horizontal: "right" };
    if (opts.grand) {
      ws.getRow(r).height = 24;
      for (const col of [5, 6]) {
        ws.getCell(r, col).fill = fill(ORANGE);
        ws.getCell(r, col).font = font({ size: 12, bold: true, color: { argb: WHITE } });
        ws.getCell(r, col).alignment = { horizontal: "right", vertical: "middle" };
      }
    } else {
      ws.getCell(r, 5).font = font({ color: { argb: MUTED } });
      ws.getCell(r, 6).font = font(opts.discount ? { color: { argb: ORANGE } } : {});
    }
    r++;
  };
  total("Cộng", t.subtotal);
  if (t.discountPercent > 0) total(`Chiết khấu ${t.discountPercent}%`, t.discountAmount, { discount: true });
  total(`VAT ${t.vatPercent}%`, t.vatAmount);
  total("TỔNG CỘNG", t.total, { grand: true });
  r++;

  // --- Lợi ích, điều khoản, tiến độ ---
  const section = (title: string, lines: string[]) => {
    ws.getCell(r, 2).value = title;
    ws.getCell(r, 2).font = font({ size: 11, bold: true, color: { argb: NAVY } });
    r++;
    for (const line of lines) {
      ws.getCell(r, 2).value = line;
      ws.mergeCells(r, 2, r, LAST);
      ws.getCell(r, 2).font = font();
      ws.getCell(r, 2).alignment = { wrapText: true, vertical: "top" };
      ws.getCell(r, 2).fill = fill(ORANGE_SOFT);
      ws.getRow(r).height = Math.max(18, Math.ceil(line.length / 110) * 15);
      r++;
    }
    r++;
  };
  if (q.showBenefits && q.benefits.length) {
    section(
      "Lợi ích cho doanh nghiệp",
      q.benefits.map((b) => `• ${b.text}${b.stat ? ` (Nguồn: ${b.stat.source_name}, ${b.stat.year})` : ""}`),
    );
  }
  section("Điều khoản thanh toán", [q.paymentTerms]);
  section("Tiến độ triển khai", [q.timeline]);

  ws.headerFooter.oddFooter = `&L&8BRANDO · Báo giá v${q.version} cho ${c.name.replace(/&/g, "&&")}&R&8Trang &P/&N`;

  return Buffer.from(await wb.xlsx.writeBuffer());
}
