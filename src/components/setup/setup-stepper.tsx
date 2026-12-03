import Link from "next/link";
import { CheckIcon } from "lucide-react";
import { cn } from "@/lib/utils";
import { SETUP_STEPS, STEP_TITLES, stepHref, type SetupStep } from "@/setup/setup-state";

/** The six steps of setup in a row, each linking to its page: done steps ticked, the current one marked. */
export function SetupStepper({ current, doneSteps, standalone }: { current: SetupStep; doneSteps: readonly SetupStep[]; standalone: boolean }) {
  return (
    <nav aria-label="Setup steps">
      <ol className="flex flex-wrap gap-2">
        {SETUP_STEPS.map((step, index) => {
          const done = doneSteps.includes(step);
          const active = step === current;
          return (
            <li key={step}>
              <Link
                href={stepHref(step, standalone)}
                aria-current={active ? "step" : undefined}
                className={cn(
                  "flex items-center gap-2 rounded-full border px-3 py-1.5 text-sm",
                  active ? "border-foreground bg-card font-medium" : "border-border text-muted-foreground hover:text-foreground",
                )}
              >
                <span className={cn("flex size-5 items-center justify-center rounded-full text-xs", done ? "bg-primary text-primary-foreground" : "bg-muted")}>
                  {done ? <CheckIcon className="size-3" aria-label="done" /> : index + 1}
                </span>
                {STEP_TITLES[step]}
              </Link>
            </li>
          );
        })}
      </ol>
    </nav>
  );
}
