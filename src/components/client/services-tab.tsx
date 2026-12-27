"use client";
import { useMemo, useState } from "react";
import { budgetAdvice, buildPackages, servicesForProblem } from "@/lib/packages";
import { formatVnd } from "@/lib/pricing";
import { SERVICE_TEAM_LABELS, type AssessmentDoc, type CaseDef, type Client, type PackageOption, type PriceItem, type StandardPackage } from "@/lib/types";
import { useCatalog, useClientTeam } from "@/hooks/firestore";
import { Alert, AlertDescription, AlertTitle } from "@/components/ui/alert";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card";
import { Input } from "@/components/ui/input";
import { useStandardScore } from "./standard-score";

export interface Selection {
  packageName: string;
  items: { code: string; quantity: number }[];
}

export function ServicesTab({
  client,
  assessment,
  onUse,
}: {
  client: Client;
  assessment: AssessmentDoc | null;
  onUse: (s: Selection) => void;
}) {
  const { prices, rules, packages: standard, cases, team } = useCatalog(useClientTeam(client));
  const { suggestion } = useStandardScore(client);
  const priceMap = useMemo(() => new Map(prices.map((p) => [p.code, p])), [prices]);
  const a = assessment ? (assessment.edited ?? assessment.ai) : null;
  const packages = useMemo(
    () => (a ? buildPackages(a.problems, client.industry, rules, priceMap) : []),
    [a, client.industry, rules, priceMap],
  );
  const advice = budgetAdvice(client.business?.budget, packages);
  const [custom, setCustom] = useState<Selection | null>(null);
  const [addCode, setAddCode] = useState("");

  const start = (p: PackageOption) => setCustom({ packageName: p.tier, items: p.items.map((i) => ({ ...i })) });
  const total = custom ? custom.items.reduce((s, i) => s + (priceMap.get(i.code)?.price ?? 0) * i.quantity, 0) : 0;

  const standardCard = (
    <StandardPackages
      key={team}
      teamLabel={SERVICE_TEAM_LABELS[team]}
      packages={standard}
      cases={cases}
      suggested={suggestion.pick}
      priceMap={priceMap}
      onPick={(p) => setCustom({ packageName: `${p.code} · ${p.tier}`, items: p.items.map((i) => ({ code: i.code, quantity: i.quantity })) })}
    />
  );

  function customCard() {
    if (!custom) return null;
    return (
        <Card>
          <CardHeader>
            <CardTitle>Phương án: {custom.packageName}</CardTitle>
            <CardDescription>Thêm / bớt / đổi số lượng. Giá chính thức được tính lại ở server khi tạo báo giá.</CardDescription>
          </CardHeader>
          <CardContent className="space-y-2">
            {custom.items.map((i, idx) => {
              const p = priceMap.get(i.code);
              return (
                <div key={i.code} className="flex flex-wrap items-center gap-2 text-sm">
                  <span className="min-w-40 flex-1">{p?.name ?? i.code}</span>
                  <span className="text-muted-foreground">{p ? (p.price === 0 ? "Báo giá riêng" : `${formatVnd(p.price)}/${p.unit}`) : ""}</span>
                  <Input
                    type="number"
                    min={1}
                    className="w-20"
                    aria-label={`Số lượng ${p?.name}`}
                    value={i.quantity}
                    onChange={(e) => {
                      const items = [...custom.items];
                      items[idx] = { ...i, quantity: Math.max(1, Number(e.target.value) || 1) };
                      setCustom({ ...custom, packageName: custom.packageName, items });
                    }}
                  />
                  <Button size="sm" variant="ghost" onClick={() => setCustom({ ...custom, items: custom.items.filter((_, j) => j !== idx) })}>
                    Bỏ
                  </Button>
                </div>
              );
            })}
            <div className="flex gap-2">
              <select className="flex-1 rounded-md border bg-background px-2 py-1.5 text-sm" value={addCode} onChange={(e) => setAddCode(e.target.value)}>
                <option value="">Thêm dịch vụ…</option>
                {prices
                  .filter((p) => !custom.items.some((i) => i.code === p.code))
                  .map((p) => (
                    <option key={p.code} value={p.code}>
                      {p.group} · {p.name} — {p.price === 0 ? "báo giá riêng" : formatVnd(p.price)}
                    </option>
                  ))}
              </select>
              <Button
                size="sm"
                variant="outline"
                disabled={!addCode}
                onClick={() => {
                  setCustom({ ...custom, items: [...custom.items, { code: addCode, quantity: 1 }] });
                  setAddCode("");
                }}
              >
                Thêm
              </Button>
            </div>
            <div className="flex flex-wrap items-center justify-between gap-2 border-t pt-2">
              <span className="font-medium">
                Tạm tính: {formatVnd(total)} (chưa VAT)
                {custom.items.some((i) => priceMap.get(i.code)?.price === 0) && (
                  <span className="block text-xs font-normal text-muted-foreground">
                    Chưa gồm hạng mục giá linh hoạt — trong báo giá ghi “Báo giá riêng”, sales tự thoả thuận giá với khách.
                  </span>
                )}
              </span>
              <Button disabled={custom.items.length === 0} onClick={() => onUse(custom)} data-testid="use-selection">
                Lập báo giá →
              </Button>
            </div>
          </CardContent>
        </Card>
    );
  }

  if (!a) {
    return (
      <div className="space-y-4">
        {standardCard}
        <p className="text-sm text-muted-foreground">Cần có nhận định (3 vấn đề ưu tiên) trước khi gợi ý dịch vụ theo vấn đề.</p>
        {customCard()}
      </div>
    );
  }

  return (
    <div className="space-y-4">
      {standardCard}
      {!advice.ok && (
        <Alert variant="destructive" data-testid="budget-warning">
          <AlertTitle>{advice.message}</AlertTitle>
          <AlertDescription>
            <p>Ngân sách khách: {formatVnd(client.business.budget ?? 0)}.</p>
            <ul className="mt-1 list-disc pl-5">
              {advice.suggestions?.map((s) => (
                <li key={s}>{s}</li>
              ))}
            </ul>
          </AlertDescription>
        </Alert>
      )}

      <Card>
        <CardHeader>
          <CardTitle>Dịch vụ gợi ý theo vấn đề</CardTitle>
          <CardDescription>Theo bảng quy tắc (RULES_SHEET).</CardDescription>
        </CardHeader>
        <CardContent className="space-y-2 text-sm">
          {a.problems.map((p) => (
            <div key={p.problem_code + p.title}>
              <span className="font-medium">{p.title}</span>{" "}
              <code className="text-xs text-muted-foreground">{p.problem_code}</code>
              <div className="mt-1 flex flex-wrap gap-1">
                {servicesForProblem(rules, client.industry, p.problem_code).map((c) => (
                  <Badge key={c} variant="secondary">
                    {priceMap.get(c)?.name ?? c}
                  </Badge>
                ))}
              </div>
            </div>
          ))}
        </CardContent>
      </Card>

      <div className="grid gap-3 md:grid-cols-3">
        {packages.map((p) => (
          <Card key={p.tier} data-testid={`package-${p.tier}`} className={p.tier === "Khuyến nghị" ? "ring-2 ring-primary" : ""}>
            <CardHeader>
              <CardTitle>{p.tier}</CardTitle>
              <CardDescription>{formatVnd(p.estimatedTotal)} (chưa VAT)</CardDescription>
            </CardHeader>
            <CardContent className="space-y-2 text-sm">
              <ul className="list-disc pl-5">
                {p.items.map((i) => (
                  <li key={i.code}>{priceMap.get(i.code)?.name}</li>
                ))}
              </ul>
              <p className="text-xs text-muted-foreground">Giải quyết: {p.solves.join("; ")}</p>
              <Button size="sm" variant="outline" onClick={() => start(p)}>
                Chọn & tuỳ chỉnh
              </Button>
            </CardContent>
          </Card>
        ))}
        {packages.length === 0 && <p className="text-sm text-muted-foreground">Không có dịch vụ nào khớp quy tắc cho các vấn đề này.</p>}
      </div>

      {customCard()}
    </div>
  );
}

/** Gói chuẩn từ Bộ chuẩn theo team (tab Gói × Case hoặc X - Gói × X - Case): chọn case → xem các mức và dùng làm phương án. */
function StandardPackages({
  teamLabel,
  packages,
  cases,
  suggested,
  priceMap,
  onPick,
}: {
  teamLabel: string;
  packages: StandardPackage[];
  cases: CaseDef[];
  suggested: string | null;
  priceMap: Map<string, PriceItem>;
  onPick: (p: StandardPackage) => void;
}) {
  const caseCodes = useMemo(() => [...new Set(packages.map((p) => p.caseCode))], [packages]);
  const [chosen, setCaseCode] = useState<string | null>(null);
  const caseCode = chosen ?? suggested ?? "";
  if (packages.length === 0) return null;
  const current = cases.find((c) => c.code === caseCode);
  const list = packages.filter((p) => p.caseCode === caseCode);

  return (
    <Card data-testid="standard-packages">
      <CardHeader>
        <CardTitle>Gói chuẩn theo case · {teamLabel}</CardTitle>
        <CardDescription>Theo tab Gói và Case của Bộ chuẩn. Giá lấy từ bảng giá đã đồng bộ, chưa VAT.</CardDescription>
      </CardHeader>
      <CardContent className="space-y-3 text-sm">
        <select
          className="w-full rounded-md border bg-background px-2 py-1.5 text-sm"
          aria-label="Chọn case"
          value={caseCode}
          onChange={(e) => setCaseCode(e.target.value)}
        >
          <option value="">Chọn case của khách…</option>
          {caseCodes.map((c) => {
            const d = cases.find((x) => x.code === c);
            return (
              <option key={c} value={c}>
                {c}
                {d ? ` · ${d.name}` : ""}
                {c === suggested ? " (gợi ý)" : ""}
              </option>
            );
          })}
        </select>
        {current && (
          <p className="text-xs text-muted-foreground">
            Nhận diện: {current.signals}
            {current.goal ? ` — Mục tiêu: ${current.goal}` : ""}
          </p>
        )}
        {current?.situation && current.variants && (
          <div className="space-y-1 rounded-lg bg-muted/50 p-3 text-xs" data-testid="case-frame">
            <p>
              <span className="font-medium">Hiện trạng:</span> {current.situation}
            </p>
            {current.problem && (
              <p>
                <span className="font-medium">Vấn đề:</span> {current.problem}
              </p>
            )}
            {current.why && (
              <p>
                <span className="font-medium">Vì sao chọn giải pháp:</span> {current.why}
              </p>
            )}
          </div>
        )}
        {list.length > 0 && (
          <div className="grid gap-3 sm:grid-cols-2 lg:grid-cols-3">
            {list.map((p) => (
              <div key={p.code} className="space-y-2 rounded-lg border p-3" data-testid={`std-package-${p.code}`}>
                <div className="flex items-center justify-between gap-2">
                  <span className="font-medium">{p.tier}</span>
                  <code className="text-xs text-muted-foreground">{p.code}</code>
                </div>
                {(() => {
                  const v = current?.variants?.find((x) => x.code === p.code);
                  if (!v) return null;
                  return (
                    <div className="space-y-1 text-xs text-muted-foreground">
                      {v.fit && <p>Phù hợp khi: {v.fit}</p>}
                      {v.solution && <p className="text-foreground">Giải pháp: {v.solution}</p>}
                      {v.result && <p>Kết quả kỳ vọng: {v.result}</p>}
                      {v.longTerm && <p>Dài hạn: {v.longTerm}</p>}
                    </div>
                  );
                })()}
                <p>
                  {formatVnd(p.fixedTotal)}
                  {p.flexibleCount > 0 && (
                    <span className="text-xs text-muted-foreground"> + {p.flexibleCount} hạng mục báo giá riêng</span>
                  )}
                </p>
                <ul className="list-disc pl-5 text-xs">
                  {p.items.map((i) => (
                    <li key={i.code}>
                      {priceMap.get(i.code)?.name ?? i.code}
                      {i.quantity > 1 ? ` × ${i.quantity}` : ""}
                    </li>
                  ))}
                </ul>
                <Button size="sm" variant="outline" onClick={() => onPick(p)}>
                  Chọn & tuỳ chỉnh
                </Button>
              </div>
            ))}
          </div>
        )}
      </CardContent>
    </Card>
  );
}
