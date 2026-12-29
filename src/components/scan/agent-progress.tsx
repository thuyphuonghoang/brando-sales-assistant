import { agentLabel } from "@/lib/scan-agents";
import type { ScanAgent, ScanAgentState } from "@/lib/types";
import { cn } from "@/lib/utils";

const STATE: Record<ScanAgentState, { text: string; dot: string }> = {
  waiting: { text: "Chờ", dot: "bg-muted-foreground/30" },
  running: { text: "Đang làm", dot: "bg-primary animate-pulse" },
  done: { text: "Xong", dot: "bg-[var(--brand-navy)]" },
  failed: { text: "Không đọc được", dot: "bg-destructive" },
  skipped: { text: "Bỏ qua", dot: "bg-muted-foreground/30" },
};

/** Tiến độ từng sub agent của một lượt quét: tìm kênh, từng nền tảng, tổng hợp. */
export function AgentProgress({ agents }: { agents: ScanAgent[] }) {
  return (
    <ol className="grid gap-x-6 gap-y-1.5 sm:grid-cols-2" aria-label="Tiến độ từng agent" data-testid="agent-progress">
      {agents.map((a) => (
        <li key={a.key} className="flex items-baseline gap-2" data-testid={`agent-${a.key}`} data-state={a.state}>
          <span className={cn("size-2 shrink-0 rounded-full", STATE[a.state].dot)} aria-hidden />
          <span className="font-medium">{agentLabel(a.key)}</span>
          <span className="min-w-0 text-xs text-muted-foreground">{[STATE[a.state].text, a.info, a.note].filter(Boolean).join(" · ")}</span>
        </li>
      ))}
    </ol>
  );
}
