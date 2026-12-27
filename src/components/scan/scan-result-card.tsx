"use client";
import { PART_LABELS, scanParts } from "@/lib/scan-scope";
import type { Client } from "@/lib/types";
import { SourceBadge } from "@/components/source-badge";
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card";

/** Tab Research: nhận định, 3 vấn đề và các điểm cần sale xác nhận từ lần Claude quét gần nhất. */
export function ScanResultCard({ client }: { client: Client }) {
  const s = client.scan;
  if (!s) return null;
  const parts = scanParts(s);
  const unknown = Object.entries(s.unknown ?? {});
  return (
    <Card data-testid="scan-result">
      <CardHeader>
        <CardTitle className="flex items-center gap-2">
          Kết quả Claude quét <SourceBadge source="Claude quét" />
        </CardTitle>
        <CardDescription>
          {parts
            .map(({ key, part: p }) =>
              p.checkedAt
                ? `${PART_LABELS[key]}: Claude tự quét, ${p.checkedByName} kiểm lúc ${new Date(p.checkedAt).toLocaleString("vi-VN")}`
                : `${PART_LABELS[key]}: ${p.pastedByName} dán lúc ${new Date(p.pastedAt).toLocaleString("vi-VN")}`,
            )
            .join(". ")}
          . Số liệu đã vào bảng Chấm theo Bộ chuẩn bên dưới; số nào chưa đúng thì sales
          sửa ở đó, số sales sửa được ưu tiên.
        </CardDescription>
      </CardHeader>
      <CardContent className="space-y-3 text-sm">
        {parts.map(({ key, part }) => (
          <div key={key} className="space-y-2">
            {parts.length > 1 && <div className="font-medium">{PART_LABELS[key]}</div>}
            <div className="whitespace-pre-line leading-relaxed">{part.summary}</div>
            {part.problems.length > 0 && (
              <ol className="list-decimal space-y-2 pl-5">
                {part.problems.map((p) => (
                  <li key={p.problem}>
                    <span className="font-medium">{p.problem}</span>
                    <div className="text-muted-foreground">{p.solution}</div>
                  </li>
                ))}
              </ol>
            )}
          </div>
        ))}
        {(s.needsConfirm.length > 0 || unknown.length > 0) && (
          <div className="space-y-1 rounded-lg border border-dashed p-3" data-testid="scan-confirm">
            <div className="font-medium">Sales cần xác nhận</div>
            <ul className="list-disc space-y-1 pl-4 text-muted-foreground">
              {s.needsConfirm.map((x) => (
                <li key={x}>{x}</li>
              ))}
              {unknown.map(([code, why]) => (
                <li key={code}>
                  <code className="text-xs">{code}</code>: Claude không đọc được ({why})
                </li>
              ))}
            </ul>
          </div>
        )}
      </CardContent>
    </Card>
  );
}
