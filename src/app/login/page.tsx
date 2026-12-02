"use client";
import { Suspense, useState } from "react";
import { useRouter, useSearchParams } from "next/navigation";
import { usingEmulators } from "@/lib/firebase/client";
import { useAuth } from "@/components/auth-provider";
import { BrandLogo } from "@/components/brand-logo";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";

export default function LoginPage() {
  return (
    <Suspense>
      <LoginForm />
    </Suspense>
  );
}

function LoginForm() {
  const { signInWithGoogle, signInEmulator } = useAuth();
  const router = useRouter();
  const next = useSearchParams().get("next") || "/clients";
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const [email, setEmail] = useState("sales1@brando.vn");
  const [name, setName] = useState("Sales Một");

  const run = async (fn: () => Promise<void>) => {
    setBusy(true);
    setError(null);
    try {
      await fn();
      router.replace(next);
      router.refresh();
    } catch (e) {
      const msg = (e as Error).message;
      setError(msg.includes("popup-closed") ? "Bạn đã đóng cửa sổ đăng nhập" : msg);
    } finally {
      setBusy(false);
    }
  };

  return (
    <main className="grid flex-1 lg:grid-cols-[1.1fr_1fr]">
      <section className="brand-hero relative hidden flex-col justify-between overflow-hidden p-12 text-white lg:flex">
        <BrandLogo className="text-3xl" />
        <div className="max-w-lg space-y-5">
          <div className="brand-gradient h-1 w-14 rounded-full" />
          <h1 className="text-4xl leading-tight font-bold">
            Trợ lý bán hàng cho đội <span className="brand-text">BRANDO</span>
          </h1>
          <p className="text-lg text-white/75">
            Research khách hàng, nhận định hiện diện trực tuyến và lên báo giá trong vài phút, cùng làm việc theo thời gian thực.
          </p>
        </div>
        <p className="text-sm text-white/50">© BRANDO Agency · Công cụ nội bộ</p>
        <div className="brand-gradient pointer-events-none absolute -right-24 -bottom-24 size-72 rounded-full opacity-20 blur-3xl" />
      </section>

      <section className="flex items-center justify-center bg-brand-cream p-6">
        <div className="w-full max-w-sm space-y-6">
          <div className="space-y-2 text-center lg:text-left">
            <BrandLogo className="text-2xl lg:hidden" suffix="Sales" />
            <h2 className="text-2xl font-bold tracking-tight">Đăng nhập</h2>
            <p className="text-sm text-muted-foreground">
              Dùng tài khoản Google bất kỳ. Tài khoản mới cần được admin BRANDO duyệt trước khi sử dụng.
            </p>
          </div>
          <Button className="h-11 w-full text-base" size="lg" disabled={busy} onClick={() => run(signInWithGoogle)}>
            <GoogleIcon />
            Đăng nhập với Google
          </Button>
          {error && (
            <p role="alert" className="rounded-lg bg-destructive/10 px-3 py-2 text-sm text-destructive" data-testid="login-error">
              {error}
            </p>
          )}
          {usingEmulators && (
            <div className="space-y-2 rounded-xl border border-dashed bg-card p-4">
              <p className="text-xs font-medium text-muted-foreground">Đăng nhập thử (chỉ khi chạy emulator)</p>
              <Label htmlFor="emu-email">Email</Label>
              <Input id="emu-email" value={email} onChange={(e) => setEmail(e.target.value)} />
              <Label htmlFor="emu-name">Tên hiển thị</Label>
              <Input id="emu-name" value={name} onChange={(e) => setName(e.target.value)} />
              <Button variant="outline" className="w-full" disabled={busy} onClick={() => run(() => signInEmulator(email, name))}>
                Đăng nhập thử
              </Button>
            </div>
          )}
        </div>
      </section>
    </main>
  );
}

function GoogleIcon() {
  return (
    <svg viewBox="0 0 24 24" aria-hidden className="size-5 rounded-full bg-white p-0.5">
      <path fill="#4285F4" d="M22.6 12.2c0-.8-.1-1.5-.2-2.2H12v4.2h5.9a5 5 0 0 1-2.2 3.3v2.7h3.6c2.1-1.9 3.3-4.8 3.3-8Z" />
      <path fill="#34A853" d="M12 23c3 0 5.5-1 7.3-2.7l-3.6-2.8c-1 .7-2.2 1-3.7 1-2.9 0-5.3-1.9-6.2-4.5H2.1v2.8A11 11 0 0 0 12 23Z" />
      <path fill="#FBBC05" d="M5.8 14c-.2-.7-.4-1.3-.4-2s.1-1.4.4-2V7.2H2.1a11 11 0 0 0 0 9.7L5.8 14Z" />
      <path fill="#EA4335" d="M12 5.4c1.6 0 3.1.6 4.2 1.7l3.2-3.2A11 11 0 0 0 2.1 7.2L5.8 10c.9-2.6 3.3-4.6 6.2-4.6Z" />
    </svg>
  );
}
