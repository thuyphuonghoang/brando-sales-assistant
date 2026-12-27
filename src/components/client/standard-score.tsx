"use client";
import { useMemo } from "react";
import { toast } from "sonner";
import { askText, missingBusinessQuestions } from "@/lib/questions";
import { categoryOptions, evaluateCriteria, isNumeric, levelOptions, suggestCase } from "@/lib/standard";
import { SERVICE_TEAM_LABELS, type CaseDef, type Client, type Criterion, type CriterionLevel, type CriterionResult } from "@/lib/types";
import { useCatalog, useClientTeam } from "@/hooks/firestore";
import { useFieldActions } from "@/hooks/collab";
import { SourceBadge } from "@/components/source-badge";
import { Badge } from "@/components/ui/badge";
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card";
import { Input } from "@/components/ui/input";

const LEVEL_VARIANT: Record<CriterionLevel, "destructive" | "secondary" | "default" | "outline"> = {
  "Yếu": "destructive",
  "Trung bình": "secondary",
  "Mạnh": "default",
  "Không rõ": "outline",
};

/** Kết quả chấm Bộ chuẩn + case gợi ý cho một khách — dùng ở tab Research và tab Dịch vụ. */
export function useStandardScore(client: Client) {
  const { criteria, cases, team } = useCatalog(useClientTeam(client));
  return useMemo(() => {
    const results = evaluateCriteria(criteria, client);
    return { team, criteria, cases, results, suggestion: suggestCase(cases, results, client) };
  }, [team, criteria, cases, client]);
}

export function CriterionInput({ client, c, r }: { client: Client; c: Criterion; r: CriterionResult }) {
  const { save } = useFieldActions(client.id);
  const path = `business.criteria.${c.code}`;
  const current = client.business?.criteria?.[c.code] ?? "";
  const store = (v: string) => save(path, v, `Tiêu chí ${c.code}`).catch((e: Error) => toast.error(e.message));
  const cats = categoryOptions(c);
  const cls = "w-full rounded-md border bg-background px-2 py-1 text-xs";

  if (cats.length) {
    return (
      <select className={cls} aria-label={`Chọn ${c.label}`} value={current} onChange={(e) => store(e.target.value)}>
        <option value="">Chọn…</option>
        {cats.map((o) => (
          <option key={o} value={o}>
            {o}
          </option>
        ))}
      </select>
    );
  }
  if (isNumeric(c)) {
    return (
      <Input
        key={current}
        type="number"
        min={0}
        className="h-7 text-xs"
        aria-label={`Số liệu ${c.label}`}
        placeholder={r.source === "Thu thập" || r.source === "Claude quét" ? "Đã đo" : "Nhập số"}
        defaultValue={current}
        onBlur={(e) => e.target.value !== current && store(e.target.value)}
      />
    );
  }
  const opts = levelOptions(c);
  if (!opts.length) return null;
  return (
    <select className={cls} aria-label={`Mức ${c.label}`} value={current} onChange={(e) => store(e.target.value)}>
      <option value="">{r.source === "Thu thập" || r.source === "Claude quét" ? "Đã đo" : "Chọn mức…"}</option>
      {opts.map((o) => (
        <option key={o.level} value={o.level}>
          {o.level}: {o.text}
        </option>
      ))}
    </select>
  );
}

export function CaseSuggestionBox({ suggestion, cases }: { suggestion: ReturnType<typeof suggestCase>; cases: CaseDef[] }) {
  const top = suggestion.candidates.slice(0, 3);
  const pick = cases.find((c) => c.code === suggestion.pick);
  return (
    <div className="space-y-2 rounded-lg border p-3 text-sm" data-testid="case-suggestion">
      <div className="flex flex-wrap items-center gap-2">
        <span className="font-medium">Case gợi ý:</span>
        {pick ? (
          <Badge>
            {pick.code} · {pick.name}
          </Badge>
        ) : (
          <Badge variant="outline">Cần người chọn</Badge>
        )}
      </div>
      <p className="text-xs text-muted-foreground">{suggestion.reason}</p>
      <ul className="space-y-1 text-xs">
        {top.map((c) => (
          <li key={c.code}>
            <span className="font-medium">{c.code}</span>: khớp {c.matched.length}, lệch {c.failed.length}, chưa kiểm {c.unchecked.length}
            {c.failed.length > 0 && <span className="text-muted-foreground"> — lệch: {c.failed.join("; ")}</span>}
            {c.unchecked.length > 0 && <span className="text-muted-foreground"> — sales tự kiểm: {c.unchecked.join("; ")}</span>}
          </li>
        ))}
      </ul>
    </div>
  );
}

/** Link mở đúng chỗ để sales tự kiểm tra các chỉ tiêu không quét tự động được. */
export function checkLink(client: Client, code: string): { href: string; label: string } | null {
  const q = encodeURIComponent(client.place?.name || client.name);
  if (code === "FB-ADS" || code === "IG-ADS")
    return { href: `https://www.facebook.com/ads/library/?active_status=active&ad_type=all&country=VN&q=${q}&search_type=keyword_unordered`, label: "Mở Thư viện quảng cáo Meta" };
  if (code.startsWith("TRIP-")) {
    const url = client.inputs.tripadvisor || client.otaHints?.tripadvisor?.url;
    return { href: url || `https://www.tripadvisor.com.vn/Search?q=${q}`, label: url ? "Mở trang Tripadvisor" : "Tìm trên Tripadvisor" };
  }
  if (code === "FB-FREQ" || code === "FB-STATUS") return client.inputs.fanpage ? { href: client.inputs.fanpage, label: "Mở Fanpage" } : null;
  if (code === "FB-CONTENT") return client.inputs.fanpage ? { href: client.inputs.fanpage, label: "Mở Fanpage" } : null;
  if (code === "IG-FREQ" || code === "IG-CONTENT") return client.inputs.instagram ? { href: client.inputs.instagram, label: "Mở Instagram" } : null;
  if (code === "MAP-MENU" && client.mapsExtra?.menuLink) return { href: client.mapsExtra.menuLink, label: "Mở menu trên Maps" };
  if (code.startsWith("MAP-") && client.inputs.mapsUrl) return { href: client.inputs.mapsUrl, label: "Mở Google Maps" };
  return null;
}

function CheckLink({ client, code }: { client: Client; code: string }) {
  const l = checkLink(client, code);
  if (!l) return null;
  return (
    <a href={l.href} target="_blank" rel="noreferrer" className="text-xs text-primary underline underline-offset-2" data-testid={`check-${code}`}>
      {l.label}
    </a>
  );
}

export function StandardScoreCard({ client }: { client: Client }) {
  const { team, criteria, cases, results, suggestion } = useStandardScore(client);
  if (criteria.length === 0) {
    return team === "x" ? (
      <Card data-testid="standard-score">
        <CardHeader>
          <CardTitle>Chấm theo Bộ chuẩn · {SERVICE_TEAM_LABELS.x}</CardTitle>
          <CardDescription>Chưa có tiêu chí Team X. Admin bấm “Đồng bộ lại” ở trang Quản trị để đọc tab X - Tiêu chí.</CardDescription>
        </CardHeader>
      </Card>
    ) : null;
  }
  const byCode = new Map(results.map((r) => [r.code, r]));
  const known = results.filter((r) => r.level !== "Không rõ").length;
  const missing = results.filter((r) => r.level === "Không rõ" && (r.scored !== false || r.code === "AREA"));
  const howBy = new Map(criteria.map((c) => [c.code, c.how]));
  const biz = missingBusinessQuestions(client);
  // Mục app đã tự đo (và sales chưa sửa) gom vào phần thu gọn, để sales chỉ thấy những ô thật sự phải nhập.
  const isAuto = (c: Criterion) => {
    const r = byCode.get(c.code)!;
    if ((r.source !== "Thu thập" && r.source !== "Claude quét") || r.hint) return false;
    // Gợi ý phân loại cần sales chọn để xác nhận (khu vực, ngành local…) vẫn để ở phần cần nhập.
    if (r.category) return !/xác nhận/.test(r.evidence);
    return r.level !== "Không rõ";
  };
  const needRows = criteria.filter((c) => !isAuto(c));
  const autoRows = criteria.filter(isAuto);
  const row = (c: Criterion) => {
    const r = byCode.get(c.code)!;
    return (
      <div key={c.code} className="grid gap-2 py-2 text-sm sm:grid-cols-[1fr_auto_12rem] sm:items-center" data-testid={`criterion-${c.code}`}>
        <div className="min-w-0">
          <div>
            <span className="font-medium">{c.label}</span> <code className="text-xs text-muted-foreground">{c.code}</code>
          </div>
          <div className="text-xs text-muted-foreground">
            {r.value ? `${r.value} · ` : ""}
            {r.evidence}
            {r.scored === false && " · không tính điểm"}
            {r.source === "Claude quét" && <SourceBadge source="Claude quét" className="ml-1 align-middle" />}
          </div>
          {r.hint && (
            <div className="text-xs text-primary" data-testid={`hint-${c.code}`}>
              Gợi ý: {r.hint}
            </div>
          )}
          <CheckLink client={client} code={c.code} />
        </div>
        <Badge variant={LEVEL_VARIANT[r.level]} data-testid={`level-${c.code}`}>
          {r.level}
        </Badge>
        <CriterionInput client={client} c={c} r={r} />
      </div>
    );
  };

  return (
    <Card data-testid="standard-score">
      <CardHeader>
        <CardTitle className="flex items-center gap-2">
          Chấm theo Bộ chuẩn · <span data-testid="score-team">{SERVICE_TEAM_LABELS[team]}</span> <SourceBadge source="Thu thập" />
        </CardTitle>
        <CardDescription>
          Ngưỡng lấy từ tab {team === "x" ? "X - Tiêu chí" : "Tiêu chí"}; điểm tính riêng cho từng team. Đã chấm được {known}/{results.length} tiêu chí; mục chưa tự đo được thì sales nhập.
        </CardDescription>
      </CardHeader>
      <CardContent className="space-y-3">
        {cases.length > 0 && <CaseSuggestionBox suggestion={suggestion} cases={cases} />}
        {(missing.length > 0 || biz.length > 0) && (
          <div className="space-y-2 rounded-lg border border-dashed p-3 text-xs" data-testid="missing-criteria">
            {missing.length > 0 && (
              <>
                <div className="font-medium text-sm">Còn {missing.length} chỉ số chưa rõ — sales tự xem hoặc hỏi khách:</div>
                <ul className="list-disc space-y-1 pl-4 text-muted-foreground">
                  {missing.map((r) => (
                    <li key={r.code}>
                      <span className="text-foreground">
                        {r.channel}: {r.label}
                      </span>
                      {r.hint && <span className="text-primary"> — {r.hint}</span>}
                      {askText(r.code, howBy.get(r.code)) && <div>{askText(r.code, howBy.get(r.code))}</div>}
                    </li>
                  ))}
                </ul>
              </>
            )}
            {biz.length > 0 && (
              <>
                <div className="font-medium text-sm">Cần hỏi khách để chọn gói (điền ở mục Thông tin kinh doanh):</div>
                <ul className="list-disc space-y-1 pl-4 text-muted-foreground" data-testid="missing-business">
                  {biz.map((q) => (
                    <li key={q.field}>
                      <span className="text-foreground">{q.label}</span>: &ldquo;{q.ask}&rdquo;
                    </li>
                  ))}
                </ul>
              </>
            )}
          </div>
        )}
        {team === "x" && (client.seoMetrics?.backlinksError || client.seoMetrics?.trafficError) && (
          <p className="text-xs text-muted-foreground" data-testid="seo-metrics-error">
            Chỉ số SEO (DataForSEO): {[...new Set([client.seoMetrics.backlinksError, client.seoMetrics.trafficError].filter(Boolean))].join("; ")}. Mục thiếu số thì sales nhập tay.
          </p>
        )}
        {needRows.length > 0 && (
          <div data-testid="criteria-need">
            <div className="text-sm font-medium">Sales cần nhập ({needRows.length})</div>
            <div className="divide-y">{needRows.map(row)}</div>
          </div>
        )}
        {autoRows.length > 0 && (
          <details className="rounded-lg border px-3" data-testid="criteria-auto">
            <summary className="cursor-pointer py-2 text-sm font-medium">
              Đã đo {autoRows.length} chỉ số (app tự đo hoặc Claude quét), không cần nhập (bấm để xem hoặc sửa)
            </summary>
            <div className="divide-y">{autoRows.map(row)}</div>
          </details>
        )}
      </CardContent>
    </Card>
  );
}
