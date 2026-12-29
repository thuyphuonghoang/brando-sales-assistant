"use client";
import { useId, useState } from "react";
import { toast } from "sonner";
import type { RunnerCheck } from "@/app/api/runner/check/route";
import { api } from "@/lib/api";
import { runnerSetupPrompt } from "@/lib/runner";
import { canRun } from "@/lib/scan-queue";
import { useNow } from "@/hooks/client-flow";
import { useOpenQueue, useScanConfig } from "@/hooks/scan-queue";
import { useAuth } from "@/components/auth-provider";
import { PageHeader } from "@/components/page-header";
import { Panel } from "@/components/steps/panel";
import { RunnerStatus } from "@/components/steps/runner-status";
import { Button } from "@/components/ui/button";
import { Label } from "@/components/ui/label";
import { Switch } from "@/components/ui/switch";
import { Textarea } from "@/components/ui/textarea";

type Job = Extract<RunnerCheck, { state: "job" }>;
type View = { kind: "none" } | { kind: "rest"; title: string; nextCheckAt: number } | { kind: "job"; job: Job } | { kind: "sent"; title: string; note?: string };

const REST: Record<"idle" | "paused" | "busy", string> = {
  idle: "KHÔNG CÓ VIỆC",
  paused: "ĐANG TẠM DỪNG",
  busy: "KHÔNG CÓ VIỆC (người khác đang làm một yêu cầu)",
};
const clock = (ms: number) => new Date(ms).toLocaleTimeString("vi-VN", { hour: "2-digit", minute: "2-digit" });

/**
 * Trang Claude trên PC công ty dùng: xem Hàng chờ, đọc lệnh, nộp kết quả. Mọi trạng thái đều là chữ để Claude in Chrome
 * đọc được; tên nút và chữ trạng thái phải khớp với runnerSetupPrompt().
 */
export default function RunnerPage() {
  const { user } = useAuth();
  const { data: open } = useOpenQueue();
  const [view, setView] = useState<View>({ kind: "none" });
  const [errors, setErrors] = useState<string[]>([]);
  const [busy, setBusy] = useState(false);
  const now = useNow(5_000);
  if (!user) return null;
  if (!canRun(user)) return <p className="text-sm text-destructive">Chỉ tài khoản người chạy hoặc admin dùng được trang này.</p>;

  const show = (r: RunnerCheck) => {
    if (r.state === "job") setView({ kind: "job", job: r });
    else if (r.state === "done") setView({ kind: "sent", title: "ĐÃ NHẬN KẾT QUẢ", note: r.error });
    else setView({ kind: "rest", title: REST[r.state], nextCheckAt: r.nextCheckAt });
  };
  const check = async () => {
    setBusy(true);
    setErrors([]);
    try {
      show(await api<RunnerCheck>("/api/runner/check", "POST"));
    } catch (e) {
      setErrors([(e as Error).message]);
    } finally {
      setBusy(false);
    }
  };

  /** Trả về lỗi để khung đang nộp tự hiện; các khung khác giữ nguyên chữ đang gõ. */
  const post = async (url: string, body: unknown): Promise<string[]> => {
    setBusy(true);
    setErrors([]);
    try {
      const res = await fetch(url, { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify(body) });
      const data = (await res.json().catch(() => ({}))) as RunnerCheck & { error?: string; errors?: string[] };
      if (!res.ok) return data.errors ?? [data.error ?? `Lỗi ${res.status}`];
      // Nộp xong một agent thì server trả luôn các agent đang và sắp chạy; câu hỏi thêm thì xong luôn.
      show(data.state ? data : { state: "done", clientName: "" });
      return [];
    } catch {
      return ["Mất kết nối, bấm lại sau ít giây"];
    } finally {
      setBusy(false);
    }
  };

  return (
    <div className="mx-auto max-w-4xl space-y-5">
      <PageHeader title="Claude trên PC" description="Trang này để mở sẵn trên PC công ty. Claude xem Hàng chờ 5 phút một lần, làm xong một yêu cầu thì 1 phút sau xem tiếp. Mỗi khách được quét bằng nhiều sub agent, mỗi nền tảng một agent, nhiều agent chạy cùng lúc." />
      <RunnerStatus />

      <Panel
        title={
          <span role="status" data-testid="runner-title">
            {view.kind === "none" && "Chưa xem Hàng chờ"}
            {view.kind === "rest" && view.title}
            {view.kind === "sent" && view.title}
            {view.kind === "job" && `CÓ VIỆC: ${view.job.request.clientName}${view.job.agents ? `. Đang giao ${view.job.agents.length} agent, đã xong ${view.job.finished}/${view.job.total}` : ""}`}
          </span>
        }
        hint={
          view.kind === "none"
            ? `Hàng chờ đang có ${open.length} yêu cầu.`
            : view.kind === "rest"
              ? now < view.nextCheckAt
                ? `Lượt xem tiếp theo lúc ${clock(view.nextCheckAt)}.`
                : "Đã tới giờ xem tiếp."
              : view.kind === "sent"
                ? `${view.note ? `${view.note} ` : ""}Chờ 1 phút rồi bấm Xem Hàng chờ.`
                : view.job.agents
                  ? "Mỗi khung là một sub agent. Các khung đang hiện chạy cùng lúc, agent nào xong thì nộp ở đúng khung đó."
                  : "Trả lời câu hỏi trong Lệnh, rồi ghi câu trả lời vào ô Kết quả."
        }
        action={
          view.kind !== "job" && (
            <Button size="lg" disabled={busy} onClick={check}>
              Xem Hàng chờ
            </Button>
          )
        }
      >
        {errors.length > 0 && (
          <div role="alert" className="rounded-lg bg-destructive/10 p-3 text-sm text-destructive" data-testid="runner-errors">
            <p className="font-semibold">LỖI, sửa rồi nộp lại:</p>
            <ul className="list-disc pl-5">
              {errors.map((e) => (
                <li key={e}>{e}</li>
              ))}
            </ul>
          </div>
        )}
        {view.kind === "job" && !view.job.agents && (
          <JobForm
            key={view.job.request.id}
            prompt={view.job.prompt}
            busy={busy}
            onSubmit={(text) => post(`/api/scan-queue/${view.job.request.id}`, { action: "answer", answer: text, auto: true })}
            onFail={(note) => post(`/api/scan-queue/${view.job.request.id}`, { action: "fail", note, auto: true })}
          />
        )}
      </Panel>

      {view.kind === "job" &&
        view.job.agents?.map((a) => {
          const send = (body: { text: string } | { fail: string }) => post(`/api/scan-queue/${view.job.request.id}/agent`, { agent: a.key, ...body });
          return (
            <Panel key={`${view.job.request.id}-${a.key}`} title={`Agent ${a.label}`} data-testid={`runner-agent-${a.key}`}>
              <JobForm name={a.label} prompt={a.prompt} busy={busy} onSubmit={(text) => send({ text })} onFail={(fail) => send({ fail })} />
            </Panel>
          );
        })}

      <Setup admin={user.role === "admin"} />
    </div>
  );
}

/** Lệnh, ô kết quả và hai nút của một việc. name = tên agent, ghi vào nhãn và nút để Claude không nộp nhầm khung. */
function JobForm(p: { name?: string; prompt: string; busy: boolean; onSubmit: (text: string) => Promise<string[]>; onFail: (reason: string) => Promise<string[]> }) {
  const id = useId();
  const [text, setText] = useState("");
  const [reason, setReason] = useState("");
  const [errors, setErrors] = useState<string[]>([]);
  const of = p.name ? ` ${p.name}` : "";
  return (
    <>
      <section aria-label={`Lệnh${of}`} className="space-y-1.5">
        <h3 className="text-sm font-semibold">Lệnh</h3>
        <pre className="max-h-[28rem] overflow-auto rounded-lg border bg-muted/40 p-4 text-xs leading-relaxed whitespace-pre-wrap" data-testid="runner-prompt">
          {p.prompt}
        </pre>
      </section>
      {errors.length > 0 && (
        <div role="alert" className="rounded-lg bg-destructive/10 p-3 text-sm text-destructive" data-testid="runner-errors">
          <p className="font-semibold">LỖI, sửa rồi nộp lại:</p>
          <ul className="list-disc pl-5">
            {errors.map((e) => (
              <li key={e}>{e}</li>
            ))}
          </ul>
        </div>
      )}
      <div className="space-y-1.5">
        <Label htmlFor={`${id}-result`}>Kết quả{of}</Label>
        <Textarea id={`${id}-result`} className="min-h-40 font-mono text-xs" value={text} onChange={(e) => setText(e.target.value)} />
        <Button disabled={p.busy || text.trim().length < 2} onClick={async () => setErrors(await p.onSubmit(text.trim()))}>
          Nộp kết quả{of}
        </Button>
      </div>
      <div className="space-y-1.5 border-t pt-4">
        <Label htmlFor={`${id}-reason`}>Lý do không quét được{of}</Label>
        <Textarea id={`${id}-reason`} value={reason} onChange={(e) => setReason(e.target.value)} placeholder="Vd: trang không tải, đã thử lại một lần" />
        <Button variant="outline" disabled={p.busy || reason.trim().length < 3} onClick={async () => setErrors(await p.onFail(reason.trim()))}>
          Không quét được{of}
        </Button>
      </div>
    </>
  );
}

function Setup({ admin }: { admin: boolean }) {
  const { runnerPaused, oneByOne } = useScanConfig();
  const [busy, setBusy] = useState(false);
  const [prompt, setPrompt] = useState("");
  const show = () => {
    const p = runnerSetupPrompt(window.location.href.split("?")[0]);
    setPrompt(p);
    navigator.clipboard.writeText(p).then(
      () => toast.success("Đã sao chép lệnh cài đặt"),
      () => toast.warning("Trình duyệt không cho sao chép, chọn chữ trong ô bên dưới rồi sao chép"),
    );
  };
  const toggle = async (body: { runnerPaused: boolean } | { oneByOne: boolean }) => {
    setBusy(true);
    try {
      await api("/api/admin/scan-config", "POST", body);
    } catch (e) {
      toast.error((e as Error).message);
    } finally {
      setBusy(false);
    }
  };
  return (
    <details className="rounded-xl bg-card px-5 ring-1 ring-foreground/8" data-testid="runner-setup">
      <summary className="cursor-pointer py-4 font-medium">Cài đặt trên PC, làm một lần</summary>
      <div className="space-y-4 pb-5 text-sm">
        <ol className="list-decimal space-y-1.5 pl-5">
          <li>Mở Claude Desktop và Chrome trên PC công ty. Chrome đã cài Claude in Chrome, đã đăng nhập app này bằng tài khoản người chạy.</li>
          <li>Khách Team X: gắn kết nối Ahrefs, Semrush (loại chính thức) vào tài khoản Claude này. Chưa gắn thì DR, AS, traffic, backlink để trống cho sale nhập.</li>
          <li>Kiểm tài khoản Claude này đã bật các skill doc-facebook, doc-instagram, doc-tiktok, check-google-thuong-hieu, check-google-maps-thuong-hieu.</li>
          <li>Trong Claude Desktop, bật cài đặt giữ máy luôn thức (Keep computer awake).</li>
          <li>Sao chép lệnh dưới đây, dán vào Claude Desktop để tạo lịch 5 phút.</li>
          <li>Bấm chạy thử một lượt, chọn cho phép luôn ở các câu hỏi quyền. Dòng trạng thái phía trên chuyển xanh là được.</li>
        </ol>
        <Button variant="outline" onClick={show}>Sao chép lệnh cài đặt</Button>
        {prompt && <Textarea readOnly aria-label="Lệnh cài đặt" className="min-h-48 text-xs" value={prompt} />}
        {admin && (
          <div className="flex flex-wrap items-center gap-3 border-t pt-4">
            <Button variant="outline" disabled={busy} onClick={() => toggle({ runnerPaused: !runnerPaused })} data-testid="runner-pause">
              {runnerPaused ? "Cho Claude chạy lại" : "Tạm dừng Claude"}
            </Button>
            <span className="text-muted-foreground">Tạm dừng thì Claude không nhận yêu cầu mới, yêu cầu vẫn nằm trong Hàng chờ.</span>
            <label className="flex w-full items-center gap-3">
              <Switch checked={!oneByOne} disabled={busy} onCheckedChange={(v) => toggle({ oneByOne: !v })} data-testid="runner-parallel" />
              <span>
                Chạy nhiều agent cùng lúc
                <span className="block text-muted-foreground">Facebook, Instagram, TikTok luôn lần lượt. Tắt nếu các agent tranh nhau Chrome trên PC, không phải cài lại lệnh.</span>
              </span>
            </label>
          </div>
        )}
      </div>
    </details>
  );
}
