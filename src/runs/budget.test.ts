import { describe, expect, it, vi } from "vitest";
import { startRunBudget } from "./budget";
import { manualClock } from "./clock";

describe("a run's time budget", () => {
  it("expires once the limit has run", () => {
    const clock = manualClock();
    const onExpire = vi.fn();
    startRunBudget(clock, 1000, onExpire);

    clock.advance(999);
    expect(onExpire).not.toHaveBeenCalled();
    clock.advance(1);
    clock.advance(5000);

    expect(onExpire).toHaveBeenCalledTimes(1);
  });

  it("does not count time spent paused (waiting for the user)", () => {
    const clock = manualClock();
    const onExpire = vi.fn();
    const budget = startRunBudget(clock, 1000, onExpire);

    clock.advance(600);
    budget.pause();
    clock.advance(10 * 60_000);
    expect(onExpire).not.toHaveBeenCalled();
    expect(budget.remainingMs()).toBe(400);

    budget.resume();
    clock.advance(399);
    expect(onExpire).not.toHaveBeenCalled();
    clock.advance(1);
    expect(onExpire).toHaveBeenCalledTimes(1);
  });

  it("never expires once stopped", () => {
    const clock = manualClock();
    const onExpire = vi.fn();
    const budget = startRunBudget(clock, 1000, onExpire);

    budget.stop();
    budget.resume();
    clock.advance(10_000);

    expect(onExpire).not.toHaveBeenCalled();
  });
});
