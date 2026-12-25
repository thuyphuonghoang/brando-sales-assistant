"use client";
import { useState } from "react";
import { toast } from "sonner";
import { api } from "@/lib/api";
import { SCAN_PLATFORMS } from "@/lib/scan";
import { useScanConfig } from "@/hooks/scan-queue";
import { Button } from "@/components/ui/button";
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card";
import { Input } from "@/components/ui/input";
import { Switch } from "@/components/ui/switch";

const label = (k: string) => SCAN_PLATFORMS.find((p) => p.key === k)?.label ?? k;

/** Trang Hàng chờ, phần của người chạy: báo admin sắp chạm giới hạn hoặc báo rủi ro (tạm ngừng nền tảng bị chặn). */
export function ScanAlertCard() {
  const { pausedPlatforms } = useScanConfig();
  const [platform, setPlatform] = useState("");
  const [note, setNote] = useState("");
  const [busy, setBusy] = useState(false);

  const send = async (kind: "limit" | "risk") => {
    setBusy(true);
    try {
      const r = await api<{ paused: boolean; mailed: number }>("/api/scan-queue/alert", "POST", {
        kind,
        ...(kind === "risk" && platform ? { platform } : {}),
        note,
      });
      toast.success(
        `${r.paused ? `Đã tạm ngừng ${label(platform)}. ` : ""}${r.mailed ? `Đã gửi email cho ${r.mailed} admin.` : "Chưa có admin nào để nhận email."}`,
      );
      setNote("");
      setPlatform("");
    } catch (e) {
      toast.error((e as Error).message);
    } finally {
      setBusy(false);
    }
  };

  return (
    <Card data-testid="scan-alerts">
      <CardHeader>
        <CardTitle>Báo cho quản trị</CardTitle>
        <CardDescription>
          Gặp CAPTCHA, đòi xác minh, bị đăng xuất hoặc cảnh báo hành vi tự động: dừng nền tảng đó, chọn nó dưới đây rồi bấm Báo rủi ro. Nền tảng sẽ tạm ngừng cho
          mọi yêu cầu sau tới khi admin bật lại.
        </CardDescription>
      </CardHeader>
      <CardContent className="space-y-3 text-sm">
        {pausedPlatforms.length > 0 && (
          <p className="text-destructive" data-testid="paused-platforms">
            Đang tạm ngừng: {pausedPlatforms.map(label).join(", ")}
          </p>
        )}
        <div className="grid gap-2 sm:grid-cols-[14rem_1fr]">
          <select
            className="h-8 rounded-lg border border-input bg-card px-2 text-sm"
            aria-label="Nền tảng gặp rủi ro"
            value={platform}
            onChange={(e) => setPlatform(e.target.value)}
          >
            <option value="">Nền tảng (nếu có)</option>
            {SCAN_PLATFORMS.map((p) => (
              <option key={p.key} value={p.key}>
                {p.label}
              </option>
            ))}
          </select>
          <Input value={note} onChange={(e) => setNote(e.target.value)} placeholder="Ghi nguyên văn thông báo nền tảng hiện ra" />
        </div>
        <div className="flex flex-wrap gap-2">
          <Button size="sm" variant="outline" disabled={busy} onClick={() => send("limit")} data-testid="alert-limit">
            Báo sắp chạm giới hạn
          </Button>
          <Button size="sm" variant="destructive" disabled={busy || (!platform && !note.trim())} onClick={() => send("risk")} data-testid="alert-risk">
            Báo rủi ro
          </Button>
        </div>
      </CardContent>
    </Card>
  );
}

/** Trang Quản trị: bật lại hoặc tạm ngừng từng nền tảng trong mẫu lệnh quét. */
export function ScanPlatformsCard() {
  const { pausedPlatforms } = useScanConfig();
  const set = async (platform: string, paused: boolean) => {
    try {
      await api("/api/admin/scan-config", "POST", { platform, paused });
      toast.success(`${paused ? "Đã tạm ngừng" : "Đã bật lại"} ${label(platform)}`);
    } catch (e) {
      toast.error((e as Error).message);
    }
  };
  return (
    <Card data-testid="scan-platforms">
      <CardHeader>
        <CardTitle>Nền tảng quét</CardTitle>
        <CardDescription>
          Nền tảng tắt thì mẫu lệnh dặn Claude không mở và ghi các chỉ số của kênh đó là không rõ. Người chạy báo rủi ro thì nền tảng tự tắt; kiểm tài khoản quét trên
          PC trước khi bật lại.
        </CardDescription>
      </CardHeader>
      <CardContent className="grid gap-2 text-sm sm:grid-cols-2">
        {SCAN_PLATFORMS.map((p) => (
          <label key={p.key} className="flex items-center justify-between gap-3 rounded-lg border px-3 py-2">
            <span>{p.label}</span>
            <Switch checked={!pausedPlatforms.includes(p.key)} aria-label={`Quét ${p.label}`} onCheckedChange={(v) => set(p.key, !v)} />
          </label>
        ))}
      </CardContent>
    </Card>
  );
}
