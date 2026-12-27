import { describe, expect, it } from "vitest";
import { canCancel, canMove, canRun, inLane, positionOf, queueOrder } from "@/lib/scan-queue";

const r = (id: string, status: "waiting" | "running" | "review" | "done" | "failed" | "cancelled", createdAt: number) => ({ id, status, createdAt });

describe("hàng chờ quét", () => {
  const rs = [r("c", "waiting", 30), r("a", "waiting", 10), r("done", "done", 1), r("b", "running", 20)];

  it("đang quét lên đầu, sau đó theo thời gian gửi, bỏ yêu cầu đã đóng", () => {
    expect(queueOrder(rs).map((x) => x.id)).toEqual(["b", "a", "c"]);
  });
  it("số thứ tự tính từ 1, yêu cầu đã đóng không có số", () => {
    expect(positionOf(rs, "b")).toBe(1);
    expect(positionOf(rs, "c")).toBe(3);
    expect(positionOf(rs, "done")).toBeNull();
  });
  it("chỉ người chạy cố định hoặc admin chạy được", () => {
    expect(canRun({ role: "sales" })).toBe(false);
    expect(canRun({ role: "lead" })).toBe(false);
    expect(canRun({ role: "sales", runner: true })).toBe(true);
    expect(canRun({ role: "admin" })).toBe(true);
  });
  it("người gửi hoặc admin huỷ được yêu cầu còn chờ", () => {
    expect(canCancel({ uid: "u1", role: "sales" }, { requestedBy: "u1", status: "waiting" })).toBe(true);
    expect(canCancel({ uid: "u2", role: "sales" }, { requestedBy: "u1", status: "waiting" })).toBe(false);
    expect(canCancel({ uid: "u2", role: "admin" }, { requestedBy: "u1", status: "waiting" })).toBe(true);
    expect(canCancel({ uid: "u1", role: "sales" }, { requestedBy: "u1", status: "running" })).toBe(false);
  });
  it("chuyển trạng thái hợp lệ", () => {
    expect(canMove("waiting", "running")).toBe(true);
    expect(canMove("running", "done")).toBe(true);
    expect(canMove("failed", "waiting")).toBe(true);
    expect(canMove("done", "running")).toBe(false);
    expect(canMove("waiting", "done")).toBe(false);
  });
});

describe("hai hàng riêng", () => {
  it("yêu cầu website vào hàng tự quét, yêu cầu cũ và câu hỏi vào hàng người chạy", () => {
    const rs = [{ id: "w", scope: "web" as const }, { id: "o", scope: "other" as const }, { id: "old" }];
    expect(inLane(rs, "auto").map((x) => x.id)).toEqual(["w"]);
    expect(inLane(rs, "runner").map((x) => x.id)).toEqual(["o", "old"]);
  });
  it("chờ kiểm chỉ sang xong hoặc không quét được, không còn trong hàng", () => {
    expect(canMove("running", "review")).toBe(true);
    expect(canMove("review", "done")).toBe(true);
    expect(canMove("review", "failed")).toBe(true);
    expect(canMove("review", "waiting")).toBe(false);
    expect(queueOrder([r("x", "review", 1)])).toEqual([]);
  });
});
