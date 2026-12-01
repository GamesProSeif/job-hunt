"use client";

import { useActionState } from "react";
import { savePreferencesAction, type PreferencesFormState } from "@/app/leads/actions";
import type { PreferencesFormValues } from "@/app/leads/preferences-form";
import type { SearchPreferencesField } from "@/leads/preferences";
import { REMOTE_SCOPES, REMOTE_SCOPE_LABELS } from "@/leads/schema";
import { Alert, AlertDescription } from "@/components/ui/alert";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { NativeSelect, NativeSelectOption } from "@/components/ui/native-select";
import { Textarea } from "@/components/ui/textarea";

type Props = { initial: PreferencesFormValues; cvVersions: { id: number; name: string }[] };

function FieldError({ name, error }: { name: SearchPreferencesField; error?: string }) {
  return error ? (
    <p id={`preferences-${name}-error`} className="text-sm text-destructive">
      {error}
    </p>
  ) : null;
}

/** Edits what the leads agent searches for. */
export function SearchPreferencesForm({ initial, cvVersions }: Props) {
  const [state, action, pending] = useActionState<PreferencesFormState, FormData>(savePreferencesAction, { status: "idle" });
  // React resets the form after each submit; after a failed save, reset it to what the user typed.
  const values = state.status === "error" ? state.submitted : initial;
  const errors = state.status === "error" ? state.fieldErrors : {};

  const fieldProps = (name: Exclude<SearchPreferencesField, "remoteScopes">) => ({
    id: `preferences-${name}`,
    name,
    defaultValue: values[name],
    "aria-invalid": errors[name] ? true : undefined,
    "aria-describedby": errors[name] ? `preferences-${name}-error` : undefined,
  });

  return (
    <form action={action} className="grid gap-4">
      <div className="grid gap-4 sm:grid-cols-2">
        <div className="grid content-start gap-1.5">
          <Label htmlFor="preferences-targetRoles">Target roles, one per line</Label>
          <Textarea {...fieldProps("targetRoles")} className="min-h-24" />
          <FieldError name="targetRoles" error={errors.targetRoles} />
        </div>
        <div className="grid content-start gap-1.5">
          <Label htmlFor="preferences-excludedCompanies">Excluded companies, one per line</Label>
          <Textarea {...fieldProps("excludedCompanies")} className="min-h-24" />
          <FieldError name="excludedCompanies" error={errors.excludedCompanies} />
        </div>
        <fieldset
          className="grid content-start gap-1.5"
          aria-invalid={errors.remoteScopes ? true : undefined}
          aria-describedby={errors.remoteScopes ? "preferences-remoteScopes-error" : undefined}
        >
          <legend className="mb-1.5 text-sm font-medium">Remote scope</legend>
          <div className="flex flex-wrap gap-4">
            {REMOTE_SCOPES.map((scope) => (
              <label key={scope} className="flex items-center gap-2 text-sm">
                <input type="checkbox" name="remoteScopes" value={scope} defaultChecked={values.remoteScopes.includes(scope)} className="size-4" />
                {REMOTE_SCOPE_LABELS[scope]}
              </label>
            ))}
          </div>
          <FieldError name="remoteScopes" error={errors.remoteScopes} />
        </fieldset>
        <div className="grid content-start gap-1.5">
          <Label htmlFor="preferences-timezone">Time zone</Label>
          <Input {...fieldProps("timezone")} placeholder="Europe/London" />
          <FieldError name="timezone" error={errors.timezone} />
        </div>
        <div className="grid content-start gap-1.5">
          <Label htmlFor="preferences-minSalaryUsd">Minimum salary (USD a year)</Label>
          <Input {...fieldProps("minSalaryUsd")} inputMode="numeric" placeholder="No minimum" />
          <FieldError name="minSalaryUsd" error={errors.minSalaryUsd} />
        </div>
        <div className="grid content-start gap-1.5">
          <Label htmlFor="preferences-baseCvVersionId">Base CV</Label>
          <NativeSelect {...fieldProps("baseCvVersionId")} className="w-full">
            <NativeSelectOption value="">Newest version</NativeSelectOption>
            {cvVersions.map((version) => (
              <NativeSelectOption key={version.id} value={String(version.id)}>
                {version.name}
              </NativeSelectOption>
            ))}
          </NativeSelect>
          <FieldError name="baseCvVersionId" error={errors.baseCvVersionId} />
        </div>
      </div>
      {state.status === "error" && Object.keys(state.fieldErrors).length === 0 && (
        <Alert variant="destructive">
          <AlertDescription>{state.message}</AlertDescription>
        </Alert>
      )}
      <div className="flex items-center gap-3">
        <Button type="submit" variant="secondary" disabled={pending}>
          {pending ? "Saving…" : "Save preferences"}
        </Button>
        <p aria-live="polite" className="text-sm text-muted-foreground">
          {state.status === "saved" && !pending ? "Saved." : ""}
        </p>
      </div>
    </form>
  );
}
