"use client";
import { useMemo, useState } from "react";
import { collection, orderBy, query } from "firebase/firestore";
import { FileSpreadsheetIcon, FileTextIcon } from "lucide-react";
import { toast } from "sonner";
import { api } from "@/lib/api";
import { appConfig } from "@/lib/config";
import { firebase } from "@/lib/firebase/client";
import { CONCERNS, FOLLOW_UP_LABELS, reminderFor } from "@/lib/follow-up";
import { buildLines, computeTotals, formatVnd } from "@/lib/pricing";
import { isDraft, QUOTE_STATUS_LABELS, type Client, type ConcernTopic, type Quote, type StandardPackage } from "@/lib/types";
import { useNow, type ClientFlow } from "@/hooks/client-flow";
import { useQuery } from "@/hooks/firestore";
import { useAuth } from "@/components/auth-provider";
import { QuotePreview } from "@/components/quote-preview";
import { Badge } from "@/components/ui/badge";
import { Button, buttonVariants } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Textarea } from "@/components/ui/textarea";
import { Panel, ReviewNotice } from "./panel";

interface Draft {
  packageName: string;
  items: { code: string; quantity: number; unitPrice?: number }[];
  discount: number;
  paymentTerms: string;
  timeline: string;
  benefits: string;
  revisedFrom?: number;
}

/** Bước 5: chọn gói, chỉnh, tải file gửi khách, theo dõi, rồi quay lại soạn bản mới khi khách còn băn khoăn. */
export function StepQuote({ client, flow, go }: { client: Client; flow: ClientFlow; go: (n: 3 | 4) => void }) {
  const { user } = useAuth();
  const quotes = useQuery<Quote>(user ? () => query(collection(firebase().db, "clients", client.id, "quotes"), orderBy("version", "desc")) : null, `${client.id}-quotes-${user?.uid}`).data;
  const [draft, setDraft] = useState<Draft | null>(null);

  const fromPackage = (p: StandardPackage) =>
    setDraft({
      packageName: `${p.code} · ${p.tier}`,
      items: p.items.map((i) => ({ code: i.code, quantity: i.quantity })),
      discount: 0,
      paymentTerms: appConfig.defaultPaymentTerms,
      timeline: flow.agreed?.timeline || appConfig.defaultTimeline,
      benefits: flow.caseDef?.variants?.find((v) => v.code === p.code)?.result || flow.caseDef?.result || "",
    });
  const revise = (q: Quote) =>
    setDraft({
      packageName: q.packageName,
      // Bản mới lấy giá hiện hành của bảng giá; chỉ giá đã thoả thuận riêng được mang theo.
      items: q.lines.filter((l) => flow.priceMap.has(l.code)).map((l) => ({ code: l.code, quantity: l.quantity, ...(l.agreedPrice && flow.priceMap.get(l.code)!.price === 0 ? { unitPrice: l.unitPrice } : {}) })),
      discount: q.totals.discountPercent,
      paymentTerms: q.paymentTerms,
      timeline: q.timeline,
      benefits: q.benefits.map((b) => b.text).join("\n"),
      revisedFrom: q.version,
    });

  return (
    <div className="space-y-4">
      {flow.agreed ? (
        flow.agreedStale && (
          <ReviewNotice>
            Số liệu, mục tiêu hoặc case đã đổi sau khi chốt với khách. Báo giá đã tạo giữ nguyên giá.
            <Button size="xs" variant="outline" onClick={() => go(4)}>Xem lại Bước 4</Button>
          </ReviewNotice>
        )
      ) : (
        <Panel title="Chưa chốt thông tin với khách" hint="Báo giá soạn theo điều hai bên đã thống nhất ở Bước 4.">
          <Button onClick={() => go(4)}>Chốt thông tin ở Bước 4</Button>
        </Panel>
      )}

      {draft ? (
        <Builder key={`${draft.packageName}-${draft.revisedFrom ?? 0}`} client={client} flow={flow} initial={draft} onClose={() => setDraft(null)} />
      ) : (
        flow.agreed && <PackagePicker flow={flow} onPick={fromPackage} onCustom={() => fromPackage({ code: "Tuỳ chỉnh", caseCode: "", tier: "theo yêu cầu", items: [], fixedTotal: 0, flexibleCount: 0, autoSend: true })} onCase={() => go(3)} compact={quotes.length > 0} />
      )}

      {quotes.map((q) => (
        <QuoteCard key={q.id} client={client} q={q} onRevise={() => revise(q)} />
      ))}
    </div>
  );
}

function PackagePicker({ flow, onPick, onCustom, onCase, compact }: { flow: ClientFlow; onPick: (p: StandardPackage) => void; onCustom: () => void; onCase: () => void; compact: boolean }) {
  const { packages: picks, note, belowMin } = flow.recommended;
  const others = flow.packages.filter((p) => p.caseCode === flow.caseCode && !picks.includes(p));
  const card = (p: StandardPackage) => (
    <div key={p.code} className="flex flex-col gap-3 rounded-xl border p-4" data-testid={`pick-${p.code}`}>
      <div>
        <div className="flex items-baseline justify-between gap-2">
          <h3 className="font-semibold">{p.tier}</h3>
          <span className="text-xs text-muted-foreground">{p.code}</span>
        </div>
        <p className="text-xl font-bold tabular-nums">{formatVnd(p.fixedTotal)}</p>
        <p className="text-xs text-muted-foreground">
          Chưa VAT{p.flexibleCount > 0 ? `, chưa gồm ${p.flexibleCount} mục giá thoả thuận` : ""}
          {flow.budget && p.fixedTotal > flow.budget ? `. Vượt ngân sách ${formatVnd(p.fixedTotal - flow.budget)}` : ""}
        </p>
      </div>
      <ul className="flex-1 space-y-1 text-sm">
        {p.items.map((i) => (
          <li key={i.code}>
            {flow.priceMap.get(i.code)?.name ?? i.code}
            {i.quantity > 1 ? ` × ${i.quantity}` : ""}
          </li>
        ))}
      </ul>
      <Button onClick={() => onPick(p)}>Chọn gói này</Button>
    </div>
  );
  const body = (
    <>
      {note && <p className={belowMin ? "rounded-lg bg-secondary p-3 text-sm text-secondary-foreground" : "text-sm text-muted-foreground"} data-testid="budget-note">{note}</p>}
      {picks.length > 0 ? (
        <div className="grid gap-3 sm:grid-cols-2">{picks.map(card)}</div>
      ) : (
        <p className="text-sm text-muted-foreground">
          {flow.caseCode ? `Bộ chuẩn chưa có gói cho case ${flow.caseCode}.` : "Chưa chọn case của khách."}{" "}
          <button className="text-primary underline underline-offset-2" onClick={onCase}>Chọn case ở Bước 3</button>
        </p>
      )}
      {others.length > 0 && (
        <details>
          <summary className="cursor-pointer text-sm text-muted-foreground">Xem {others.length} mức khác của case {flow.caseCode}</summary>
          <div className="mt-3 grid gap-3 sm:grid-cols-2">{others.map(card)}</div>
        </details>
      )}
      <Button variant="ghost" size="sm" onClick={onCustom}>Tự chọn từng dịch vụ</Button>
    </>
  );
  const hint = flow.budget ? `Ngân sách cả đợt ${formatVnd(flow.budget)}, case ${flow.caseCode ?? "chưa chọn"}.` : undefined;
  return compact ? (
    <details className="rounded-xl bg-card px-5 ring-1 ring-foreground/8">
      <summary className="cursor-pointer py-4 text-sm font-medium" data-testid="new-quote">Soạn báo giá mới từ gói</summary>
      <div className="space-y-4 pb-5">{body}</div>
    </details>
  ) : (
    <Panel title="Chọn gói" hint={hint} data-testid="package-picker">
      {body}
    </Panel>
  );
}

function Builder({ client, flow, initial, onClose }: { client: Client; flow: ClientFlow; initial: Draft; onClose: () => void }) {
  const { user } = useAuth();
  const [d, setD] = useState(initial);
  const [busy, setBusy] = useState(false);
  const [add, setAdd] = useState("");
  const { priceMap, prices, budget } = flow;
  const setItem = (code: string, patch: Partial<Draft["items"][number]>) => setD({ ...d, items: d.items.map((i) => (i.code === code ? { ...i, ...patch } : i)) });
  const benefits = d.benefits.split("\n").map((t) => t.trim()).filter(Boolean);

  const calc = useMemo(() => {
    try {
      const lines = buildLines(d.items, priceMap);
      return { lines, totals: computeTotals(lines, d.discount, appConfig.vatPercent), error: null };
    } catch (e) {
      return { lines: [], totals: null, error: (e as Error).message };
    }
  }, [d.items, d.discount, priceMap]);
  const missing = calc.lines.filter((l) => l.unitPrice === 0);
  const today = new Date();
  const until = new Date(today.getTime() + appConfig.quoteValidityDays * 86_400_000);

  const create = async () => {
    setBusy(true);
    try {
      const r = await api<{ version: number }>(`/api/clients/${client.id}/quotes`, "POST", {
        packageName: d.packageName,
        items: d.items,
        discountPercent: d.discount,
        showBenefits: benefits.length > 0,
        benefits: benefits.slice(0, 10).map((text) => ({ text })),
        paymentTerms: d.paymentTerms,
        timeline: d.timeline,
        ...(d.revisedFrom ? { revisedFrom: d.revisedFrom } : {}),
      });
      toast.success(`Đã tạo báo giá v${r.version}, tải file để gửi khách`);
      onClose();
    } catch (e) {
      toast.error((e as Error).message);
    } finally {
      setBusy(false);
    }
  };

  return (
    <Panel
      title={d.revisedFrom ? `Soạn lại từ báo giá v${d.revisedFrom}` : `Báo giá: ${d.packageName}`}
      hint="Giá cố định lấy theo bảng giá. Chỉ dịch vụ giá linh hoạt mới nhập giá đã thoả thuận."
      action={<Button variant="ghost" size="sm" onClick={onClose}>Đóng</Button>}
      data-testid="quote-builder"
    >
      <ul className="divide-y">
        {d.items.map((i) => {
          const p = priceMap.get(i.code);
          return (
            <li key={i.code} className="grid grid-cols-[1fr_auto] items-center gap-x-3 gap-y-2 py-2.5 text-sm sm:grid-cols-[1fr_5rem_10rem_3rem]" data-testid={`line-${i.code}`}>
              <span className="font-medium">{p?.name ?? i.code}</span>
              <Input type="number" min={1} aria-label={`Số lượng ${p?.name}`} value={i.quantity} onChange={(e) => setItem(i.code, { quantity: Math.max(1, Number(e.target.value) || 1) })} />
              {p?.price === 0 ? (
                <Input inputMode="numeric" aria-label={`Giá thoả thuận ${p.name}`} placeholder="Giá thoả thuận" value={i.unitPrice ?? ""} onChange={(e) => setItem(i.code, { unitPrice: Number(e.target.value.replace(/[^\d]/g, "")) || undefined })} />
              ) : (
                <span className="text-right tabular-nums">{p ? formatVnd(p.price * i.quantity) : "Không có trong bảng giá"}</span>
              )}
              <Button size="xs" variant="ghost" onClick={() => setD({ ...d, items: d.items.filter((x) => x.code !== i.code) })}>
                Bỏ
              </Button>
            </li>
          );
        })}
      </ul>
      <select
        aria-label="Thêm dịch vụ"
        className="w-full rounded-md border bg-background px-3 py-2 text-sm"
        value={add}
        onChange={(e) => {
          if (e.target.value) setD({ ...d, items: [...d.items, { code: e.target.value, quantity: 1 }] });
          setAdd("");
        }}
      >
        <option value="">Thêm dịch vụ…</option>
        {prices
          .filter((p) => !d.items.some((i) => i.code === p.code))
          .map((p) => (
            <option key={p.code} value={p.code}>
              {[p.group, p.name].filter(Boolean).join(": ")} ({p.price === 0 ? "giá thoả thuận" : formatVnd(p.price)})
            </option>
          ))}
      </select>

      <div className="grid gap-3 sm:grid-cols-2">
        <div className="space-y-1.5">
          <Label htmlFor="q-discount">Chiết khấu (%)</Label>
          <Input id="q-discount" type="number" min={0} max={100} value={d.discount} onChange={(e) => setD({ ...d, discount: Math.min(100, Math.max(0, Number(e.target.value) || 0)) })} />
        </div>
        <div className="space-y-1.5">
          <Label htmlFor="q-timeline">Tiến độ</Label>
          <Input id="q-timeline" value={d.timeline} onChange={(e) => setD({ ...d, timeline: e.target.value })} />
        </div>
        <div className="space-y-1.5">
          <Label htmlFor="q-terms">Điều khoản thanh toán</Label>
          <Textarea id="q-terms" value={d.paymentTerms} onChange={(e) => setD({ ...d, paymentTerms: e.target.value })} />
        </div>
        <div className="space-y-1.5">
          <Label htmlFor="q-benefits">Lợi ích cho khách, mỗi dòng một ý</Label>
          <Textarea id="q-benefits" value={d.benefits} onChange={(e) => setD({ ...d, benefits: e.target.value })} />
        </div>
      </div>

      {calc.error && <p className="text-sm text-destructive">{calc.error}</p>}
      {calc.totals && (
        <div className="flex flex-wrap items-end justify-between gap-3 rounded-lg bg-muted/60 p-4">
          <div>
            <p className="text-2xl font-bold tabular-nums" data-testid="builder-total">{formatVnd(calc.totals.total)}</p>
            <p className="text-sm text-muted-foreground">
              Trước VAT {formatVnd(calc.totals.afterDiscount)}, VAT {calc.totals.vatPercent}%
              {budget && calc.totals.afterDiscount > budget ? `. Vượt ngân sách ${formatVnd(calc.totals.afterDiscount - budget)}` : ""}
            </p>
            {missing.length > 0 && <p className="text-sm text-destructive">Còn {missing.length} mục chưa nhập giá thoả thuận, file sẽ ghi “Báo giá riêng”.</p>}
          </div>
          <Button disabled={busy || d.items.length === 0} onClick={create} data-testid="create-quote">
            Tạo báo giá
          </Button>
        </div>
      )}
      {calc.totals && d.items.length > 0 && (
        <details>
          <summary className="cursor-pointer text-sm text-muted-foreground">Xem trước file gửi khách</summary>
          <div className="mt-3">
            <QuotePreview
              q={{
                packageName: d.packageName,
                lines: calc.lines,
                totals: calc.totals,
                clientSnapshot: { name: client.name, industry: client.industry, address: client.place?.address },
                issueDate: today.toLocaleDateString("vi-VN"),
                validUntil: until.toLocaleDateString("vi-VN"),
                validityDays: appConfig.quoteValidityDays,
                ownerName: user?.displayName ?? "",
                ownerEmail: user?.email ?? "",
                showBenefits: benefits.length > 0,
                benefits: benefits.map((text) => ({ text })),
                paymentTerms: d.paymentTerms,
                timeline: d.timeline,
              }}
            />
          </div>
        </details>
      )}
    </Panel>
  );
}

type Mode = "consider" | "reject" | null;

function QuoteCard({ client, q, onRevise }: { client: Client; q: Quote; onRevise: () => void }) {
  const [busy, setBusy] = useState(false);
  const [mode, setMode] = useState<Mode>(null);
  const [topic, setTopic] = useState<ConcernTopic>("price");
  const [note, setNote] = useState("");
  const [nextDate, setNextDate] = useState("");
  const now = useNow();
  const follow = client.followUp?.quoteId === q.id ? client.followUp : null;
  const reminder = reminderFor(follow, now);
  const concern = CONCERNS.find((c) => c.key === topic)!;
  const active = isDraft(q.status) || q.status === "sent";

  const act = async (body: Record<string, unknown>) => {
    setBusy(true);
    try {
      await api(`/api/clients/${client.id}/quotes/${q.id}/status`, "POST", body);
      setMode(null);
      setNote("");
      setNextDate("");
    } catch (e) {
      toast.error((e as Error).message);
    } finally {
      setBusy(false);
    }
  };

  return (
    <Panel
      title={
        <span className="flex flex-wrap items-center gap-2">
          Báo giá v{q.version}
          <Badge variant={q.status === "accepted" ? "default" : q.status === "rejected" ? "destructive" : "secondary"} data-testid="quote-status">
            {follow?.state === "considering" ? FOLLOW_UP_LABELS.considering : QUOTE_STATUS_LABELS[q.status]}
          </Badge>
        </span>
      }
      hint={`${q.packageName}${q.revisedFrom ? `, sửa từ v${q.revisedFrom}` : ""}. ${formatVnd(q.totals.total)} gồm VAT, hiệu lực đến ${q.validUntil}.`}
      className={active ? "" : "opacity-80"}
      data-testid="quote-card"
      data-version={q.version}
    >
      {reminder && (
        <p className={reminder.urgent ? "rounded-lg bg-destructive/10 px-3 py-2 text-sm font-medium text-destructive" : "rounded-lg bg-secondary px-3 py-2 text-sm text-secondary-foreground"} data-testid="reminder">
          {reminder.text}
        </p>
      )}
      {follow?.state === "considering" && (
        <p className="text-sm">
          Khách băn khoăn về <b>{CONCERNS.find((c) => c.key === follow.topic)?.label.toLowerCase()}</b>
          {follow.note ? `: ${follow.note}` : ""}
          {follow.nextAt ? `. Hẹn liên hệ lại ${new Date(follow.nextAt).toLocaleDateString("vi-VN")}` : ""}.
          <span className="block text-muted-foreground">{CONCERNS.find((c) => c.key === follow.topic)?.next}</span>
        </p>
      )}
      {q.rejectReason && <p className="text-sm">Lý do từ chối: {q.rejectReason}</p>}

      <div className="flex flex-wrap gap-2">
        <a className={buttonVariants({ size: "sm", variant: isDraft(q.status) ? "default" : "outline" })} href={`/api/clients/${client.id}/quotes/${q.id}/pdf`} target="_blank" rel="noreferrer" data-testid="download-pdf">
          <FileTextIcon /> Tải PDF
        </a>
        <a className={buttonVariants({ size: "sm", variant: "outline" })} href={`/api/clients/${client.id}/quotes/${q.id}/xlsx`} download data-testid="download-xlsx">
          <FileSpreadsheetIcon /> Tải Excel
        </a>
        {isDraft(q.status) && (
          <Button size="sm" variant="outline" disabled={busy} onClick={() => act({ action: "send" })} data-testid="mark-sent">
            Đã gửi cho khách
          </Button>
        )}
        {q.status === "sent" && (
          <>
            <Button size="sm" variant={follow?.state === "considering" ? "outline" : "default"} disabled={busy} onClick={() => act({ action: "accept" })} data-testid="mark-won">Khách chốt</Button>
            <Button size="sm" variant="outline" disabled={busy} onClick={() => setMode(mode === "consider" ? null : "consider")} data-testid="mark-consider">Khách còn cân nhắc</Button>
            <Button size="sm" variant="outline" disabled={busy} onClick={() => setMode(mode === "reject" ? null : "reject")} data-testid="mark-lost">Khách từ chối</Button>
          </>
        )}
        {q.status !== "accepted" && (
          <Button size="sm" variant={follow?.state === "considering" ? "default" : "ghost"} onClick={onRevise} data-testid="revise">
            Soạn bản mới
          </Button>
        )}
      </div>

      {mode === "consider" && (
        <div className="grid gap-3 rounded-lg border p-4 sm:grid-cols-2" data-testid="consider-form">
          <div className="space-y-1.5">
            <Label htmlFor={`topic-${q.id}`}>Khách băn khoăn về</Label>
            <select id={`topic-${q.id}`} className="w-full rounded-md border bg-background px-3 py-2 text-sm" value={topic} onChange={(e) => setTopic(e.target.value as ConcernTopic)}>
              {CONCERNS.map((c) => (
                <option key={c.key} value={c.key}>{c.label}</option>
              ))}
            </select>
          </div>
          <div className="space-y-1.5">
            <Label htmlFor={`date-${q.id}`}>Hẹn liên hệ lại</Label>
            <Input id={`date-${q.id}`} type="date" value={nextDate} onChange={(e) => setNextDate(e.target.value)} />
          </div>
          <div className="space-y-1.5 sm:col-span-2">
            <Label htmlFor={`note-${q.id}`}>{concern.ask}</Label>
            <Textarea id={`note-${q.id}`} value={note} onChange={(e) => setNote(e.target.value)} />
            <p className="text-xs text-muted-foreground">Nên làm: {concern.next}</p>
          </div>
          <Button className="w-fit" size="sm" disabled={busy} onClick={() => act({ action: "consider", topic, note, ...(nextDate ? { nextDate } : {}) })}>Lưu tình hình</Button>
        </div>
      )}
      {mode === "reject" && (
        <div className="space-y-2 rounded-lg border p-4">
          <Label htmlFor={`reason-${q.id}`}>Vì sao khách từ chối?</Label>
          <Textarea id={`reason-${q.id}`} value={note} onChange={(e) => setNote(e.target.value)} />
          <Button size="sm" disabled={busy || note.trim().length < 3} onClick={() => act({ action: "reject", reason: note })}>Lưu lý do</Button>
        </div>
      )}
      <details>
        <summary className="cursor-pointer text-sm text-muted-foreground">Xem nội dung báo giá</summary>
        <div className="mt-3"><QuotePreview q={q} /></div>
      </details>
    </Panel>
  );
}
