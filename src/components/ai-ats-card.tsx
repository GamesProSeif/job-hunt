import { CheckIcon, XIcon } from "lucide-react";
import type { AiAtsCheck } from "@/tailoring/ai-ats";
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card";

/**
 * Claude's latest AI ATS check of the application: requirements its CV meets (with the CV text that shows it) or
 * misses. It has no score, so it is never mixed up with the rule-based keyword score.
 */
export function AiAtsCard({ check, currentCvVersionId }: { check: AiAtsCheck; currentCvVersionId: number | null }) {
  const stale = check.cvVersionId !== currentCvVersionId;
  return (
    <Card>
      <CardHeader>
        <CardTitle>AI ATS check</CardTitle>
        <CardDescription>
          Requirements Claude read in the job description, beyond the keyword list. Checked {check.createdAt.toISOString().slice(0, 10)}
          {stale && ` against CV version ${check.cvVersionId}, not the one this application uses now`}.
        </CardDescription>
      </CardHeader>
      <CardContent className="grid gap-6 sm:grid-cols-2">
        <section className="space-y-2">
          <h3 className="text-sm font-medium">Matched ({check.matched.length})</h3>
          <ul className="space-y-2 text-sm">
            {check.matched.map((item, i) => (
              <li key={i} className="flex gap-2">
                <CheckIcon className="mt-0.5 size-4 shrink-0 text-muted-foreground" aria-hidden />
                <span>
                  {item.requirement}
                  <span className="block text-muted-foreground">{item.evidence}</span>
                </span>
              </li>
            ))}
          </ul>
        </section>
        <section className="space-y-2">
          <h3 className="text-sm font-medium">Missing ({check.missing.length})</h3>
          <ul className="space-y-2 text-sm">
            {check.missing.map((item, i) => (
              <li key={i} className="flex gap-2">
                <XIcon className="mt-0.5 size-4 shrink-0 text-destructive" aria-hidden />
                <span>
                  {item.requirement}
                  {item.note && <span className="block text-muted-foreground">{item.note}</span>}
                </span>
              </li>
            ))}
          </ul>
        </section>
      </CardContent>
    </Card>
  );
}
