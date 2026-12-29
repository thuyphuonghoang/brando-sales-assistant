"use client";
import { useEffect, useRef, useState } from "react";
import { MessageCircleQuestionIcon, XIcon } from "lucide-react";
import { api } from "@/lib/api";
import { STEPS, SUGGESTED, type StepNo } from "@/lib/assistant";
import { Button } from "@/components/ui/button";
import { Textarea } from "@/components/ui/textarea";

interface Turn {
  q: string;
  a?: string;
  error?: string;
}

/** Trợ lý ở bên phải, dùng được ở cả 5 bước và biết sale đang ở bước nào. Chỉ trả lời, không sửa hồ sơ. */
export function AssistantPanel({ clientId, step }: { clientId: string; step: StepNo }) {
  const [open, setOpen] = useState(false);
  const [turns, setTurns] = useState<Turn[]>([]);
  const [text, setText] = useState("");
  const [busy, setBusy] = useState(false);
  const end = useRef<HTMLDivElement>(null);
  useEffect(() => {
    end.current?.scrollIntoView({ block: "nearest" });
  }, [turns, open]);

  const ask = async (q: string) => {
    const question = q.trim();
    if (question.length < 2 || busy) return;
    const history = turns.filter((t) => t.a).slice(-3).map((t) => ({ q: t.q, a: t.a!.slice(0, 2000) }));
    setTurns((t) => [...t, { q: question }]);
    setText("");
    setBusy(true);
    let result: Partial<Turn>;
    try {
      result = { a: (await api<{ answer: string }>(`/api/clients/${clientId}/assistant`, "POST", { step, question, history })).answer };
    } catch (e) {
      result = { error: (e as Error).message };
    }
    setTurns((t) => t.map((x, i) => (i === t.length - 1 ? { ...x, ...result } : x)));
    setBusy(false);
  };

  if (!open) {
    return (
      <Button className="fixed right-4 bottom-4 z-30 shadow-lg" size="lg" onClick={() => setOpen(true)} data-testid="assistant-open">
        <MessageCircleQuestionIcon /> Hỏi trợ lý
      </Button>
    );
  }
  return (
    <aside className="fixed inset-y-0 right-0 z-30 flex w-full max-w-sm flex-col border-l bg-card shadow-2xl" aria-label="Trợ lý" data-testid="assistant">
      <div className="flex items-start justify-between gap-2 border-b p-4">
        <div>
          <h2 className="font-semibold">Trợ lý</h2>
          <p className="text-xs text-muted-foreground">
            Bước {step}: {STEPS[step - 1].label}. Trả lời theo Bộ chuẩn và cẩm nang bán hàng.
          </p>
        </div>
        <Button size="icon-sm" variant="ghost" aria-label="Đóng trợ lý" onClick={() => setOpen(false)}>
          <XIcon />
        </Button>
      </div>
      <div className="flex-1 space-y-4 overflow-y-auto p-4 text-sm" aria-live="polite">
        {turns.map((t, i) => (
          <div key={i} className="space-y-2">
            <p className="ml-8 rounded-lg bg-secondary px-3 py-2 text-secondary-foreground">{t.q}</p>
            {t.a && <p className="leading-relaxed whitespace-pre-line" data-testid="assistant-answer">{t.a}</p>}
            {t.error && <p className="text-destructive" role="alert">{t.error}</p>}
            {!t.a && !t.error && <p className="text-muted-foreground">Đang trả lời…</p>}
          </div>
        ))}
        <div className="space-y-2">
          {SUGGESTED[step].map((s) => (
            <button key={s} type="button" disabled={busy} onClick={() => ask(s)} className="block w-full rounded-lg border px-3 py-2 text-left hover:border-primary disabled:opacity-50">
              {s}
            </button>
          ))}
        </div>
        <div ref={end} />
      </div>
      <form
        className="space-y-2 border-t p-4"
        onSubmit={(e) => {
          e.preventDefault();
          void ask(text);
        }}
      >
        <Textarea
          aria-label="Câu hỏi cho trợ lý"
          rows={2}
          maxLength={600}
          value={text}
          placeholder="Hỏi về tiêu chí, case, gói…"
          onChange={(e) => setText(e.target.value)}
          onKeyDown={(e) => {
            if (e.key === "Enter" && !e.shiftKey && !e.nativeEvent.isComposing) {
              e.preventDefault();
              void ask(text);
            }
          }}
        />
        <div className="flex items-center justify-between gap-2">
          <p className="text-xs text-muted-foreground">Không ghi tên hay số điện thoại khách.</p>
          <Button size="sm" type="submit" disabled={busy || text.trim().length < 2}>Gửi</Button>
        </div>
      </form>
    </aside>
  );
}
