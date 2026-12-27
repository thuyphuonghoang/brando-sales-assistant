"use client";
import Link from "next/link";
import { TriangleAlert } from "lucide-react";
import type { UnsureHit } from "@/lib/brand-signals";
import type { Client, OtaHint } from "@/lib/types";
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card";

const KIND: Record<UnsureHit["kind"], string> = { big: "Báo lớn", local: "Báo tỉnh / linkdo", social: "Mạng xã hội", competitor: "Báo của đối thủ" };
const OTA: [key: "tripadvisor" | "booking" | "agoda", label: string][] = [
  ["tripadvisor", "Tripadvisor"],
  ["booking", "Booking.com"],
  ["agoda", "Agoda"],
];

/** Cảnh báo cho sales: kết quả Google trùng tên nhưng chưa chắc của khách, kèm link và điều cần kiểm tra.
 * onlyIfNeeded: màn hình 5 bước, chỉ hiện khi có mục phải kiểm. */
export function BrandCheckCard({ client, onlyIfNeeded = false }: { client: Client; onlyIfNeeded?: boolean }) {
  const signals = client.brandSignals && !client.brandSignals.error ? client.brandSignals : null;
  const hints = client.otaHints && !client.otaHints.error ? client.otaHints : null;
  if (!signals && !hints) return null;

  const ota = OTA.flatMap(([key, label]) => {
    const h: OtaHint | undefined = hints?.[key];
    return h?.found && h.unsure && h.url ? [{ label, title: `Trang ${label}`, url: h.url, reason: h.unsure }] : [];
  });
  const rows = [...(signals?.unsure ?? []).map((u) => ({ label: `${KIND[u.kind]} · ${u.source}`, title: u.title, url: u.url, reason: u.reason })), ...ota];
  const old = !!signals && !signals.unsure;
  if (onlyIfNeeded && !rows.length && !old) return null;
  // Nút "Thu thập dữ liệu" nằm ở trang chi tiết, không có trong màn hình 5 bước.
  const recollect = onlyIfNeeded ? (
    <Link className="underline" href={`/clients/${client.id}/details?tab=research`}>
      “Thu thập dữ liệu”
    </Link>
  ) : (
    "“Thu thập dữ liệu”"
  );

  return (
    <Card data-testid="brand-check" className="border-primary/50">
      <CardHeader>
        <CardTitle className="flex items-center gap-2">
          <TriangleAlert className="size-4 text-primary" aria-hidden /> Cần xác nhận đúng thương hiệu
        </CardTitle>
        <CardDescription>
          Kết quả do app quét trên Google, có thể thiếu, cũ hoặc nhầm nơi trùng tên. Kiểm tra trước khi dùng để tư vấn hoặc báo giá.
        </CardDescription>
      </CardHeader>
      <CardContent className="space-y-3 text-sm">
        <p>
          Đang đối chiếu với: <span className="font-medium">{client.place?.name ?? client.name}</span>
          {client.place?.address ? `, ${client.place.address}` : " (chưa có địa chỉ — thêm link Google Maps để lọc chính xác hơn)"}. Sai khách thì sửa link Maps rồi bấm {recollect} lại.
        </p>
        {old && <p className="text-primary">Báo chí và mạng xã hội của khách này được quét trước khi có bộ lọc trùng tên. Bấm {recollect} lại để lọc.</p>}
        {rows.length > 0 ? (
          <>
            <p className="font-medium">{rows.length} kết quả chưa chắc của khách, không dùng để tự chấm điểm:</p>
            <ul className="space-y-2">
              {rows.map((r, i) => (
                <li key={`${r.url}-${i}`}>
                  <span className="text-xs text-muted-foreground">{r.label}</span>{" "}
                  <a className="underline" href={r.url} target="_blank" rel="noreferrer">
                    {r.title}
                  </a>
                  <div className="text-xs text-muted-foreground">{r.reason}</div>
                </li>
              ))}
            </ul>
            <p className="text-xs text-muted-foreground">Đúng của khách thì cộng thêm và nhập số vào bảng chấm bên dưới.</p>
          </>
        ) : (
          !old && <p className="text-muted-foreground">Không có kết quả trùng tên nào đang chờ xác nhận.</p>
        )}
      </CardContent>
    </Card>
  );
}
