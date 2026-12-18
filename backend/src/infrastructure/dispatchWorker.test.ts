import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { startDispatchWorker } from "./dispatchWorker";

const log = () => ({ info: vi.fn(), error: vi.fn() });

describe("startDispatchWorker", () => {
  beforeEach(() => vi.useFakeTimers());
  afterEach(() => vi.useRealTimers());

  it("runs the tick on the interval and stops when asked", async () => {
    const tick = vi.fn().mockResolvedValue(0);
    const stop = startDispatchWorker(tick, 15, log());
    await vi.advanceTimersByTimeAsync(14_999);
    expect(tick).not.toHaveBeenCalled();
    await vi.advanceTimersByTimeAsync(1);
    expect(tick).toHaveBeenCalledTimes(1);
    await vi.advanceTimersByTimeAsync(30_000);
    expect(tick).toHaveBeenCalledTimes(3);
    stop();
    await vi.advanceTimersByTimeAsync(60_000);
    expect(tick).toHaveBeenCalledTimes(3);
  });

  it("does not start a second tick while the first is still running", async () => {
    let finish!: () => void;
    const tick = vi.fn(() => new Promise<number>((resolve) => (finish = () => resolve(0))));
    const stop = startDispatchWorker(tick, 1, log());
    await vi.advanceTimersByTimeAsync(5_000);
    expect(tick).toHaveBeenCalledTimes(1); // skipped the next four
    finish();
    await vi.advanceTimersByTimeAsync(1_000);
    expect(tick).toHaveBeenCalledTimes(2);
    stop();
  });

  it("survives a failing tick and keeps going", async () => {
    const l = log();
    const tick = vi.fn().mockRejectedValueOnce(new Error("db down")).mockResolvedValue(2);
    const stop = startDispatchWorker(tick, 1, l);
    await vi.advanceTimersByTimeAsync(2_000);
    expect(l.error).toHaveBeenCalledTimes(1);
    expect(l.info).toHaveBeenCalledWith("Dispatch worker moved 2 job(s)");
    stop();
  });

  it("is off when the interval is 0", async () => {
    const tick = vi.fn();
    const l = log();
    startDispatchWorker(tick, 0, l);
    await vi.advanceTimersByTimeAsync(60_000);
    expect(tick).not.toHaveBeenCalled();
    expect(l.info).toHaveBeenCalledWith(expect.stringContaining("off"));
  });
});