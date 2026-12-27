// Tiến độ 5 bước của một khách, tính từ hồ sơ. Dùng cho thanh bước và danh sách khách.
import type { StepNo } from "./assistant";
import { scanPending } from "./scan";
import type { Client } from "./types";

export function hasResults(c: Client): boolean {
  return !!c.scan || !!c.place || !!c.website || Object.values(c.business?.criteria ?? {}).some(Boolean);
}

/** Bước đã xong. Quay lại bước trước lúc nào cũng được. */
export function stepsDone(c: Client): Record<StepNo, boolean> {
  return {
    1: Object.values(c.inputs ?? {}).some(Boolean),
    2: hasResults(c) && !scanPending(c),
    3: !!c.business?.goal,
    4: !!c.business?.agreed,
    5: !!c.followUp || ["quoted", "won", "lost"].includes(c.status),
  };
}

/** Bước cần làm tiếp: mở hồ sơ là vào đúng bước này. */
export function currentStep(c: Client): StepNo {
  const d = stepsDone(c);
  if (d[5]) return 5;
  return ([1, 2, 3, 4] as const).find((n) => !d[n]) ?? 5;
}
