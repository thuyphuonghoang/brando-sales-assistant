"use client";
import { toast } from "sonner";
import { caseServes, GOALS } from "@/lib/goals";
import { formatVnd } from "@/lib/pricing";
import { ASKS } from "@/lib/questions";
import type { Client, CriterionResult, NeedQuestion } from "@/lib/types";
import { cn } from "@/lib/utils";
import type { ClientFlow } from "@/hooks/client-flow";
import { useFieldActions, type FieldLock } from "@/hooks/collab";
import { CriterionInput } from "@/components/client/standard-score";
import { EditableField } from "@/components/editable-field";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { LevelBadge } from "./level-badge";
import { Panel } from "./panel";

/** Ngân sách và người quyết định có ô riêng, không hỏi lại trong bộ câu hỏi. */
const OWN_FIELD = /ngân sách|người quyết định/i;

/** Bước 3: mục tiêu trước, rồi điểm mạnh, điểm yếu theo mục tiêu đó và thông tin lấy từ khách. */
export function StepGoal({ client, flow, locks, go }: { client: Client; flow: ClientFlow; locks: Record<string, FieldLock>; go: (n: 4) => void }) {
  const { saveMany, save } = useFieldActions(client.id);
  const fail = (e: Error) => toast.error(e.message);
  const { goal, picked, findings, caseDef, cases, questions } = flow;
  const b = client.business ?? {};
  const answers = b.answers ?? {};
  const asked = questions.filter((q) => !OWN_FIELD.test(q.text));
  const todo = asked.filter((q) => !answers[q.id]?.trim());
  const done = asked.filter((q) => answers[q.id]?.trim());
  const byCode = new Map(flow.criteria.map((c) => [c.code, c]));

  return (
    <div className="space-y-4">
      <Panel title="Khách muốn phát triển thế nào?" hint="Mục tiêu quyết định điểm nào được đưa lên trước và chọn giải pháp nào.">
        <div className="grid gap-3 sm:grid-cols-3" role="radiogroup" aria-label="Mục tiêu của khách">
          {GOALS[flow.team].map((g) => (
            <button
              key={g.key}
              type="button"
              role="radio"
              aria-checked={goal === g.key}
              data-testid={`goal-${g.key}`}
              // Đổi mục tiêu thì chọn lại case theo mục tiêu mới.
              onClick={() => goal !== g.key && saveMany({ "business.goal": g.key, "business.caseCode": "" }, `Mục tiêu: ${g.label}`).catch(fail)}
              className={cn(
                "rounded-xl border p-4 text-left transition-colors hover:border-primary",
                goal === g.key && "border-primary bg-accent ring-1 ring-primary",
              )}
            >
              <div className="font-semibold">{g.label}</div>
              <div className="text-sm text-muted-foreground">{g.hint}</div>
            </button>
          ))}
        </div>
      </Panel>

      {goal && picked && findings && (
        <>
          <div className="grid gap-4 lg:grid-cols-2">
            <FindingList
              title={findings.strengthsAreBase ? "Nền có sẵn" : "Điểm mạnh"}
              hint={findings.strengthsAreBase ? "Chưa có mục nào Mạnh, đây là các mục Trung bình để dựa vào." : "Dùng làm lợi thế cho mục tiêu này."}
              rows={findings.strengths}
              empty="Chưa có số liệu."
              testid="strengths"
            />
            <FindingList title="Cần cải thiện" hint="Mục Yếu đứng trước." rows={findings.weaknesses} empty="Chưa thấy mục yếu nào." testid="weaknesses" />
          </div>

          <Panel title="Trường hợp giống khách nhất" hint={picked.chosenBySale ? "Sale đã chọn." : picked.inGoal.reason} data-testid="case-box">
            {picked.outside && !picked.chosenBySale && (
              <div className="space-y-2 rounded-lg bg-secondary p-3 text-sm text-secondary-foreground" data-testid="case-outside">
                <p>
                  Số liệu khớp nhất với <b>{picked.outside}</b> ({cases.find((c) => c.code === picked.outside)?.name}), nhưng case này không thuộc mục tiêu đã chọn. Chọn case bên dưới để quyết.
                </p>
              </div>
            )}
            <select
              aria-label="Case của khách"
              data-testid="case-select"
              className="w-full rounded-md border bg-background px-3 py-2 text-sm"
              value={flow.caseCode ?? ""}
              onChange={(e) => save("business.caseCode", e.target.value, "Case").catch(fail)}
            >
              <option value="">Chọn case…</option>
              {[...cases]
                .sort((x, y) => Number(caseServes(y, goal)) - Number(caseServes(x, goal)))
                .map((c) => (
                  <option key={c.code} value={c.code}>
                    {c.code}: {c.name}
                    {caseServes(c, goal) ? "" : " (ngoài mục tiêu)"}
                  </option>
                ))}
            </select>
            {caseDef?.situation && <p className="text-sm text-muted-foreground">Khách kiểu này thường: {caseDef.situation}</p>}
          </Panel>

          <Panel title="Thông tin cần lấy từ khách" hint="Hỏi lúc trao đổi rồi điền vào đây. Câu đã trả lời sẽ thu gọn.">
            <div className="grid gap-4 sm:grid-cols-2">
              <EditableField plain clientId={client.id} path="business.budget" label="Ngân sách cả đợt (đồng)" value={b.budget} locks={locks} type="number" placeholder="Vd: 20000000" hint={b.budget ? formatVnd(b.budget) : undefined} />
              <EditableField plain clientId={client.id} path="business.decisionMaker" label="Người quyết định (chức danh)" value={b.decisionMaker} locks={locks} />
              {todo.map((q) => (
                <Answer key={q.id} client={client} q={q} />
              ))}
            </div>
            {done.length > 0 && (
              <details className="rounded-lg border px-3 pb-1">
                <summary className="cursor-pointer py-2 text-sm font-medium">Đã trả lời {done.length} câu</summary>
                <div className="grid gap-4 py-3 sm:grid-cols-2">
                  {done.map((q) => (
                    <Answer key={q.id} client={client} q={q} />
                  ))}
                </div>
              </details>
            )}
            {findings.unknown.length > 0 && (
              <details className="rounded-lg border px-3" data-testid="goal-unknown">
                <summary className="cursor-pointer py-2 text-sm font-medium">{findings.unknown.length} chỉ số Claude chưa đọc được, hỏi khách hoặc tự xem</summary>
                <ul className="divide-y">
                  {findings.unknown.map((r) => (
                    <li key={r.code} className="grid gap-2 py-2 text-sm sm:grid-cols-[1fr_12rem] sm:items-center">
                      <div>
                        <span className="font-medium">
                          {r.channel}: {r.label}
                        </span>
                        <p className="text-xs text-muted-foreground">{ASKS[r.code]?.ask ? `Hỏi khách: ${ASKS[r.code].ask}` : ASKS[r.code]?.check}</p>
                      </div>
                      <CriterionInput client={client} c={byCode.get(r.code)!} r={r} />
                    </li>
                  ))}
                </ul>
              </details>
            )}
            <Button onClick={() => go(4)} data-testid="to-step-4">Sang giải pháp</Button>
          </Panel>
        </>
      )}
    </div>
  );
}

function FindingList({ title, hint, rows, empty, testid }: { title: string; hint: string; rows: CriterionResult[]; empty: string; testid: string }) {
  const item = (r: CriterionResult) => (
    <li key={r.code} className="flex items-start justify-between gap-3 py-2 text-sm">
      <span>
        <span className="font-medium">{r.label}</span>
        <span className="block text-muted-foreground">
          {r.channel}
          {r.value && r.value !== r.level ? `: ${r.value}` : ""}
        </span>
      </span>
      <LevelBadge level={r.level} />
    </li>
  );
  return (
    <Panel title={title} hint={hint} data-testid={testid}>
      {rows.length === 0 ? <p className="text-sm text-muted-foreground">{empty}</p> : <ul className="divide-y">{rows.slice(0, 5).map(item)}</ul>}
      {rows.length > 5 && (
        <details>
          <summary className="cursor-pointer text-sm text-muted-foreground">Xem thêm {rows.length - 5} mục</summary>
          <ul className="divide-y">{rows.slice(5).map(item)}</ul>
        </details>
      )}
    </Panel>
  );
}

function Answer({ client, q }: { client: Client; q: NeedQuestion }) {
  const { save } = useFieldActions(client.id);
  const current = client.business?.answers?.[q.id] ?? "";
  const id = `ans-${q.id}`;
  return (
    <div className="space-y-1.5">
      <Label htmlFor={id} className="leading-snug">
        {q.text}
      </Label>
      <Input
        key={current}
        id={id}
        list={q.options.length ? `${id}-opts` : undefined}
        defaultValue={current}
        placeholder={q.options.length ? "Chọn hoặc tự ghi" : undefined}
        onBlur={(e) => e.target.value.trim() !== current && save(`business.answers.${q.id}`, e.target.value.trim(), q.text).catch((err: Error) => toast.error(err.message))}
      />
      {q.options.length > 0 && (
        <datalist id={`${id}-opts`}>
          {q.options.map((o) => (
            <option key={o} value={o} />
          ))}
        </datalist>
      )}
    </div>
  );
}
