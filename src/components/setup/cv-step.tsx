"use client";

import { useEffect, useRef, useState, useTransition } from "react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { Loader2Icon } from "lucide-react";
import { ensureDefaultCvVersionAction, finishSetupAction } from "@/app/setup/actions";
import { CreateFromProfileButton } from "@/components/create-from-profile-button";
import { SelectField } from "@/components/select-field";
import { Alert, AlertDescription, AlertTitle } from "@/components/ui/alert";
import { Badge } from "@/components/ui/badge";
import { Button, buttonVariants } from "@/components/ui/button";
import { Label } from "@/components/ui/label";
import { cn } from "@/lib/utils";
import { PAGE_LIMITS, pagesLabel, type PageLimit } from "@/cv/page-limit";

const OPTIONS = PAGE_LIMITS.map((limit) => ({ value: String(limit), label: pagesLabel(limit) }));

/**
 * Step 6: CV settings. Choose the page limit; the first visit copies the master profile into the default CV version
 * (a revisit never makes another). Shows that version's rendered page count against the chosen limit, with a link to cut
 * it down in the CV editor when it runs over. Finish sets setup as finished and goes to the dashboard.
 */
export function CvStep({
  pageLimit,
  version,
  pageCount,
  hasMasterProfile,
  standalone,
}: {
  pageLimit: PageLimit;
  /** The default CV version, or null before the first visit has made it. */
  version: { id: number; name: string } | null;
  /** The version's rendered page count; null while there is no version or it could not be rendered. */
  pageCount: number | null;
  hasMasterProfile: boolean;
  standalone: boolean;
}) {
  const router = useRouter();
  const [limit, setLimit] = useState<number>(pageLimit);
  const [pending, startTransition] = useTransition();
  const [error, setError] = useState<string | null>(null);
  const asked = useRef(false);

  // The first visit makes the default CV version. The action is idempotent, so a second call does no harm.
  useEffect(() => {
    if (version || !hasMasterProfile || asked.current) return;
    asked.current = true;
    ensureDefaultCvVersionAction().then((result) => {
      if (result.status === "error") setError(result.message);
      else router.refresh();
    });
  }, [version, hasMasterProfile, router]);

  const over = pageCount !== null && pageCount > limit;

  function finish() {
    setError(null);
    startTransition(async () => {
      // Goes on by redirecting; it only returns to refuse.
      const refused = await finishSetupAction(limit, standalone);
      setError(refused.message);
    });
  }

  return (
    <div className="space-y-5">
      {!hasMasterProfile && (
        <Alert variant="destructive">
          <AlertTitle>There is no master profile yet</AlertTitle>
          <AlertDescription>
            The default CV version is copied from it. <Link href="/setup/review" className="underline">Review your master profile</Link> first.
          </AlertDescription>
        </Alert>
      )}
      <section className="space-y-2">
        <h2 className="font-medium">Page limit</h2>
        <p className="text-sm text-muted-foreground">The most pages a CV version may run to. Exporting, the ATS check and tailoring warn about a CV past it.</p>
        <Label htmlFor="setup-page-limit" className="sr-only">
          Page limit
        </Label>
        <SelectField id="setup-page-limit" options={OPTIONS} value={String(limit)} onValueChange={(value) => setLimit(Number(value))} className="w-32" />
      </section>

      <section className="space-y-2">
        <h2 className="font-medium">Default CV version</h2>
        <p className="text-sm text-muted-foreground">
          A draft application made from a lead starts with it. It is a copy of your master profile that you cut down to your page limit.
        </p>
        {version ? (
          <div className="flex flex-wrap items-center gap-3 rounded-lg border px-4 py-3">
            <Link href={`/cv/${version.id}`} className="font-medium underline-offset-4 hover:underline">
              {version.name}
            </Link>
            {pageCount !== null && <Badge variant={over ? "destructive" : "secondary"}>{pagesLabel(pageCount)} of {pagesLabel(limit)}</Badge>}
          </div>
        ) : hasMasterProfile ? (
          <p className="flex items-center gap-2 text-sm text-muted-foreground">
            <Loader2Icon className="size-4 animate-spin" aria-hidden="true" />
            Making it from your master profile…
          </p>
        ) : null}
        {version && pageCount === null && <p className="text-sm text-muted-foreground">The page count could not be worked out. Open the CV version to check it against your limit.</p>}
        {version && over && (
          <Alert variant="destructive">
            <AlertTitle>Over your page limit</AlertTitle>
            <AlertDescription className="space-y-2">
              <p>
                This CV version runs to {pagesLabel(pageCount!)}; the limit is {pagesLabel(limit)}. Cut it down in the CV editor: drop older entries and
                tighten bullets.
              </p>
              <Link href={`/cv/${version.id}/edit`} className={cn(buttonVariants({ size: "sm", variant: "secondary" }))}>
                Edit the CV version
              </Link>
            </AlertDescription>
          </Alert>
        )}
        {version && <CreateFromProfileButton />}
      </section>

      {error && (
        <Alert variant="destructive">
          <AlertDescription>{error}</AlertDescription>
        </Alert>
      )}
      <Button type="button" onClick={finish} disabled={pending || !hasMasterProfile}>
        {pending && <Loader2Icon data-icon="inline-start" className="animate-spin" />}
        {standalone ? "Save" : "Finish"}
      </Button>
    </div>
  );
}
