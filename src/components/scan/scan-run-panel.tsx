"use client";
import { useState } from "react";
import { toast } from "sonner";
import { laneOf } from "@/lib/scan-scope";
import type { ScanRequest } from "@/lib/types";
import { Button } from "@/components/ui/button";
import { Textarea } from "@/components/ui/textarea";

type Check = { errors?: string[]; warnings?: string[]; values?: number; unknown?: number; saved?: boolean };

async function post(url: string, body: unknown): Promise<{ ok: boolean; data: Check & { error?: string } }> {
  const res = await fetch(url, { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify(body) });
  const data = await res.json().catch(() => ({}));
  return { ok: res.ok, data };
}

/** Người chạy: sao chép lệnh cho Claude in Chrome, dán khối kết quả, kiểm khuôn rồi lưu. */
export function ScanRunPanel({ r }: { r: ScanRequest }) {
  const auto = laneOf(r) === "auto";
  const [prompt, setPrompt] = useState<string | null>(null);
  const [text, setText] = useState("");
  const [check, setCheck] = useState<Check | null>(null);
  const [busy, setBusy] = useState(false);

  const copy = async () => {
    setBusy(true);
    try {
      const res = await fetch(`/api/scan-queue/${r.id}/prompt`);
      const data = await res.json();
      if (!res.ok) throw new Error(data.error || `Lỗi ${res.status}`);
      setPrompt(data.prompt);
      await navigator.clipboard.writeText(data.prompt).then(
        () => toast.success("Đã sao chép lệnh. Dán vào Claude in Chrome trên PC văn phòng."),
        () => toast.warning("Trình duyệt không cho sao chép tự động. Chọn hết chữ trong ô lệnh rồi sao chép."),
      );
    } catch (e) {
      toast.error((e as Error).message);
    } finally {
      setBusy(false);
    }
  };

  const send = async (save: boolean) => {
    setBusy(true);
    const { ok, data } = await post(`/api/scan-queue/${r.id}/result`, { text, save });
    setBusy(false);
    if (!ok) {
      setCheck({ errors: data.errors ?? [data.error ?? "Không lưu được"] });
      return;
    }
    setCheck(data);
    if (data.saved) {
      toast.success(`Đã lưu ${data.values} chỉ số cho ${r.clientName}. ${auto ? "Kết quả đang chờ sale kiểm." : "Yêu cầu đã xong."}`);
      setText("");
    }
  };

  return (
    <div className="space-y-3 rounded-lg border bg-muted/30 p-3 text-sm" data-testid="scan-run">
      <div className="flex flex-wrap items-center gap-2">
        <Button size="sm" onClick={copy} disabled={busy} data-testid="copy-prompt">
          Sao chép lệnh cho Claude
        </Button>
        <span className="text-xs text-muted-foreground">
          {auto
            ? "Tác vụ trên PC làm theo lệnh này, dán khối JSON vào ô dưới rồi lưu. Sale kiểm số sau."
            : "Dán lệnh vào Claude in Chrome, chờ Claude trả khối JSON, kiểm các số rồi dán vào ô dưới."}
        </span>
      </div>
      {prompt && (
        <details>
          <summary className="cursor-pointer text-xs text-muted-foreground">Xem lệnh</summary>
          <Textarea readOnly value={prompt} className="mt-1 max-h-64 font-mono text-xs" data-testid="prompt-text" />
        </details>
      )}
      <Textarea
        value={text}
        onChange={(e) => {
          setText(e.target.value);
          setCheck(null);
        }}
        placeholder="Dán khối kết quả Claude trả về (bắt đầu bằng { và kết thúc bằng })"
        className="min-h-32 font-mono text-xs"
        data-testid="result-input"
      />
      <div className="flex flex-wrap gap-2">
        <Button size="sm" variant="outline" disabled={busy || !text.trim()} onClick={() => send(false)} data-testid="check-result">
          Kiểm khối kết quả
        </Button>
        <Button size="sm" disabled={busy || !text.trim() || !!check?.errors} onClick={() => send(true)} data-testid="save-result">
          Lưu kết quả
        </Button>
      </div>
      {check?.errors && (
        <ul className="list-disc space-y-1 pl-5 text-destructive" data-testid="result-errors">
          {check.errors.map((e) => (
            <li key={e}>{e}</li>
          ))}
        </ul>
      )}
      {check && !check.errors && (
        <div className="space-y-1" data-testid="result-check">
          <p>
            Đúng khuôn: {check.values} chỉ số đọc được, {check.unknown} mục không rõ.
          </p>
          {!!check.warnings?.length && (
            <ul className="list-disc space-y-1 pl-5 text-amber-700 dark:text-amber-400">
              {check.warnings.map((w) => (
                <li key={w}>{w}</li>
              ))}
            </ul>
          )}
        </div>
      )}
    </div>
  );
}
