"use client";

import { useState, useTransition } from "react";
import { useRouter } from "next/navigation";
import { CheckIcon, Loader2Icon, ShieldCheckIcon } from "lucide-react";
import { removeTokenAction, saveTokenAction, testSavedTokenAction, type SaveTokenResult } from "@/app/setup/actions";
import type { ClaudeCodeError } from "@/agent/claude-code-check";
import { useConfirm } from "@/components/confirm-dialog";
import { ClaudeCodeErrorAlert } from "@/components/claude-code-error";
import { CopyableCode } from "@/components/copyable-code";
import { NextButton } from "@/components/setup/step-nav";
import { Alert, AlertDescription } from "@/components/ui/alert";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { cn } from "@/lib/utils";

/**
 * Step 1: Claude, as a timeline of three steps: install Claude Code, create a token, paste it. Runs on the Claude Code check (the token field stays disabled until it passes), takes the token from
 * `claude setup-token` and tests it with a minimal call. A saved token shows masked, with Replace and Remove. The step
 * cannot be completed until the check passes and the test call succeeds.
 */
export function ClaudeStep({
  claudeCodeError,
  maskedToken,
  tested,
  standalone,
}: {
  /** What is wrong with Claude Code, or null when the check passes. */
  claudeCodeError: ClaudeCodeError | null;
  /** The saved token with its middle hidden, or null when there is none. */
  maskedToken: string | null;
  tested: boolean;
  standalone: boolean;
}) {
  const router = useRouter();
  const confirm = useConfirm();
  const [pending, startTransition] = useTransition();
  const [replacing, setReplacing] = useState(false);
  const [token, setToken] = useState("");
  const [error, setError] = useState<string | null>(null);
  const [codeError, setCodeError] = useState<ClaudeCodeError | null>(null);
  const showField = maskedToken === null || replacing;
  const blocked = claudeCodeError !== null || codeError !== null;

  function handle(result: SaveTokenResult) {
    if (result.status === "saved") {
      setToken("");
      setReplacing(false);
    } else if (result.status === "claude-code") setCodeError(result.error);
    else setError(result.message);
    router.refresh();
  }

  function save(event: React.FormEvent) {
    event.preventDefault();
    setError(null);
    setCodeError(null);
    startTransition(async () => handle(await saveTokenAction(token)));
  }

  function test() {
    setError(null);
    setCodeError(null);
    startTransition(async () => handle(await testSavedTokenAction()));
  }

  async function remove() {
    if (
      !(await confirm({
        title: "Remove the saved token?",
        description: "Agent runs stop working until you save one again. This only forgets it on this computer.",
        confirmLabel: "Remove",
        destructive: true,
      }))
    )
      return;
    startTransition(async () => {
      await removeTokenAction();
      setReplacing(false);
      router.refresh();
    });
  }

  const codeReady = !blocked;
  const tokenReady = maskedToken !== null && tested && !replacing;

  return (
    <div className="space-y-6">
      <ol className="space-y-0">
        <TimelineStep number={1} title="Install Claude Code" done={codeReady}>
          {claudeCodeError ? (
            <ClaudeCodeErrorAlert error={claudeCodeError} onResolved={() => router.refresh()} />
          ) : (
            <p className="text-sm text-muted-foreground">Claude Code is installed and up to date.</p>
          )}
        </TimelineStep>

        <TimelineStep number={2} title="Create a token" done={maskedToken !== null}>
          <p className="text-sm text-muted-foreground">In PowerShell or any terminal, run:</p>
          <CopyableCode code="claude setup-token" className="max-w-md" />
          <p className="text-sm text-muted-foreground">
            Sign in when it asks. It prints a long-lived token for your Claude subscription (not an API key).
          </p>
        </TimelineStep>

        <TimelineStep number={3} title="Paste it here" done={tokenReady} last>
          {maskedToken !== null && !replacing && (
            <div className="flex flex-wrap items-center gap-3 rounded-lg border px-4 py-3">
              <code className="text-sm">{maskedToken}</code>
              <span className="text-sm text-muted-foreground">{tested ? "Claude accepted it." : "Not tested yet."}</span>
              <span className="ml-auto flex flex-wrap gap-2">
                {!tested && (
                  <Button type="button" size="sm" variant="secondary" onClick={test} disabled={pending || blocked}>
                    {pending && <Loader2Icon data-icon="inline-start" className="animate-spin" />}
                    Test
                  </Button>
                )}
                <Button type="button" size="sm" variant="outline" onClick={() => setReplacing(true)} disabled={pending}>
                  Replace
                </Button>
                <Button type="button" size="sm" variant="outline" onClick={remove} disabled={pending}>
                  Remove
                </Button>
              </span>
            </div>
          )}

          {showField && (
            <form onSubmit={save} className="space-y-2">
              <Label htmlFor="claude-token">{replacing ? "New token" : "Token"}</Label>
              <div className="flex flex-wrap gap-2">
                <Input
                  id="claude-token"
                  type="password"
                  autoComplete="off"
                  spellCheck={false}
                  value={token}
                  onChange={(event) => setToken(event.target.value)}
                  disabled={blocked || pending}
                  placeholder={blocked ? "Install Claude Code first" : "sk-ant-oat01-…"}
                  className="max-w-md"
                />
                <Button type="submit" disabled={blocked || pending || token.trim() === ""}>
                  {pending && <Loader2Icon data-icon="inline-start" className="animate-spin" />}
                  {pending ? "Testing…" : "Save and test"}
                </Button>
                {replacing && (
                  <Button type="button" variant="ghost" onClick={() => (setReplacing(false), setToken(""))} disabled={pending}>
                    Cancel
                  </Button>
                )}
              </div>
            </form>
          )}
          {codeError && <ClaudeCodeErrorAlert error={codeError} onResolved={() => (setCodeError(null), router.refresh())} />}
          {error && (
            <Alert variant="destructive">
              <AlertDescription className="whitespace-pre-wrap">{error}</AlertDescription>
            </Alert>
          )}
        </TimelineStep>
      </ol>

      <div className="flex gap-3 rounded-lg border bg-muted/40 px-4 py-3 text-sm text-muted-foreground">
        <ShieldCheckIcon className="mt-0.5 size-4 shrink-0" aria-hidden="true" />
        <div className="space-y-1">
          <p>The token is kept on this computer, encrypted, and sent only to Claude. Remove only forgets it here.</p>
          <p>
            To revoke it everywhere, go to <span className="text-foreground">claude.ai → Settings → Account</span> and choose{" "}
            <span className="text-foreground">Log out of all sessions</span>.
          </p>
        </div>
      </div>

      <NextButton
        step="claude"
        standalone={standalone}
        disabled={blocked || maskedToken === null || !tested || replacing}
        title={blocked ? "Fix Claude Code first" : maskedToken === null ? "Save a token first" : !tested ? "Test the token first" : undefined}
      />
    </div>
  );
}

/** One step of the timeline: a numbered marker (a tick once done) on a line joining it to the next step. */
function TimelineStep({ number, title, done, last = false, children }: { number: number; title: string; done: boolean; last?: boolean; children: React.ReactNode }) {
  return (
    <li className="relative flex gap-4 pb-6 last:pb-0">
      {!last && <span className="absolute top-8 bottom-0 left-[15px] w-px bg-border" aria-hidden="true" />}
      <span
        className={cn(
          "relative flex size-8 shrink-0 items-center justify-center rounded-full border text-sm font-medium",
          done ? "border-primary bg-primary text-primary-foreground" : "bg-card text-muted-foreground",
        )}
      >
        {done ? <CheckIcon className="size-4" aria-label="done" /> : number}
      </span>
      <div className="min-w-0 flex-1 space-y-2 pt-1">
        <h2 className="font-medium">{title}</h2>
        {children}
      </div>
    </li>
  );
}
