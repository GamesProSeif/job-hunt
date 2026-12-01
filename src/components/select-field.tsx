"use client";

import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select";
import { cn } from "@/lib/utils";

/** One choice in a `SelectField`. A `value` of "" is the "no choice" option (e.g. "All channels", "None"). */
export type SelectOption = { value: string; label: string };

type SelectFieldProps = {
  options: readonly SelectOption[];
  /** The trigger's id, for a `<label htmlFor>`. */
  id?: string;
  /** Submitted with the form, like a native select's name; "" when the "no choice" option is picked. */
  name?: string;
  /** Uncontrolled initial value. Unlike a native select, a form reset does not restore it: remount (a `key`) instead. */
  defaultValue?: string;
  value?: string;
  onValueChange?: (value: string) => void;
  className?: string;
  "aria-label"?: string;
  "aria-invalid"?: boolean;
  "aria-describedby"?: string;
};

// Base UI's select holds null, not "", for "nothing chosen"; the app's forms and state use "".
const toSelect = (value: string | undefined) => (value === undefined ? undefined : value === "" ? null : value);

/** A select in the app's style (shadcn's, on Base UI) taking plain string options, usable in forms like a native one. */
export function SelectField({ options, id, name, defaultValue, value, onValueChange, className, ...aria }: SelectFieldProps) {
  const items = options.map((option) => ({ value: option.value === "" ? null : option.value, label: option.label }));
  return (
    <Select
      items={items}
      name={name}
      defaultValue={toSelect(defaultValue)}
      value={toSelect(value)}
      onValueChange={onValueChange && ((next) => onValueChange((next as string | null) ?? ""))}
    >
      <SelectTrigger id={id} className={cn("w-full", className)} {...aria}>
        <SelectValue />
      </SelectTrigger>
      <SelectContent>
        {items.map((item) => (
          <SelectItem key={item.value ?? ""} value={item.value}>
            {item.label}
          </SelectItem>
        ))}
      </SelectContent>
    </Select>
  );
}
