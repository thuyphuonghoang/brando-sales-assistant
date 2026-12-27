"use client";
import Link from "next/link";
import { use, useState } from "react";
import { useSearchParams } from "next/navigation";
import { ChevronLeftIcon, ChevronRightIcon } from "lucide-react";
import { STEPS, type StepNo } from "@/lib/assistant";
import { currentStep, stepsDone } from "@/lib/steps";
import { CLIENT_STATUS_LABELS, SERVICE_TEAM_LABELS, type Client } from "@/lib/types";
import { cn } from "@/lib/utils";
import { useClientFlow } from "@/hooks/client-flow";
import { useLocks } from "@/hooks/collab";
import { useDoc } from "@/hooks/firestore";
import { PresenceBar } from "@/components/collab-widgets";
import { AssistantPanel } from "@/components/steps/assistant-panel";
import { ClientInfo } from "@/components/steps/client-info";
import { Panel } from "@/components/steps/panel";
import { StepGoal } from "@/components/steps/step-goal";
import { StepLinks } from "@/components/steps/step-links";
import { StepQuote } from "@/components/steps/step-quote";
import { StepResults } from "@/components/steps/step-results";
import { StepSolution } from "@/components/steps/step-solution";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";

export default function ClientPage({ params }: PageProps<"/clients/[id]">) {
  const { id } = use(params);
  const { data: client, loading, error } = useDoc<Client>(`clients/${id}`);
  if (loading) return <p className="text-sm text-muted-foreground">Đang tải…</p>;
  if (error || !client) {
    return (
      <p className="text-sm text-destructive">
        {error?.includes("permission") ? "Bạn không có quyền xem khách hàng này." : "Không tìm thấy khách hàng."}
      </p>
    );
  }
  return <Workspace client={client} />;
}

/**
 * Màn hình làm việc của một khách: 5 bước nằm trên cùng một trang, chuyển bước là lật sang phần kế bên, không tải trang
 * khác. Cả 5 phần luôn được giữ lại nên lật đi lật lại không mất chữ đang gõ dở.
 */
function Workspace({ client }: { client: Client }) {
  const asked = Number(useSearchParams().get("step"));
  // Chỉ tính bước mở đầu một lần, để màn hình không tự nhảy khi dữ liệu đổi.
  const [initial] = useState(() => currentStep(client));
  const step: StepNo = asked >= 1 && asked <= 5 ? (asked as StepNo) : initial;
  const [from, setFrom] = useState<StepNo | null>(null);
  const flow = useClientFlow(client);
  const locks = useLocks(client.id);
  const done = stepsDone(client);
  const stale: Partial<Record<StepNo, boolean>> = { 4: flow.solutionStale || flow.agreedStale, 5: flow.agreedStale };
  const waitingReview = !!client.scan && !done[2];

  const go = (n: StepNo) => {
    if (n === step) return;
    setFrom(step);
    // Đổi địa chỉ tại chỗ: nút quay lại của trình duyệt vẫn lật về bước trước.
    window.history.pushState(null, "", `?step=${n}`);
    window.scrollTo({ top: 0 });
  };
  const blocked = (
    <Panel title="Kết quả Claude quét đang chờ kiểm" hint="Xác nhận đúng thương hiệu ở Bước 2 rồi làm tiếp." data-testid="blocked-by-review">
      <Button onClick={() => go(2)}>Kiểm ở Bước 2</Button>
    </Panel>
  );
  const pages: Record<StepNo, React.ReactNode> = {
    1: <StepLinks key={JSON.stringify(client.inputs)} client={client} go={go} />,
    2: <StepResults client={client} flow={flow} go={go} />,
    3: waitingReview ? blocked : <StepGoal client={client} flow={flow} locks={locks} go={go} />,
    4: waitingReview ? blocked : <StepSolution client={client} flow={flow} go={go} />,
    // Báo giá đã gửi vẫn theo dõi được kể cả khi khách đang được quét lại.
    5: waitingReview && !client.followUp ? blocked : <StepQuote client={client} flow={flow} go={go} />,
  };

  return (
    <div className="mx-auto max-w-5xl space-y-4 pb-16">
      <div className="flex flex-wrap items-end justify-between gap-3">
        <div>
          <Link href="/clients" className="text-sm text-muted-foreground hover:text-primary">
            ← Khách hàng
          </Link>
          <h1 className="text-2xl font-bold tracking-tight" data-testid="client-name">
            {client.name}
          </h1>
          <div className="mt-1 flex flex-wrap items-center gap-2 text-sm text-muted-foreground">
            <span>{client.industry}</span>
            <Badge variant="outline" data-testid="client-team">{SERVICE_TEAM_LABELS[flow.team]}</Badge>
            <Badge variant="secondary" data-testid="client-status">{CLIENT_STATUS_LABELS[client.status]}</Badge>
          </div>
        </div>
        <div className="flex items-center gap-3">
          <PresenceBar clientId={client.id} />
          <ClientInfo client={client} />
        </div>
      </div>

      <nav aria-label="5 bước tư vấn" className="sticky top-[4.5rem] z-10 overflow-x-auto rounded-xl bg-card p-1.5 shadow-sm ring-1 ring-foreground/8">
        <ol className="flex gap-1">
          {STEPS.map((s) => (
            <li key={s.n} className={cn("sm:flex-1", step === s.n && "flex-1")}>
              <button
                type="button"
                onClick={() => go(s.n)}
                aria-current={step === s.n ? "step" : undefined}
                data-testid={`step-${s.n}`}
                data-done={done[s.n]}
                className={cn("flex h-full w-full items-center gap-2.5 rounded-lg px-3 py-2 text-left text-sm leading-tight transition-colors hover:bg-muted", step === s.n && "bg-accent font-semibold text-accent-foreground")}
              >
                <span
                  className={cn(
                    "flex size-6 shrink-0 items-center justify-center rounded-full border text-xs font-semibold",
                    done[s.n] && "border-transparent bg-brand-navy text-white",
                    step === s.n && "border-transparent bg-primary text-primary-foreground",
                  )}
                >
                  {done[s.n] && step !== s.n ? "✓" : s.n}
                </span>
                {/* Màn hình hẹp chỉ hiện tên bước đang mở, bước khác còn số. */}
                <span className={cn(step !== s.n && "max-lg:sr-only")}>
                  {s.label}
                  {stale[s.n] && <span className="block text-xs font-normal text-primary">Cần xem lại</span>}
                </span>
              </button>
            </li>
          ))}
        </ol>
      </nav>

      <div className="-mx-1 overflow-x-clip px-1 py-0.5">
        {STEPS.map((s) => (
          <section
            key={s.n}
            hidden={step !== s.n}
            aria-label={`Bước ${s.n}: ${s.label}`}
            data-testid={`page-${s.n}`}
            className={cn("motion-safe:duration-300", from !== null && ["motion-safe:animate-in motion-safe:fade-in-0", from < s.n ? "motion-safe:slide-in-from-right-24" : "motion-safe:slide-in-from-left-24"])}
          >
            {pages[s.n]}
          </section>
        ))}
      </div>

      <div className="flex justify-between gap-2 pr-32 xl:pr-0">
        {step > 1 ? (
          <Button variant="ghost" onClick={() => go((step - 1) as StepNo)} data-testid="prev-step">
            <ChevronLeftIcon /> {STEPS[step - 2].label}
          </Button>
        ) : (
          <span />
        )}
        {step < 5 && (
          <Button variant="ghost" onClick={() => go((step + 1) as StepNo)} data-testid="next-step">
            {STEPS.find((s) => s.n === step + 1)?.label} <ChevronRightIcon />
          </Button>
        )}
      </div>

      <AssistantPanel clientId={client.id} step={step} />
    </div>
  );
}
