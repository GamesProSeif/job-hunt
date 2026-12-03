import { Suspense } from "react";
import { redirect } from "next/navigation";
import { connection } from "next/server";
import { getDb } from "@/db/client";
import { LoadingBlock } from "@/components/loading-block";
import { firstUndoneStep, getSetupState, stepHref } from "@/setup/setup-state";

/** Opens setup on the first step not yet done, so closing the app partway through resumes where the user stopped. */
async function Resume(): Promise<null> {
  await connection();
  const state = getSetupState(getDb());
  // Once finished, steps are revisited one at a time from Settings.
  return redirect(state.finished ? "/settings" : stepHref(firstUndoneStep(state)));
}

export default function SetupPage() {
  return (
    <Suspense fallback={<LoadingBlock />}>
      <Resume />
    </Suspense>
  );
}
