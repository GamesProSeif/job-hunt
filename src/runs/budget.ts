import type { Clock } from "./clock";

/**
 * A run's time budget. Only time spent running counts: `pause` stops the clock while the run waits for the user, and
 * `resume` starts it again with what was left. `onExpire` is called once, when the running time reaches `limitMs`.
 */
export type RunBudget = { pause(): void; resume(): void; stop(): void; remainingMs(): number };

export function startRunBudget(clock: Clock, limitMs: number, onExpire: () => void): RunBudget {
  let remaining = limitMs;
  let startedAt = clock.now();
  let timer: unknown;
  let stopped = false;

  const arm = () => {
    startedAt = clock.now();
    timer = clock.setTimeout(() => {
      timer = undefined;
      remaining = 0;
      if (!stopped) onExpire();
    }, remaining);
  };
  const disarm = () => {
    if (timer === undefined) return;
    clock.clearTimeout(timer);
    timer = undefined;
    remaining = Math.max(0, remaining - (clock.now() - startedAt));
  };
  arm();

  return {
    pause: () => {
      if (!stopped) disarm();
    },
    resume: () => {
      if (!stopped && timer === undefined && remaining > 0) arm();
    },
    stop: () => {
      disarm();
      stopped = true;
    },
    remainingMs: () => (timer === undefined ? remaining : Math.max(0, remaining - (clock.now() - startedAt))),
  };
}
