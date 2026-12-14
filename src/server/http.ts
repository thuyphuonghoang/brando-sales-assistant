import "server-only";
import { NextResponse } from "next/server";
import { ZodError } from "zod";
import { HttpError } from "./auth";
import { PricingError } from "@/lib/pricing";
import { ConfigError } from "./google";

/** Bọc route handler: chuyển lỗi thành JSON { error } với mã HTTP phù hợp. */
export function handle<A extends unknown[]>(fn: (...args: A) => Promise<unknown>) {
  return async (...args: A) => {
    try {
      const out = await fn(...args);
      return out instanceof Response ? out : NextResponse.json(out ?? { ok: true });
    } catch (e) {
      if (e instanceof HttpError) return NextResponse.json({ error: e.message }, { status: e.status });
      if (e instanceof ConfigError) return NextResponse.json({ error: e.message }, { status: 503 });
      if (e instanceof PricingError) return NextResponse.json({ error: e.message }, { status: 400 });
      if (e instanceof ZodError) {
        return NextResponse.json({ error: "Dữ liệu không hợp lệ", issues: e.issues }, { status: 400 });
      }
      console.error(e);
      // App nội bộ: kèm lý do ngắn để sales chụp màn hình gửi admin là biết lỗi ở đâu.
      const why = ((e as Error)?.message ?? "").replace(/\s+/g, " ").slice(0, 160);
      return NextResponse.json({ error: `Lỗi máy chủ, vui lòng thử lại${why ? ` (${why})` : ""}` }, { status: 500 });
    }
  };
}
