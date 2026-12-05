"use client";
// Thẻ "Dịch vụ tính phí" ở trang Quản trị: lượt miễn phí đã dùng, số ngày ước tính còn lại, cảnh báo 7 / 3 ngày.
import { useEffect, useState } from "react";
import { api } from "@/lib/api";
import type { PaidService, UsageForecast } from "@/lib/usage";
import { Badge } from "@/components/ui/badge";
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card";

type Item = UsageForecast & { service: PaidService; allowPaid: boolean; message: string };

const LEVEL: Record<UsageForecast["level"], { text: string; variant: "default" | "secondary" | "destructive" | "outline" }> = {
  ok: { text: "Ổn", variant: "outline" },
  warn7: { text: "Còn ≤ 7 ngày", variant: "secondary" },
  warn3: { text: "Còn ≤ 3 ngày", variant: "destructive" },
  exhausted: { text: "Hết lượt, đã dừng", variant: "destructive" },
};

export function UsageCard() {
  const [items, setItems] = useState<Item[] | null>(null);
  const [error, setError] = useState<string | null>(null);
  useEffect(() => {
    api<{ items: Item[] }>("/api/admin/usage", "GET").then(
      (r) => setItems(r.items),
      (e: Error) => setError(e.message),
    );
  }, []);
  const alert = items?.some((i) => i.level !== "ok");
  return (
    <Card className={alert ? "ring-2 ring-destructive/40" : undefined} data-testid="usage-card">
      <CardHeader>
        <CardTitle>Dịch vụ tính phí</CardTitle>
        <CardDescription>
          Lượt miễn phí theo tháng của các dịch vụ gắn thẻ. App email cho admin khi còn khoảng 7 ngày, 3 ngày, và tự dừng gọi khi hết lượt để không trừ tiền.
        </CardDescription>
      </CardHeader>
      <CardContent className="space-y-3 text-sm">
        {error && <p className="text-destructive">{error}</p>}
        {!items && !error && <p className="text-muted-foreground">Đang tải…</p>}
        {items?.map((i) => (
          <div key={i.service.id} className="space-y-1">
            <div className="flex flex-wrap items-center gap-2">
              <span className="font-medium">{i.service.label}</span>
              <Badge variant={LEVEL[i.level].variant}>{LEVEL[i.level].text}</Badge>
              {i.allowPaid && <Badge variant="destructive">Đang cho phép trả phí</Badge>}
            </div>
            <div className="h-2 overflow-hidden rounded bg-muted">
              <div className="h-full bg-primary" style={{ width: `${Math.min(100, (i.used / i.limit) * 100)}%` }} />
            </div>
            <p className="text-xs text-muted-foreground">{i.message}</p>
            <a className="text-xs text-primary underline" href={i.service.dashboard} target="_blank" rel="noreferrer">
              Xem số liệu chính xác trên trang của dịch vụ
            </a>
          </div>
        ))}
      </CardContent>
    </Card>
  );
}
