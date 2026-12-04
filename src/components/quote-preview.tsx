import { BrandLogo } from "@/components/brand-logo";
import { formatVnd } from "@/lib/pricing";
import type { Quote } from "@/lib/types";

/** Xem trước báo giá — cùng bố cục với PDF theo nhận diện BRANDO (src/server/quote-pdf.tsx). */
export function QuotePreview({ q }: { q: Pick<Quote, "lines" | "totals" | "clientSnapshot" | "issueDate" | "validUntil" | "validityDays" | "ownerName" | "ownerEmail" | "showBenefits" | "benefits" | "paymentTerms" | "timeline"> & { version?: number; packageName?: string } }) {
  const t = q.totals;
  const c = q.clientSnapshot;
  const eyebrow = "text-[10px] font-semibold tracking-[0.15em] text-primary uppercase";
  return (
    <div className="overflow-hidden rounded-xl border bg-card text-sm text-card-foreground shadow-sm" data-testid="quote-preview">
      <div className="brand-hero flex flex-wrap items-start justify-between gap-3 px-5 py-5 text-white sm:px-7">
        <div>
          <BrandLogo className="text-2xl" />
          <div className="mt-1 text-[10px] tracking-[0.2em] text-white/70">BRANDO.VN</div>
        </div>
        <div className="text-right">
          <div className="text-base font-bold sm:text-lg">BÁO GIÁ DỊCH VỤ MARKETING</div>
          <div className="text-xs font-semibold text-brand-amber">
            {q.version ? `Số báo giá: v${q.version}` : "Bản xem trước"}
            {q.packageName ? ` · ${q.packageName}` : ""}
          </div>
          <div className="text-xs text-white/70">
            Ngày {q.issueDate} · Hiệu lực {q.validityDays} ngày (đến {q.validUntil})
          </div>
        </div>
      </div>
      <div className="brand-gradient h-1" />

      <div className="space-y-5 p-5 sm:p-7">
        <div className="grid gap-3 sm:grid-cols-2">
          <div className="rounded-lg border p-3">
            <div className={eyebrow}>Kính gửi</div>
            <div className="mt-1 text-base font-bold text-brand-navy">{c.name}</div>
            <div className="text-xs text-muted-foreground">
              {c.industry && <div>Ngành: {c.industry}</div>}
              {c.address && <div>Địa chỉ: {c.address}</div>}
              {c.phone && <div>Điện thoại: {c.phone}</div>}
            </div>
          </div>
          <div className="rounded-lg border p-3">
            <div className={eyebrow}>Người phụ trách</div>
            <div className="mt-1 text-base font-bold text-brand-navy">{q.ownerName}</div>
            <div className="text-xs text-muted-foreground">
              <div>{q.ownerEmail}</div>
              <div>BRANDO · brando.vn</div>
            </div>
          </div>
        </div>

        <div>
          <div className={`${eyebrow} mb-1.5`}>Hạng mục dịch vụ</div>
          <div className="overflow-x-auto rounded-lg border">
            <table className="w-full border-collapse text-xs sm:text-sm">
              <thead>
                <tr className="bg-brand-navy text-left text-[11px] tracking-wide text-white uppercase">
                  <th className="p-2 font-semibold">#</th>
                  <th className="p-2 font-semibold">Hạng mục</th>
                  <th className="p-2 text-right font-semibold">Số lượng</th>
                  <th className="p-2 text-right font-semibold">Đơn giá</th>
                  <th className="p-2 text-right font-semibold">Thành tiền</th>
                </tr>
              </thead>
              <tbody>
                {q.lines.map((l, i) => (
                  <tr key={l.code} className="border-t even:bg-muted/40" data-testid="quote-line" data-code={l.code} data-unit-price={l.unitPrice}>
                    <td className="p-2 align-top text-muted-foreground">{i + 1}</td>
                    <td className="p-2 align-top">
                      <div className="font-semibold text-brand-navy">{l.name}</div>
                      {l.description && <div className="text-xs text-muted-foreground">{l.description}</div>}
                    </td>
                    <td className="p-2 text-right align-top whitespace-nowrap">
                      {l.quantity} {l.unit}
                    </td>
                    {l.unitPrice === 0 ? (
                      <>
                        <td className="p-2 text-right align-top whitespace-nowrap text-primary">Báo giá riêng</td>
                        <td className="p-2 text-right align-top whitespace-nowrap text-primary">Báo giá riêng</td>
                      </>
                    ) : (
                      <>
                        <td className="p-2 text-right align-top whitespace-nowrap">{formatVnd(l.unitPrice)}</td>
                        <td className="p-2 text-right align-top font-semibold whitespace-nowrap">{formatVnd(l.amount)}</td>
                      </>
                    )}
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </div>

        <div className="ml-auto w-full max-w-xs space-y-1">
          <div className="flex justify-between px-3 text-muted-foreground">
            <span>Cộng</span>
            <span className="text-foreground">{formatVnd(t.subtotal)}</span>
          </div>
          {t.discountPercent > 0 && (
            <div className="flex justify-between px-3 text-muted-foreground">
              <span>Chiết khấu {t.discountPercent}%</span>
              <span className="text-primary">−{formatVnd(t.discountAmount)}</span>
            </div>
          )}
          <div className="flex justify-between px-3 text-muted-foreground">
            <span>VAT {t.vatPercent}%</span>
            <span className="text-foreground">{formatVnd(t.vatAmount)}</span>
          </div>
          <div className="brand-gradient flex justify-between rounded-lg px-3 py-2 font-bold text-white">
            <span>TỔNG CỘNG</span>
            <span data-testid="quote-total">{formatVnd(t.total)}</span>
          </div>
        </div>

        {q.showBenefits && q.benefits.length > 0 && (
          <div>
            <div className="mb-1 font-bold text-brand-navy">Lợi ích cho doanh nghiệp</div>
            <ul className="list-disc space-y-1 pl-5 marker:text-primary">
              {q.benefits.map((b, i) => (
                <li key={i}>
                  {b.text}
                  {b.stat && (
                    <span className="text-xs text-muted-foreground">
                      {" "}
                      (Nguồn: {b.stat.source_name}, {b.stat.year})
                    </span>
                  )}
                </li>
              ))}
            </ul>
          </div>
        )}

        <div className="grid gap-3 sm:grid-cols-2">
          <div className="rounded-lg border-l-4 border-primary bg-secondary p-3">
            <div className={eyebrow}>Điều khoản thanh toán</div>
            <p className="mt-1 whitespace-pre-wrap">{q.paymentTerms}</p>
          </div>
          <div className="rounded-lg border-l-4 border-primary bg-secondary p-3">
            <div className={eyebrow}>Tiến độ triển khai</div>
            <p className="mt-1 whitespace-pre-wrap">{q.timeline}</p>
          </div>
        </div>
      </div>
    </div>
  );
}
