"use client";

import { createContext, useContext, useId, type ReactNode } from "react";
import { ArrowDown, ArrowUp, Plus, Trash2 } from "lucide-react";
import { issuesAt, moveItem } from "@/cv/draft";
import type { CvIssue } from "@/cv/schema";
import { Button } from "@/components/ui/button";
import { Field, FieldError, FieldLabel } from "@/components/ui/field";
import { Input } from "@/components/ui/input";
import { Textarea } from "@/components/ui/textarea";

/** Validation issues, and which fields may show theirs: those the user has left, or all after a save attempt. */
type IssuesContext = { issues: CvIssue[]; showAll: boolean; touched: ReadonlySet<string>; touch: (path: string) => void };

export const EditorIssues = createContext<IssuesContext>({ issues: [], showAll: false, touched: new Set(), touch: () => {} });

function useFieldIssues(path: string) {
  const { issues, showAll, touched, touch } = useContext(EditorIssues);
  const shown = showAll || touched.has(path) ? issuesAt(issues, path) : [];
  return { shown, touch: () => touch(path) };
}

/** Input styling for native `<select>`s. */
export const selectClassName =
  "h-8 w-full rounded-lg border border-input bg-transparent px-2 text-sm outline-none focus-visible:border-ring focus-visible:ring-3 focus-visible:ring-ring/50 aria-invalid:border-destructive dark:bg-input/30";

type TextFieldProps = {
  label: string;
  /** The field's path in the CV, e.g. `header.email`; its validation issues show under it. */
  path: string;
  value: string;
  onChange: (value: string) => void;
  multiline?: boolean;
  placeholder?: string;
  type?: string;
  className?: string;
  /** Hide the label visually (it is still read out). */
  hideLabel?: boolean;
  /** Values the input suggests as the user types; any other text is accepted too. */
  suggestions?: readonly string[];
};

/** A labelled text input (or text box) that shows the validation issues for its `path` once they may be shown. */
export function TextField({ label, path, value, onChange, multiline, placeholder, type, className, hideLabel, suggestions }: TextFieldProps) {
  const id = useId();
  const listId = useId();
  const { shown, touch } = useFieldIssues(path);
  const invalid = shown.length > 0 || undefined;
  const control = multiline ? (
    <Textarea id={id} value={value} rows={2} placeholder={placeholder} aria-invalid={invalid} onBlur={touch} onChange={(e) => onChange(e.target.value)} />
  ) : (
    <Input
      id={id}
      type={type}
      value={value}
      placeholder={placeholder}
      list={suggestions ? listId : undefined}
      aria-invalid={invalid}
      onBlur={touch}
      onChange={(e) => onChange(e.target.value)}
    />
  );
  return (
    <Field data-invalid={invalid} className={className}>
      <FieldLabel htmlFor={id} className={hideLabel ? "sr-only" : undefined}>
        {label}
      </FieldLabel>
      {control}
      {suggestions && (
        <datalist id={listId}>
          {suggestions.map((suggestion) => (
            <option key={suggestion} value={suggestion} />
          ))}
        </datalist>
      )}
      <FieldError errors={shown} />
    </Field>
  );
}

/** Up, down and remove buttons for the item at `index` of a list. */
export function ItemControls({ label, index, count, onMove, onRemove }: {
  label: string;
  index: number;
  count: number;
  onMove: (to: number) => void;
  onRemove: () => void;
}) {
  return (
    <div className="flex shrink-0 gap-0.5">
      <Button type="button" variant="ghost" size="icon-sm" aria-label={`Move ${label} up`} disabled={index === 0} onClick={() => onMove(index - 1)}>
        <ArrowUp />
      </Button>
      <Button
        type="button"
        variant="ghost"
        size="icon-sm"
        aria-label={`Move ${label} down`}
        disabled={index === count - 1}
        onClick={() => onMove(index + 1)}
      >
        <ArrowDown />
      </Button>
      <Button type="button" variant="ghost" size="icon-sm" aria-label={`Remove ${label}`} onClick={onRemove}>
        <Trash2 />
      </Button>
    </div>
  );
}

/** A small "+ Add …" button. */
export function AddButton({ children, onClick }: { children: ReactNode; onClick: () => void }) {
  return (
    <Button type="button" variant="outline" size="sm" onClick={onClick}>
      <Plus />
      {children}
    </Button>
  );
}

/**
 * Renders each item of `items` with controls to reorder and remove it, and calls `onChange` with the new list.
 * `renderItem` gets the item, its index and a setter for it.
 */
export function ListEditor<T>({ items, onChange, itemLabel, renderItem, className }: {
  items: T[];
  onChange: (items: T[]) => void;
  itemLabel: (index: number) => string;
  renderItem: (item: T, index: number, set: (item: T) => void, controls: ReactNode) => ReactNode;
  className?: string;
}) {
  return (
    <div className={className}>
      {items.map((item, index) => {
        const set = (next: T) => onChange(items.map((existing, i) => (i === index ? next : existing)));
        const controls = (
          <ItemControls
            label={itemLabel(index)}
            index={index}
            count={items.length}
            onMove={(to) => onChange(moveItem(items, index, to))}
            onRemove={() => onChange(items.filter((_, i) => i !== index))}
          />
        );
        // Items have no ids; index keys are safe because every input is controlled.
        return <div key={index}>{renderItem(item, index, set, controls)}</div>;
      })}
    </div>
  );
}

/** A list of bullets, each its own text box. */
export function BulletsEditor({ path, bullets, onChange }: { path: string; bullets: string[]; onChange: (bullets: string[]) => void }) {
  return (
    <div className="space-y-2">
      <ListEditor
        items={bullets}
        onChange={onChange}
        itemLabel={(i) => `bullet ${i + 1}`}
        className="space-y-2"
        renderItem={(bullet, i, set, controls) => (
          <div className="flex items-start gap-2">
            <TextField label={`Bullet ${i + 1}`} hideLabel multiline path={`${path}.${i}`} value={bullet} onChange={set} className="flex-1" />
            {controls}
          </div>
        )}
      />
      <AddButton onClick={() => onChange([...bullets, ""])}>Add bullet</AddButton>
    </div>
  );
}
