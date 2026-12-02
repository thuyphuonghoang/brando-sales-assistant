import { cn } from "@/lib/utils";

/** Logo chữ BRANDO theo màu thương hiệu (cam chuyển sắc). */
export function BrandLogo({ className, suffix }: { className?: string; suffix?: string }) {
  return (
    <span className={cn("inline-flex items-baseline gap-1.5 font-bold tracking-tight", className)}>
      <span className="brand-text text-[1.35em] leading-none lowercase">brando</span>
      {suffix && <span className="text-[0.8em] font-medium tracking-wide opacity-80">{suffix}</span>}
    </span>
  );
}
