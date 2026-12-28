"use client";
import { useState } from "react";
import { toast } from "sonner";
import { api } from "@/lib/api";
import { channelLabel } from "@/lib/links";
import { scanPending } from "@/lib/scan";
import { fillInputs, foundLabel } from "@/lib/scan-agents";
import { isOpen, positionOf } from "@/lib/scan-queue";
import type { Client, CriterionLevel, CriterionResult } from "@/lib/types";
import type { ClientFlow } from "@/hooks/client-flow";
import { useFieldActions } from "@/hooks/collab";
import { useClientQueue, useOpenQueue } from "@/hooks/scan-queue";
import { AgentProgress } from "@/components/scan/agent-progress";
import { BrandCheckCard } from "@/components/client/brand-check-card";
import { checkLink, CriterionInput } from "@/components/client/standard-score";
import { Button } from "@/components/ui/button";
import { Checkbox } from "@/components/ui/checkbox";
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from "@/components/ui/table";
import { Textarea } from "@/components/ui/textarea";
import { LevelBadge } from "./level-badge";
import { Panel } from "./panel";
import { RunnerStatus } from "./runner-status";

/** Bước 2: một bảng duy nhất, mỗi dòng một tiêu chí với số đọc được, mức chấm và nguồn. */
export function StepResults({ client, flow, go }: { client: Client; flow: ClientFlow; go: (n: 1 | 3) => void }) {
  const [editing, setEditing] = useState<string | null>(null);
  const byCode = new Map(flow.criteria.map((c) => [c.code, c]));
  const known = flow.results.filter((r) => r.level !== "Không rõ" || r.value);
  const unknown = flow.results.filter((r) => r.level === "Không rõ" && !r.value);
  const count = (l: CriterionLevel) => known.filter((r) => r.level === l).length;
  const pending = scanPending(client);

  const row = (r: CriterionResult) => {
    const c = byCode.get(r.code)!;
    const link = checkLink(client, r.code);
    return (
      <TableRow key={r.code} data-testid={`result-${r.code}`}>
        <TableCell className="text-muted-foreground">{r.channel}</TableCell>
        <TableCell className="font-medium whitespace-normal">{r.label}</TableCell>
        <TableCell className="max-w-56 whitespace-normal">
          {editing === r.code || !r.value ? <CriterionInput client={client} c={c} r={r} /> : r.value}
          {!r.value && client.scan?.unknown?.[r.code] && <div className="mt-1 text-xs text-muted-foreground">{client.scan.unknown[r.code]}</div>}
          {r.hint && <div className="mt-1 text-xs text-primary">{r.hint}</div>}
        </TableCell>
        <TableCell>
          <LevelBadge level={r.level} label={r.value && r.level === "Không rõ" ? "Phân loại" : undefined} />
        </TableCell>
        <TableCell className="text-xs text-muted-foreground">
          {r.source === "Thu thập" ? "App tự đo" : r.source === "Chưa có dữ liệu" ? "Chưa có" : r.source}
          {link && (
            <a href={link.href} target="_blank" rel="noreferrer" className="block text-primary underline-offset-2 hover:underline">
              Mở kênh
            </a>
          )}
        </TableCell>
        <TableCell>
          {r.value && (
            <Button size="xs" variant="ghost" onClick={() => setEditing(editing === r.code ? null : r.code)}>
              {editing === r.code ? "Xong" : "Sửa"}
            </Button>
          )}
        </TableCell>
      </TableRow>
    );
  };
  const table = (rows: CriterionResult[]) => (
    <Table>
      <TableHeader>
        <TableRow>
          {["Kênh", "Chỉ số", "Số đọc được", "Mức", "Nguồn", ""].map((h) => (
            <TableHead key={h}>{h}</TableHead>
          ))}
        </TableRow>
      </TableHeader>
      <TableBody>{rows.map(row)}</TableBody>
    </Table>
  );

  return (
    <div className="space-y-4">
      <ScanStatus client={client} />
      {pending && <ConfirmBrand client={client} onWrong={() => go(1)} />}
      <BrandCheckCard client={client} onlyIfNeeded />
      <Panel
        title="Kết quả theo Bộ chuẩn"
        hint={
          known.length > 0 ? (
            <span data-testid="level-counts">
              {count("Yếu")} yếu, {count("Trung bình")} trung bình, {count("Mạnh")} mạnh. Số sale sửa được ưu tiên hơn số Claude đọc.
            </span>
          ) : (
            "Chưa có số liệu. Chờ Claude quét xong, hoặc nhập tay ở mục Chưa rõ."
          )
        }
        action={
          <Button disabled={pending} onClick={() => go(3)} data-testid="to-step-3">
            Sang nhận định
          </Button>
        }
      >
        {known.length > 0 && table(known)}
        {unknown.length > 0 && (
          <details className="rounded-lg border px-3" data-testid="unknown-criteria">
            <summary className="cursor-pointer py-2.5 text-sm font-medium">Chưa rõ {unknown.length} chỉ số, sale tự xem rồi nhập</summary>
            {table(unknown)}
          </details>
        )}
      </Panel>
    </div>
  );
}

function ScanStatus({ client }: { client: Client }) {
  const mine = useClientQueue(client.id);
  const { data: open } = useOpenQueue();
  const [question, setQuestion] = useState("");
  const [busy, setBusy] = useState(false);
  const last = mine.find((r) => r.kind === "scan");
  const questions = mine.filter((r) => r.kind === "question");
  const pos = last ? positionOf(open, last.id) : null;

  const send = async (body: unknown, ok: string) => {
    setBusy(true);
    try {
      await api(`/api/clients/${client.id}/scan`, "POST", body);
      toast.success(ok);
      setQuestion("");
    } catch (e) {
      toast.error((e as Error).message);
    } finally {
      setBusy(false);
    }
  };
  const text = !last
    ? client.scan
      ? "Đã có kết quả quét."
      : "Khách chưa được gửi quét."
    : {
        waiting: `Đang chờ Claude quét${pos ? `, thứ ${pos} trong hàng` : ""}.`,
        running: "Claude đang đọc các kênh của khách.",
        done: `Claude quét xong lúc ${new Date(last.finishedAt ?? last.createdAt).toLocaleString("vi-VN", { dateStyle: "short", timeStyle: "short" })}.`,
        failed: `Không quét được: ${last.note || "không ghi lý do"}.`,
        cancelled: "Yêu cầu quét đã huỷ.",
      }[last.status];

  return (
    <section className="space-y-3 rounded-xl bg-card px-5 py-4 text-sm ring-1 ring-foreground/8" data-testid="scan-progress">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <div className="space-y-1">
          <p className={last?.status === "failed" ? "font-medium text-destructive" : "font-medium"}>{text}</p>
          <RunnerStatus />
        </div>
        {!(last && isOpen(last)) && (
          <Button size="sm" variant="outline" disabled={busy} onClick={() => send({ kind: "scan" }, "Đã gửi Claude quét")} data-testid="rescan">
            {client.scan ? "Quét lại" : "Gửi Claude quét"}
          </Button>
        )}
      </div>
      {last?.agents && <AgentProgress agents={last.agents} />}
      <details>
        <summary className="cursor-pointer text-muted-foreground">Nhờ Claude xem thêm một điều về khách{questions.length ? ` (${questions.length})` : ""}</summary>
        <div className="mt-2 space-y-2">
          {questions.map((q) => (
            <div key={q.id} className="rounded-lg bg-muted/50 p-2">
              <p className="font-medium">{q.question}</p>
              <p className="whitespace-pre-line text-muted-foreground">{q.answer ?? (q.status === "failed" ? `Không trả lời được: ${q.note}` : "Đang chờ")}</p>
            </div>
          ))}
          <Textarea aria-label="Điều cần Claude xem thêm" value={question} onChange={(e) => setQuestion(e.target.value)} placeholder="Vd: Fanpage có đang chạy quảng cáo không?" />
          <Button size="sm" variant="outline" disabled={busy || question.trim().length < 3} onClick={() => send({ kind: "question", question: question.trim() }, "Đã gửi câu hỏi")}>
            Gửi
          </Button>
        </div>
      </details>
    </section>
  );
}

/** Chờ kiểm: sale xem đúng thương hiệu và tích hết các điểm Claude chưa chắc, rồi kết quả mới được dùng. */
function ConfirmBrand({ client, onWrong }: { client: Client; onWrong: () => void }) {
  const { save } = useFieldActions(client.id);
  const scan = client.scan!;
  const items = [...new Set(scan.needsConfirm)];
  const [ticked, setTicked] = useState<string[]>([]);
  const found = scan.channels ?? [];
  const confirm = async () => {
    try {
      // Kênh Claude tìm được và chắc đúng thì điền vào ô link còn trống, để lần quét sau và nút "Mở kênh" dùng.
      const inputs = fillInputs(client.inputs, found, true);
      if (Object.keys(inputs).length > Object.values(client.inputs).filter(Boolean).length) await api(`/api/clients/${client.id}/inputs`, "PUT", inputs);
      await save("business.scanConfirmed", scan.requestId, "Xác nhận đúng thương hiệu");
    } catch (e) {
      toast.error((e as Error).message);
    }
  };
  return (
    <Panel title="Chờ kiểm: có đúng thương hiệu này không?" hint={`Mở nhanh các kênh của ${client.name} và đối chiếu trước khi dùng số.`} className="ring-2 ring-primary" data-testid="confirm-brand">
      {client.place?.address && (
        <p className="text-sm">
          Đối chiếu với: <span className="font-medium">{client.place.name}</span>, {client.place.address}
        </p>
      )}
      <div className="flex flex-wrap gap-2">
        {Object.entries(client.inputs)
          .filter(([k, v]) => v && k !== "taxCode")
          .map(([k, v]) => (
            <a key={k} href={/^https?:/i.test(v!) ? v : `https://${v}`} target="_blank" rel="noreferrer" className="rounded-full border px-3 py-1 text-sm hover:border-primary hover:text-primary">
              {channelLabel(k)} ↗
            </a>
          ))}
      </div>
      {found.length > 0 && (
        <div className="space-y-1.5" data-testid="found-channels">
          <p className="text-sm font-medium">Claude tìm được {found.length} kênh</p>
          <ul className="space-y-1 text-sm">
            {found.map((f) => (
              <li key={f.url}>
                <a href={f.url} target="_blank" rel="noreferrer" className="font-medium text-primary underline-offset-2 hover:underline">
                  {foundLabel(f.channel)} ↗
                </a>
                <span className="text-muted-foreground">
                  {f.sure ? "" : " · chưa chắc đúng khách"}
                  {f.evidence ? ` · ${f.evidence}` : ""}
                </span>
              </li>
            ))}
          </ul>
        </div>
      )}
      {items.length > 0 && (
        <ul className="space-y-2">
          {items.map((x, i) => (
            <li key={x} className="flex items-start gap-2 text-sm">
              <Checkbox id={`cf-${i}`} checked={ticked.includes(x)} onCheckedChange={(v) => setTicked(v ? [...ticked, x] : ticked.filter((t) => t !== x))} />
              <label htmlFor={`cf-${i}`}>{x}</label>
            </li>
          ))}
        </ul>
      )}
      <div className="flex flex-wrap gap-2">
        <Button
          disabled={ticked.length < items.length}
          data-testid="confirm-brand-ok"
          onClick={confirm}
        >
          Đúng thương hiệu, dùng kết quả này
        </Button>
        <Button variant="outline" onClick={onWrong}>
          Sai, sửa link rồi quét lại
        </Button>
      </div>
    </Panel>
  );
}
