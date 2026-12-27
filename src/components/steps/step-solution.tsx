"use client";
import Link from "next/link";
import { useState } from "react";
import { addDoc, collection, limit, orderBy, query } from "firebase/firestore";
import { toast } from "sonner";
import { firebase } from "@/lib/firebase/client";
import { goalLabel } from "@/lib/goals";
import { formatVnd } from "@/lib/pricing";
import { SOLUTION_PARTS } from "@/lib/solution";
import type { AgreedInfo, Client, MeetingNote, SolutionKey } from "@/lib/types";
import type { ClientFlow } from "@/hooks/client-flow";
import { useFieldActions } from "@/hooks/collab";
import { useQuery } from "@/hooks/firestore";
import { useAuth } from "@/components/auth-provider";
import { Button, buttonVariants } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Textarea } from "@/components/ui/textarea";
import { Panel, ReviewNotice } from "./panel";

/** Bước 4: bài giải pháp để nói với khách, ghi lại buổi trao đổi, rồi chốt thông tin làm báo giá. */
export function StepSolution({ client, flow, go }: { client: Client; flow: ClientFlow; go: (n: 3 | 5) => void }) {
  const { saveMany } = useFieldActions(client.id);
  if (!flow.goal || !flow.drafted) {
    return (
      <Panel title="Chưa có mục tiêu của khách" hint="Giải pháp được soạn theo mục tiêu khách chọn ở Bước 3.">
        <Button onClick={() => go(3)}>Chọn mục tiêu</Button>
      </Panel>
    );
  }
  const own = client.business?.solution ?? {};
  const text = (k: SolutionKey) => own[k]?.trim() || flow.drafted![k];
  const copy = () =>
    navigator.clipboard
      .writeText([`Mục tiêu: ${goalLabel(flow.goal)}`, ...SOLUTION_PARTS.map((p) => `${p.label}\n${text(p.key) || "Chưa có"}`)].join("\n\n"))
      .then(() => toast.success("Đã sao chép bài tư vấn"), () => toast.error("Trình duyệt không cho sao chép"));

  return (
    <div className="space-y-4">
      <Panel
        title={`Giải pháp cho mục tiêu: ${goalLabel(flow.goal).toLowerCase()}`}
        hint="App soạn từ số liệu đã đo và Bộ chuẩn, hiện ở trang trình bày cho khách. Câu bạn tự thêm có số chưa rõ nguồn sẽ không hiện ở đó."
        action={
          <div className="flex gap-2">
            <Button size="sm" variant="outline" onClick={copy}>Sao chép</Button>
            <Link href={`/present/${client.id}`} target="_blank" className={buttonVariants({ size: "sm" })} data-testid="open-present">
              Trình bày cho khách ↗
            </Link>
          </div>
        }
        data-testid="solution"
      >
        {!flow.caseDef && (
          <ReviewNotice>
            Chưa rõ khách giống trường hợp nào nên nội dung còn thiếu.
            <Button size="xs" variant="outline" onClick={() => go(3)}>Chọn ở Bước 3</Button>
          </ReviewNotice>
        )}
        {flow.solutionStale && (
          <ReviewNotice>
            Số liệu, mục tiêu hoặc case đã đổi sau khi bạn sửa bài này.
            <Button size="xs" variant="outline" onClick={() => saveMany({ "business.solution.basis": flow.basis }, "Đã xem lại giải pháp").catch((e: Error) => toast.error(e.message))}>
              Đã xem, vẫn dùng
            </Button>
          </ReviewNotice>
        )}
        <ol className="divide-y">
          {SOLUTION_PARTS.map((p) => (
            <Part key={p.key} label={p.label} hint={p.hint} value={text(p.key)} edited={!!own[p.key]?.trim()} testid={`part-${p.key}`} onSave={(v) => saveMany({ [`business.solution.${p.key}`]: v, "business.solution.basis": flow.basis }, p.label)} />
          ))}
        </ol>
        {flow.goal === "seo" && <p className="text-sm text-muted-foreground">Lỗi kỹ thuật của website chưa có gói riêng, sale tự tư vấn giải pháp phù hợp và ghi vào phần Giải pháp.</p>}
      </Panel>

      <MeetingLog client={client} />
      <Agreed key={client.business?.agreed?.at ?? "new"} client={client} flow={flow} go={go} />
    </div>
  );
}

function Part({ label, hint, value, edited, onSave, testid }: { label: string; hint: string; value: string; edited: boolean; onSave: (v: string) => Promise<void>; testid: string }) {
  const [draft, setDraft] = useState<string | null>(null);
  const store = (v: string) => onSave(v).then(() => setDraft(null), (e: Error) => toast.error(e.message));
  return (
    <li className="grid gap-2 py-4 first:pt-0 last:pb-0 sm:grid-cols-[11rem_1fr]" data-testid={testid}>
      <div>
        <h3 className="font-semibold">{label}</h3>
        <p className="text-xs text-muted-foreground">{edited ? "Sale đã sửa cho khách này" : hint}</p>
      </div>
      {draft === null ? (
        <div className="flex items-start justify-between gap-3">
          <p className="text-sm leading-relaxed whitespace-pre-line">{value || <span className="text-muted-foreground">Bộ chuẩn chưa có nội dung này, bấm Sửa để ghi.</span>}</p>
          <Button size="xs" variant="ghost" aria-label={`Sửa ${label}`} onClick={() => setDraft(value)}>
            Sửa
          </Button>
        </div>
      ) : (
        <div className="space-y-2">
          <Textarea aria-label={label} rows={5} value={draft} onChange={(e) => setDraft(e.target.value)} />
          <div className="flex flex-wrap gap-2">
            <Button size="sm" onClick={() => store(draft.trim())}>Lưu</Button>
            <Button size="sm" variant="ghost" onClick={() => setDraft(null)}>Huỷ</Button>
            {edited && (
              <Button size="sm" variant="ghost" onClick={() => store("")}>
                Dùng lại bản app soạn
              </Button>
            )}
          </div>
        </div>
      )}
    </li>
  );
}

const EMPTY = { feedback: "", realObjections: "", nextStep: "", nextDate: "" };

function MeetingLog({ client }: { client: Client }) {
  const { user } = useAuth();
  const [form, setForm] = useState(EMPTY);
  const [busy, setBusy] = useState(false);
  const notes = useQuery<MeetingNote>(
    user ? () => query(collection(firebase().db, "clients", client.id, "meetings"), orderBy("createdAt", "desc"), limit(5)) : null,
    `${client.id}-meetings5-${user?.uid}`,
  ).data;
  const { saveMany } = useFieldActions(client.id);
  const submit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!user) return;
    setBusy(true);
    try {
      const note: Omit<MeetingNote, "id"> = {
        ...form,
        date: new Date().toLocaleDateString("sv-SE"),
        customerTier4T: "",
        decisionMaker: client.business?.decisionMaker ?? "",
        authorId: user.uid,
        authorName: user.displayName,
        createdAt: Date.now(),
      };
      await addDoc(collection(firebase().db, "clients", client.id, "meetings"), note);
      if (client.status === "research" || client.status === "assessed") await saveMany({ status: "meeting" }, "Đã trao đổi với khách");
      setForm(EMPTY);
      toast.success("Đã lưu ghi chú");
    } catch (err) {
      toast.error((err as Error).message);
    } finally {
      setBusy(false);
    }
  };
  const bind = (k: keyof typeof EMPTY) => ({ id: `mt-${k}`, value: form[k], onChange: (e: React.ChangeEvent<HTMLInputElement | HTMLTextAreaElement>) => setForm({ ...form, [k]: e.target.value }) });

  return (
    <Panel title="Ghi lại buổi trao đổi" hint="Khách phản hồi gì về giải pháp. Ghi chú này chỉ nội bộ thấy." data-testid="meeting-log">
      <form onSubmit={submit} className="grid gap-3 sm:grid-cols-2">
        <div className="space-y-1.5">
          <Label htmlFor="mt-feedback">Khách phản hồi</Label>
          <Textarea {...bind("feedback")} />
        </div>
        <div className="space-y-1.5">
          <Label htmlFor="mt-realObjections">Khách còn băn khoăn</Label>
          <Textarea {...bind("realObjections")} />
        </div>
        <div className="sm:col-span-2">
          <Button type="submit" variant="outline" size="sm" disabled={busy || !(form.feedback.trim() || form.realObjections.trim())}>
            Lưu ghi chú
          </Button>
        </div>
      </form>
      {notes.length > 0 && (
        <ul className="divide-y text-sm">
          {notes.map((m) => (
            <li key={m.id} className="py-2">
              <span className="text-muted-foreground">
                {m.date.split("-").reverse().join("/")}, {m.authorName}:
              </span>{" "}
              {[m.feedback, m.realObjections && `Băn khoăn: ${m.realObjections}`, m.nextStep].filter(Boolean).join(". ")}
            </li>
          ))}
        </ul>
      )}
    </Panel>
  );
}

const stamped = (a: Omit<AgreedInfo, "at">): AgreedInfo => ({ ...a, at: Date.now() });

function Agreed({ client, flow, go }: { client: Client; flow: ClientFlow; go: (n: 5) => void }) {
  const { user } = useAuth();
  const { saveMany } = useFieldActions(client.id);
  const saved = flow.agreed;
  const [editing, setEditing] = useState(!saved);
  const firstPkg = flow.recommended.packages[0];
  // Chỉ giữ ô sale đã gõ; ô còn lại luôn lấy số mới nhất từ Bước 3 (5 bước cùng mở nên không được chụp giá trị lúc đầu).
  const [typed, setTyped] = useState<Partial<Record<"scope" | "budget" | "timeline" | "decisionMaker" | "note", string>>>({});
  const known = saved?.budget ?? client.business?.budget;
  const form = {
    scope: saved?.scope ?? "",
    budget: known ? String(known) : "",
    timeline: saved?.timeline ?? client.business?.timeline ?? "",
    decisionMaker: saved?.decisionMaker ?? client.business?.decisionMaker ?? "",
    note: saved?.note ?? "",
    ...typed,
  };
  const suggestScope = () =>
    setTyped({ ...typed, scope: (firstPkg?.items ?? []).map((i) => flow.priceMap.get(i.code)).map((p) => (p ? `${p.group ? `${p.group}: ` : ""}${p.name}` : "")).filter(Boolean).join("\n") });
  const budget = Number(form.budget.replace(/[^\d]/g, "")) || null;

  const store = async () => {
    try {
      await saveMany({ "business.agreed": stamped({ ...form, scope: form.scope.trim(), budget, basis: flow.basis, byName: user?.displayName ?? "" }) }, "Thông tin đã thống nhất với khách");
      go(5);
    } catch (e) {
      toast.error((e as Error).message);
    }
  };
  const set = (k: keyof typeof form) => (e: React.ChangeEvent<HTMLInputElement | HTMLTextAreaElement>) => setTyped({ ...typed, [k]: e.target.value });

  return (
    <Panel title="Thông tin hai bên đã thống nhất" hint="Báo giá ở Bước 5 soạn theo phần này." data-testid="agreed">
      {flow.agreedStale && !editing && (
        <ReviewNotice>Số liệu, mục tiêu hoặc case đã đổi sau khi chốt với khách.</ReviewNotice>
      )}
      {saved && !editing ? (
        <div className="space-y-3 text-sm">
          <p className="whitespace-pre-line">{saved.scope}</p>
          <p className="text-muted-foreground">
            {[saved.budget && `Ngân sách ${formatVnd(saved.budget)}`, saved.timeline && `Thời gian: ${saved.timeline}`, saved.decisionMaker && `Quyết định: ${saved.decisionMaker}`, saved.note].filter(Boolean).join(". ")}
          </p>
          <div className="flex gap-2">
            <Button onClick={() => go(5)}>Sang báo giá</Button>
            <Button variant="outline" onClick={() => setEditing(true)}>Sửa</Button>
          </div>
        </div>
      ) : (
        <div className="grid gap-3 sm:grid-cols-2">
          <div className="space-y-1.5 sm:col-span-2">
            <div className="flex items-center justify-between">
              <Label htmlFor="ag-scope">Kênh và việc khách đồng ý làm</Label>
              {firstPkg && (
                <Button type="button" size="xs" variant="ghost" onClick={suggestScope}>
                  Lấy theo gói gợi ý
                </Button>
              )}
            </div>
            <Textarea id="ag-scope" rows={4} value={form.scope} onChange={set("scope")} data-testid="agreed-scope" />
          </div>
          <div className="space-y-1.5">
            <Label htmlFor="ag-budget">Ngân sách cả đợt (đồng)</Label>
            <Input id="ag-budget" inputMode="numeric" value={form.budget} onChange={set("budget")} />
            {budget && <p className="text-xs text-muted-foreground">{formatVnd(budget)}</p>}
          </div>
          <div className="space-y-1.5">
            <Label htmlFor="ag-timeline">Thời gian triển khai</Label>
            <Input id="ag-timeline" value={form.timeline} onChange={set("timeline")} />
          </div>
          <div className="space-y-1.5">
            <Label htmlFor="ag-decider">Người quyết định (chức danh)</Label>
            <Input id="ag-decider" value={form.decisionMaker} onChange={set("decisionMaker")} />
          </div>
          <div className="space-y-1.5">
            <Label htmlFor="ag-note">Yêu cầu riêng của khách</Label>
            <Input id="ag-note" value={form.note} onChange={set("note")} />
          </div>
          <div className="sm:col-span-2">
            <Button disabled={!form.scope.trim()} onClick={store} data-testid="save-agreed">
              Chốt thông tin, làm báo giá
            </Button>
          </div>
        </div>
      )}
    </Panel>
  );
}
