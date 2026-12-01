import Link from "next/link";
import { cn } from "@/lib/utils";

/** Where a page needs a CV and there is none yet: says so and points to setup. */
export function NoCvYet({ children, className }: { children?: React.ReactNode; className?: string }) {
  return (
    <p className={cn("rounded-[14px] border border-dashed border-input px-4 py-3 text-sm text-muted-foreground", className)}>
      {children ?? "There is no CV yet. Tailoring, leads and cover letters all start from it."}{" "}
      <Link href="/setup" className="text-foreground underline underline-offset-4">Set up your CV</Link> to begin.
    </p>
  );
}
