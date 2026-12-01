"use client";

import { catchError, type ErrorInfo } from "next/error";
import { CircleAlertIcon } from "lucide-react";

/**
 * A block's error state: the block keeps its place and says what failed, with a Retry, instead of the whole screen
 * failing. Wrap each block that loads its own data.
 */
function BlockErrorFallback({ what }: { what: string }, { retry }: ErrorInfo) {
  return (
    <div role="alert" className="col-span-12 flex flex-wrap items-center gap-x-3 gap-y-1 rounded-xl bg-card px-5 py-4 text-sm">
      <CircleAlertIcon className="size-4 shrink-0 text-destructive" strokeWidth={1.6} aria-hidden="true" />
      <span>Couldn&apos;t load {what}.</span>
      <button type="button" onClick={() => retry()} className="font-medium underline-offset-4 hover:underline">
        Retry
      </button>
    </div>
  );
}

export const BlockBoundary = catchError(BlockErrorFallback);
