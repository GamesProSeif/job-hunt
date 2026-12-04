"use client";

import { startTransition, useActionState } from "react";
import { Trash2 } from "lucide-react";
import { useConfirm } from "@/components/confirm-dialog";
import {
  recordStatusChangeAction,
  removeStatusChangeAction,
  saveNotesAction,
  setFollowUpAction,
  submitDraftAction,
  type FollowUpFormValues,
  type SubmitDraftFormValues,
  type NotesFormValues,
  type PipelineFormState,
  type StatusChangeFormValues,
} from "@/app/applications/pipeline-actions";
import { RECORDABLE_STATUSES, STATUS_LABELS, type ApplicationStatus } from "@/applications/status";
import { Alert, AlertDescription } from "@/components/ui/alert";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { SelectField } from "@/components/select-field";
import { Textarea } from "@/components/ui/textarea";

function useFormState<Values>(action: (state: PipelineFormState<Values>, formData: FormData) => Promise<PipelineFormState<Values>>) {
  const [state, formAction, pending] = useActionState<PipelineFormState<Values>, FormData>(action, { status: "idle" });
  const errors: Partial<Record<keyof Values, string>> = state.status === "error" ? state.fieldErrors : {};
  return { state, formAction, pending, errors };
}

function FieldError({ id, error }: { id: string; error?: string }) {
  return error ? (
    <p id={`${id}-error`} className="text-sm text-destructive">
      {error}
    </p>
  ) : null;
}

function errorProps(id: string, error?: string) {
  return { id, "aria-invalid": error ? true : undefined, "aria-describedby": error ? `${id}-error` : undefined };
}

/** "Saved." after a save, or an alert for an error that names no field. */
function SaveFeedback<Values>({ state, pending }: { state: PipelineFormState<Values>; pending: boolean }) {
  return (
    <>
      <p aria-live="polite" className="text-sm text-muted-foreground">
        {state.status === "saved" && !pending ? "Saved." : ""}
      </p>
      {state.status === "error" && Object.keys(state.fieldErrors).length === 0 && (
        <Alert variant="destructive" className="basis-full">
          <AlertDescription>{state.message}</AlertDescription>
        </Alert>
      )}
    </>
  );
}

type StatusChangeFormProps = { applicationId: number; current: ApplicationStatus; today: string };

/** Records that an application moved to another status, on a day, with an optional note. */
export function StatusChangeForm({ applicationId, current, today }: StatusChangeFormProps) {
  const { state, formAction, pending, errors } = useFormState<StatusChangeFormValues>(recordStatusChangeAction);
  // Suggest the next step along the pipeline, or the first status for an application just applied for.
  const suggested = RECORDABLE_STATUSES[Math.min((RECORDABLE_STATUSES as readonly ApplicationStatus[]).indexOf(current) + 1, RECORDABLE_STATUSES.length - 1)];
  // React resets the form after each submit; after a failed save, reset it to what the user typed.
  const values: StatusChangeFormValues =
    state.status === "error" ? state.submitted : { status: suggested, changedOn: today, note: "" };

  return (
    <form action={formAction} className="flex flex-wrap items-start gap-3">
      <input type="hidden" name="id" value={applicationId} />
      <div className="grid gap-1.5">
        <Label htmlFor="status-change-status">New status</Label>
        <SelectField
          {...errorProps("status-change-status", errors.status)}
          // Remount when the shown value changes (the suggestion moves on after a save), since a form reset does not restore it.
          key={values.status}
          name="status"
          defaultValue={values.status}
          className="w-40"
          options={RECORDABLE_STATUSES.map((status) => ({ value: status, label: STATUS_LABELS[status] }))}
        />
        <FieldError id="status-change-status" error={errors.status} />
      </div>
      <div className="grid gap-1.5">
        <Label htmlFor="status-change-changedOn">On</Label>
        <Input
          {...errorProps("status-change-changedOn", errors.changedOn)}
          name="changedOn"
          type="date"
          defaultValue={values.changedOn}
          required
          className="w-40"
        />
        <FieldError id="status-change-changedOn" error={errors.changedOn} />
      </div>
      <div className="grid min-w-48 flex-1 gap-1.5">
        <Label htmlFor="status-change-note">Note</Label>
        <Input id="status-change-note" name="note" defaultValue={values.note} placeholder="Optional, e.g. call with the hiring manager" />
      </div>
      <div className="grid gap-1.5">
        <span aria-hidden="true" className="text-sm">&nbsp;</span>
        <Button type="submit" disabled={pending}>
          {pending ? "Recording…" : "Record status"}
        </Button>
      </div>
      <SaveFeedback state={state} pending={pending} />
    </form>
  );
}

/** Marks a draft as sent, on the day applied; from then on it moves through the pipeline and counts in the stats. */
export function SubmitDraftForm({ applicationId, today }: { applicationId: number; today: string }) {
  const { state, formAction, pending, errors } = useFormState<SubmitDraftFormValues>(submitDraftAction);
  const value = state.status === "error" ? state.submitted.appliedOn : today;

  return (
    <form action={formAction} className="flex flex-wrap items-start gap-3">
      <input type="hidden" name="id" value={applicationId} />
      <div className="grid gap-1.5">
        <Label htmlFor="submit-draft-applied-on">Date applied</Label>
        <Input
          {...errorProps("submit-draft-applied-on", errors.appliedOn)}
          name="appliedOn"
          type="date"
          defaultValue={value}
          required
          className="w-40"
        />
        <FieldError id="submit-draft-applied-on" error={errors.appliedOn} />
      </div>
      <div className="grid gap-1.5">
        <span aria-hidden="true" className="text-sm">&nbsp;</span>
        <Button type="submit" disabled={pending}>
          {pending ? "Submitting…" : "Mark as submitted"}
        </Button>
      </div>
      <SaveFeedback state={state} pending={pending} />
    </form>
  );
}

type RemoveStatusChangeProps = { applicationId: number; changeId: number; label: string };

/** Removes a status change recorded by mistake, after asking; says why when the removal is refused. */
export function RemoveStatusChangeButton({ applicationId, changeId, label }: RemoveStatusChangeProps) {
  const [state, formAction, pending] = useActionState(removeStatusChangeAction, { status: "idle" });
  const confirm = useConfirm();
  return (
    <form
      action={formAction}
      className="contents"
      onSubmit={(event) => {
        // Asks first: the form is sent again, unguarded, once the user confirms.
        event.preventDefault();
        const form = event.currentTarget;
        void confirm({ title: `Remove ${label} from the history?`, confirmLabel: "Remove", destructive: true }).then((confirmed) => {
          if (confirmed) startTransition(() => formAction(new FormData(form)));
        });
      }}
    >
      <input type="hidden" name="id" value={applicationId} />
      <input type="hidden" name="changeId" value={changeId} />
      <Button type="submit" variant="ghost" size="icon-xs" aria-label={`Remove ${label}`} title="Remove (recorded by mistake)" disabled={pending}>
        <Trash2 />
      </Button>
      {state.status === "error" && <p className="basis-full text-sm text-destructive">{state.message}</p>}
    </form>
  );
}

/** Sets or clears the day to follow up on an application. */
export function FollowUpForm({ applicationId, followUpOn }: { applicationId: number; followUpOn: string | null }) {
  const { state, formAction, pending, errors } = useFormState<FollowUpFormValues>(setFollowUpAction);
  const value = state.status === "error" ? state.submitted.followUpOn : (followUpOn ?? "");

  return (
    <form action={formAction} className="flex flex-wrap items-end gap-3">
      <input type="hidden" name="id" value={applicationId} />
      <div className="grid gap-1.5">
        <Label htmlFor="follow-up-on">Follow up on</Label>
        <Input {...errorProps("follow-up-on", errors.followUpOn)} name="followUpOn" type="date" defaultValue={value} className="w-40" />
        <FieldError id="follow-up-on" error={errors.followUpOn} />
      </div>
      <Button type="submit" variant="secondary" disabled={pending}>
        Save
      </Button>
      {followUpOn && (
        <Button type="submit" name="intent" value="clear" variant="ghost" disabled={pending}>
          Clear
        </Button>
      )}
      <SaveFeedback state={state} pending={pending} />
    </form>
  );
}

/** Edits an application's free-text notes. */
export function NotesForm({ applicationId, notes }: { applicationId: number; notes: string }) {
  const { state, formAction, pending } = useFormState<NotesFormValues>(saveNotesAction);
  const value = state.status === "error" ? state.submitted.notes : notes;

  return (
    <form action={formAction} className="grid gap-3">
      <input type="hidden" name="id" value={applicationId} />
      <Label htmlFor="application-notes" className="sr-only">Notes</Label>
      <Textarea
        id="application-notes"
        name="notes"
        defaultValue={value}
        rows={5}
        placeholder="Contacts, what was discussed, next steps…"
      />
      <div className="flex flex-wrap items-center gap-3">
        <Button type="submit" variant="secondary" disabled={pending}>
          {pending ? "Saving…" : "Save notes"}
        </Button>
        <SaveFeedback state={state} pending={pending} />
      </div>
    </form>
  );
}
