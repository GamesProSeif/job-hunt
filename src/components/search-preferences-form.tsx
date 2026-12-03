"use client";

import { useActionState, useEffect } from "react";
import { savePreferencesAction, type PreferencesFormState } from "@/app/leads/actions";
import type { PreferencesFormValues } from "@/app/leads/preferences-form";
import type { SearchPreferencesField } from "@/leads/preferences";
import { Alert, AlertDescription } from "@/components/ui/alert";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { LocationTargetsEditor } from "@/components/location-targets-editor";
import { SelectField } from "@/components/select-field";
import { Textarea } from "@/components/ui/textarea";

type Props = {
  initial: PreferencesFormValues;
  cvVersions: { id: number; name: string }[];
  /** The save button's text; "Save preferences" by default. */
  submitLabel?: string;
  /** Called after each successful save (the setup step goes on from there). */
  onSaved?: () => void;
};

/** Stable, so an editor with no errors does not take every render for a new save. */
const NO_TARGET_ERRORS = {};

function FieldError({ name, error }: { name: SearchPreferencesField; error?: string }) {
  return error ? (
    <p id={`preferences-${name}-error`} className="text-sm text-destructive">
      {error}
    </p>
  ) : null;
}

/** Edits what the leads agent searches for. */
export function SearchPreferencesForm({ initial, cvVersions, submitLabel = "Save preferences", onSaved }: Props) {
  const [state, action, pending] = useActionState<PreferencesFormState, FormData>(savePreferencesAction, { status: "idle" });
  // Each save makes a new state object, so this runs once per successful save.
  useEffect(() => {
    if (state.status === "saved") onSaved?.();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [state]);
  // React resets the form after each submit; after a failed save, reset it to what the user typed.
  const values = state.status === "error" ? state.submitted : initial;
  const errors = state.status === "error" ? state.fieldErrors : {};
  const targetErrors = state.status === "error" ? state.targetErrors : NO_TARGET_ERRORS;

  const fieldProps = (name: Exclude<SearchPreferencesField, "locationTargets">) => ({
    id: `preferences-${name}`,
    name,
    defaultValue: values[name],
    "aria-invalid": errors[name] ? true : undefined,
    "aria-describedby": errors[name] ? `preferences-${name}-error` : undefined,
  });

  return (
    <form action={action} className="grid grid-cols-[minmax(0,1fr)] gap-4">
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
        <div className="grid content-start gap-1.5">
          <Label htmlFor="preferences-timezone">Time zone</Label>
          <Input {...fieldProps("timezone")} placeholder="Europe/London" />
          <FieldError name="timezone" error={errors.timezone} />
        </div>
        <div className="grid content-start gap-1.5">
          <Label htmlFor="preferences-baseCvVersionId">Default CV version</Label>
          <SelectField
            {...fieldProps("baseCvVersionId")}
            // Remount when the shown value changes, since a form reset does not restore it.
            key={values.baseCvVersionId}
            options={[
              { value: "", label: "Newest version" },
              ...cvVersions.map((version) => ({ value: String(version.id), label: version.name })),
            ]}
          />
          <FieldError name="baseCvVersionId" error={errors.baseCvVersionId} />
        </div>
      </div>
      <section className="grid gap-2" aria-labelledby="preferences-locationTargets-heading">
        <div>
          <h3 id="preferences-locationTargets-heading" className="text-sm font-medium">
            Location targets
          </h3>
          <p className="text-sm text-muted-foreground">Where you want to work, most preferred first. The search covers each one.</p>
        </div>
        <LocationTargetsEditor
          // Remount when the saved targets change (say, duplicates were dropped), since the cards keep their own state.
          key={JSON.stringify(initial.locationTargets)}
          initial={values.locationTargets}
          errors={targetErrors}
          listError={errors.locationTargets}
        />
      </section>
      {state.status === "error" && Object.keys(state.fieldErrors).length === 0 && (
        <Alert variant="destructive">
          <AlertDescription>{state.message}</AlertDescription>
        </Alert>
      )}
      <div className="flex items-center gap-3">
        <Button type="submit" variant="secondary" disabled={pending}>
          {pending ? "Saving…" : submitLabel}
        </Button>
        <p aria-live="polite" className="text-sm text-muted-foreground">
          {state.status === "saved" && !pending ? "Saved." : ""}
        </p>
      </div>
    </form>
  );
}
