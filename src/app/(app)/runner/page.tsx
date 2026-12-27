"use client";
import { useState } from "react";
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
import { Textarea } from "@/components/ui/textarea";

type Job = Extract<RunnerCheck, { state: "job" }>;
type View = { kind: "none" } | { kind: "rest"; title: string; nextCheckAt: number } | { kind: "job"; job: Job } | { kind: "sent"; title: string };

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
  const [text, setText] = useState("");
  const [reason, setReason] = useState("");
  const [errors, setErrors] = useState<string[]>([]);
  const [busy, setBusy] = useState(false);
  const now = useNow(5_000);
  if (!user) return null;
  if (!canRun(user)) return <p className="text-sm text-destructive">Chỉ tài khoản người chạy hoặc admin dùng được trang này.</p>;

  const check = async () => {
    setBusy(true);
    setErrors([]);
    try {
      const r = await api<RunnerCheck>("/api/runner/check", "POST");
      if (r.state === "job") setView({ kind: "job", job: r });
      else setView({ kind: "rest", title: REST[r.state], nextCheckAt: r.nextCheckAt });
    } catch (e) {
      setErrors([(e as Error).message]);
    } finally {
      setBusy(false);
    }
  };

  const finish = (title: string) => {
    setView({ kind: "sent", title });
    setText("");
    setReason("");
  };
  const post = async (url: string, body: unknown, done: string) => {
    setBusy(true);
    setErrors([]);
    try {
      const res = await fetch(url, { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify(body) });
      const data = (await res.json().catch(() => ({}))) as { error?: string; errors?: string[] };
      if (res.ok) finish(done);
      else setErrors(data.errors ?? [data.error ?? `Lỗi ${res.status}`]);
    } catch {
      setErrors(["Mất kết nối, bấm lại sau ít giây"]);
    } finally {
      setBusy(false);
    }
  };
  const submit = (job: Job) =>
    job.request.kind === "scan"
      ? post(`/api/scan-queue/${job.request.id}/result`, { text, auto: true }, "ĐÃ NHẬN KẾT QUẢ")
      : post(`/api/scan-queue/${job.request.id}`, { action: "answer", answer: text.trim(), auto: true }, "ĐÃ NHẬN KẾT QUẢ");

  return (
    <div className="mx-auto max-w-4xl space-y-5">
      <PageHeader title="Claude trên PC" description="Trang này để mở sẵn trên PC công ty. Claude xem Hàng chờ 5 phút một lần, làm xong một yêu cầu thì 1 phút sau xem tiếp." />
      <RunnerStatus />

      <Panel
        title={
          <span role="status" data-testid="runner-title">
            {view.kind === "none" && "Chưa xem Hàng chờ"}
            {view.kind === "rest" && view.title}
            {view.kind === "sent" && view.title}
            {view.kind === "job" && `CÓ VIỆC: ${view.job.request.clientName}`}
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
                ? "Chờ 1 phút rồi bấm Xem Hàng chờ."
                : view.job.request.kind === "scan"
                  ? "Làm theo Lệnh, rồi dán khối JSON vào ô Kết quả."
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
        {view.kind === "job" && (
          <>
            <section aria-label="Lệnh" className="space-y-1.5">
              <h3 className="text-sm font-semibold">Lệnh</h3>
              <pre className="max-h-[28rem] overflow-auto rounded-lg border bg-muted/40 p-4 text-xs leading-relaxed whitespace-pre-wrap" data-testid="runner-prompt">
                {view.job.prompt}
              </pre>
            </section>
            <div className="space-y-1.5">
              <Label htmlFor="runner-result">Kết quả</Label>
              <Textarea id="runner-result" className="min-h-40 font-mono text-xs" value={text} onChange={(e) => setText(e.target.value)} />
              <Button disabled={busy || text.trim().length < 2} onClick={() => submit(view.job)}>
                Nộp kết quả
              </Button>
            </div>
            <div className="space-y-1.5 border-t pt-4">
              <Label htmlFor="runner-reason">Lý do không quét được</Label>
              <Textarea id="runner-reason" value={reason} onChange={(e) => setReason(e.target.value)} placeholder="Vd: Facebook đòi xác minh, đã dừng" />
              <Button variant="outline" disabled={busy || reason.trim().length < 3} onClick={() => post(`/api/scan-queue/${view.job.request.id}`, { action: "fail", note: reason.trim(), auto: true }, "ĐÃ GHI LÝ DO")}>
                Không quét được
              </Button>
            </div>
          </>
        )}
      </Panel>

      <Setup admin={user.role === "admin"} />
    </div>
  );
}

function Setup({ admin }: { admin: boolean }) {
  const { runnerPaused } = useScanConfig();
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
  const toggle = async () => {
    setBusy(true);
    try {
      await api("/api/admin/scan-config", "POST", { runnerPaused: !runnerPaused });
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
          <li>Trong Claude Desktop, bật cài đặt giữ máy luôn thức (Keep computer awake).</li>
          <li>Sao chép lệnh dưới đây, dán vào Claude Desktop để tạo lịch 5 phút.</li>
          <li>Bấm chạy thử một lượt, chọn cho phép luôn ở các câu hỏi quyền. Dòng trạng thái phía trên chuyển xanh là được.</li>
        </ol>
        <Button variant="outline" onClick={show}>Sao chép lệnh cài đặt</Button>
        {prompt && <Textarea readOnly aria-label="Lệnh cài đặt" className="min-h-48 text-xs" value={prompt} />}
        {admin && (
          <div className="flex flex-wrap items-center gap-3 border-t pt-4">
            <Button variant="outline" disabled={busy} onClick={toggle} data-testid="runner-pause">
              {runnerPaused ? "Cho Claude chạy lại" : "Tạm dừng Claude"}
            </Button>
            <span className="text-muted-foreground">Tạm dừng thì Claude không nhận yêu cầu mới, yêu cầu vẫn nằm trong Hàng chờ.</span>
          </div>
        )}
      </div>
    </details>
  );
}
