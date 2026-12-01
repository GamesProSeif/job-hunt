"use client";

import Link from "next/link";
import { useActionState } from "react";
import { saveApplicationAction, type ApplicationFormState, type ApplicationFormValues } from "@/app/applications/actions";
import type { ApplicationField } from "@/applications/applications";
import { Alert, AlertDescription, AlertTitle } from "@/components/ui/alert";
import { Button, buttonVariants } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { NativeSelect, NativeSelectOption } from "@/components/ui/native-select";
import { Textarea } from "@/components/ui/textarea";

/** Channels suggested as you type, alongside those already used. */
const SUGGESTED_CHANNELS = [
  "LinkedIn",
  "Wellfound",
  "We Work Remotely",
  "Remotive",
  "Himalayas",
  "HN Who is hiring",
  "Arc",
  "Turing",
  "Lemon.io",
  "Proxify",
  "Andela",
  "Company website",
  "Referral",
  "Founder outreach",
];

type Props = {
  /** The application being edited; absent when recording a new one. */
  applicationId?: number;
  initial: ApplicationFormValues;
  /** The application is a draft, not sent yet: its date is the day drafted and its CV version is not fixed yet. */
  draft?: boolean;
  cvVersions: { id: number; name: string }[];
  usedChannels: string[];
};

function Field({ name, label, error, children }: { name: ApplicationField; label: string; error?: string; children: React.ReactNode }) {
  return (
    <div className="grid gap-1.5">
      <Label htmlFor={`application-${name}`}>{label}</Label>
      {children}
      {error && (
        <p id={`application-${name}-error`} className="text-sm text-destructive">
          {error}
        </p>
      )}
    </div>
  );
}

/** Records a new application or edits one. */
export function ApplicationForm({ applicationId, initial, draft = false, cvVersions, usedChannels }: Props) {
  const [state, action, pending] = useActionState<ApplicationFormState, FormData>(saveApplicationAction, { status: "idle" });
  // React resets the form after each submit; after a failed save, reset it to what the user typed.
  const values = state.status === "error" ? state.submitted : initial;
  const errors = state.status === "error" ? state.fieldErrors : {};
  const channels = [...new Set([...usedChannels, ...SUGGESTED_CHANNELS])];
  const cancelHref = applicationId === undefined ? "/applications" : `/applications/${applicationId}`;

  const fieldProps = (name: ApplicationField) => ({
    id: `application-${name}`,
    name,
    defaultValue: values[name],
    "aria-invalid": errors[name] ? true : undefined,
    "aria-describedby": errors[name] ? `application-${name}-error` : undefined,
  });

  return (
    <form action={action} className="grid max-w-3xl gap-4">
      {applicationId !== undefined && <input type="hidden" name="id" value={applicationId} />}
      <div className="grid gap-4 sm:grid-cols-2">
        <Field name="company" label="Company" error={errors.company}>
          <Input {...fieldProps("company")} required />
        </Field>
        <Field name="position" label="Position" error={errors.position}>
          <Input {...fieldProps("position")} required />
        </Field>
        <Field name="channel" label="Channel" error={errors.channel}>
          <Input {...fieldProps("channel")} required list="application-channels" placeholder="e.g. Wellfound" />
          <datalist id="application-channels">
            {channels.map((channel) => (
              <option key={channel} value={channel} />
            ))}
          </datalist>
        </Field>
        <Field name="appliedOn" label={draft ? "Date drafted" : "Date applied"} error={errors.appliedOn}>
          <Input {...fieldProps("appliedOn")} type="date" required />
        </Field>
        <Field name="postingUrl" label="Posting URL" error={errors.postingUrl}>
          <Input {...fieldProps("postingUrl")} type="url" placeholder="https://" />
        </Field>
        <Field name="cvVersionId" label="CV version" error={errors.cvVersionId}>
          <NativeSelect {...fieldProps("cvVersionId")} className="w-full">
            <NativeSelectOption value="">None</NativeSelectOption>
            {cvVersions.map((version) => (
              <NativeSelectOption key={version.id} value={String(version.id)}>
                {version.name}
              </NativeSelectOption>
            ))}
          </NativeSelect>
        </Field>
      </div>
      <p className="text-sm text-muted-foreground">
        {draft
          ? "A draft's CV version can still change. It is fixed once you mark the application as submitted, so it keeps the CV that was sent."
          : "The CV version you link is fixed from then on, so this application keeps the CV that was sent. Duplicate it to make changes."}
      </p>
      <Field name="jobDescription" label="Job description" error={errors.jobDescription}>
        <Textarea {...fieldProps("jobDescription")} className="min-h-48 max-h-[32rem]" />
      </Field>
      {state.status === "error" && (
        <Alert variant="destructive">
          <AlertTitle>Not saved</AlertTitle>
          <AlertDescription>{state.message}</AlertDescription>
        </Alert>
      )}
      <div className="flex gap-2">
        <Button type="submit" disabled={pending}>
          {pending ? "Saving…" : applicationId === undefined ? "Record application" : "Save changes"}
        </Button>
        <Link href={cancelHref} className={buttonVariants({ variant: "outline" })}>
          Cancel
        </Link>
      </div>
    </form>
  );
}
