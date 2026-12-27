import { cn } from "@/lib/utils";

/** Khối nội dung của một bước: tiêu đề, một dòng hướng dẫn, nội dung. */
export function Panel({ title, hint, action, children, className, ...rest }: { title: React.ReactNode; hint?: React.ReactNode; action?: React.ReactNode } & Omit<React.ComponentProps<"section">, "title">) {
  return (
    <section className={cn("space-y-4 rounded-xl bg-card p-5 ring-1 ring-foreground/8", className)} {...rest}>
      <div className="flex flex-wrap items-start justify-between gap-x-4 gap-y-2">
        <div className="min-w-60 flex-1">
          <h2 className="text-lg font-semibold">{title}</h2>
          {hint && <p className="text-sm text-muted-foreground">{hint}</p>}
        </div>
        {action}
      </div>
      {children}
    </section>
  );
}

/** Nhãn nhắc khi số liệu, mục tiêu hoặc case đã đổi sau lúc sale lưu phần này. */
export function ReviewNotice({ children }: { children: React.ReactNode }) {
  return (
    <div role="status" className="flex flex-wrap items-center gap-2 rounded-lg bg-secondary px-3 py-2 text-sm text-secondary-foreground" data-testid="needs-review">
      <span className="font-semibold">Cần xem lại.</span>
      {children}
    </div>
  );
}
