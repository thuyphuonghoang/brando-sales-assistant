"use client";
import type { WebResearch } from "@/lib/types";
import { webResearchSourceLabel } from "@/lib/web-research";
import { SourceBadge } from "@/components/source-badge";
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card";

/** Kết quả tra Google: tóm tắt, câu đã tìm, các trang nguồn. */
export function WebResearchCard({ data }: { data: WebResearch | null }) {
  return (
    <Card data-testid="web-research">
      <CardHeader>
        <CardTitle className="flex items-center gap-2">
          Tra Google <SourceBadge source="Thu thập" />
        </CardTitle>
        <CardDescription>
          {data ? webResearchSourceLabel(data.model) : "Tra Google"} về mạng xã hội, báo chí, đánh giá ngoài Maps. Có thể lẫn doanh nghiệp trùng tên, kiểm tra nguồn trước khi dùng.
          {data && ` Tra lúc ${new Date(data.checkedAt).toLocaleString("vi-VN")}.`}
        </CardDescription>
      </CardHeader>
      <CardContent className="space-y-3 text-sm">
        {!data ? (
          <p className="text-muted-foreground">Chưa tra — bấm “Thu thập dữ liệu”.</p>
        ) : (
          <>
            {data.error && <p className="text-amber-600">{data.error}</p>}
            {data.summary && <div className="whitespace-pre-line leading-relaxed">{data.summary}</div>}
            {data.queries.length > 0 && (
              <p className="text-xs text-muted-foreground">
                Đã tìm:{" "}
                {data.queries.map((q, i) => (
                  <span key={q}>
                    {i > 0 && " · "}
                    <a className="underline" href={`https://www.google.com/search?q=${encodeURIComponent(q)}`} target="_blank" rel="noreferrer">
                      {q}
                    </a>
                  </span>
                ))}
              </p>
            )}
            {data.sources.length > 0 && (
              <div>
                <p className="mb-1 text-xs font-medium text-muted-foreground">Nguồn</p>
                <ul className="flex flex-wrap gap-x-3 gap-y-1 text-xs">
                  {data.sources.map((s) => (
                    <li key={s.url}>
                      <a className="underline" href={s.url} target="_blank" rel="noreferrer">
                        {s.title}
                      </a>
                    </li>
                  ))}
                </ul>
              </div>
            )}
          </>
        )}
      </CardContent>
    </Card>
  );
}
