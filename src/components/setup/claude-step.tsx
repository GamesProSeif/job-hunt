"use client";

import { useState, useTransition } from "react";
import { useRouter } from "next/navigation";
import { CheckCircle2Icon, Loader2Icon } from "lucide-react";
import { removeTokenAction, saveTokenAction, testSavedTokenAction, type SaveTokenResult } from "@/app/setup/actions";
import type { ClaudeCodeError } from "@/agent/claude-code-check";
import { ClaudeCodeErrorAlert } from "@/components/claude-code-error";
import { NextButton } from "@/components/setup/step-nav";
import { Alert, AlertDescription } from "@/components/ui/alert";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";

/**
 * Step 1: Claude. Runs on the Claude Code check (the token field stays disabled until it passes), takes the token from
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

  function remove() {
    if (!window.confirm("Remove the saved token? Agent runs stop working until you save one again.")) return;
    startTransition(async () => {
      await removeTokenAction();
      setReplacing(false);
      router.refresh();
    });
  }

  return (
    <div className="space-y-5">
      <section className="space-y-2">
        <h2 className="font-medium">Claude Code</h2>
        {claudeCodeError ? (
          <ClaudeCodeErrorAlert error={claudeCodeError} onResolved={() => router.refresh()} />
        ) : (
          <p className="flex items-center gap-2 text-sm text-muted-foreground">
            <CheckCircle2Icon className="size-4 text-emerald-600" aria-hidden="true" />
            Claude Code is installed and up to date.
          </p>
        )}
      </section>

      <section className="space-y-3">
        <h2 className="font-medium">Your Claude token</h2>
        <p className="text-sm text-muted-foreground">
          The app runs its agents on your own Claude subscription through your Claude Code. In a terminal run{" "}
          <code className="rounded bg-muted px-1 py-0.5">claude setup-token</code>, sign in when it asks, and paste the token it prints here. The
          token is kept on this computer and sent only to Claude. To revoke it, go to Settings → Account at claude.ai and choose Log out of all sessions;
          Remove here only forgets it on this computer.
        </p>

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
                placeholder={blocked ? "Fix Claude Code first" : "sk-ant-oat01-…"}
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
      </section>

      <NextButton
        step="claude"
        standalone={standalone}
        disabled={blocked || maskedToken === null || !tested || replacing}
        title={blocked ? "Fix Claude Code first" : maskedToken === null ? "Save a token first" : !tested ? "Test the token first" : undefined}
      />
    </div>
  );
}
