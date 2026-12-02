"use client";

import { Combobox } from "@base-ui/react/combobox";
import { CheckIcon, ChevronDownIcon } from "lucide-react";
import type { SelectOption } from "@/components/select-field";
import { cn } from "@/lib/utils";

type ComboboxFieldProps = {
  options: readonly SelectOption[];
  /** The chosen option's value; "" for none. */
  value: string;
  onValueChange: (value: string) => void;
  /** The input's id, for a `<label htmlFor>`. */
  id?: string;
  placeholder?: string;
  disabled?: boolean;
  className?: string;
  "aria-label"?: string;
  "aria-invalid"?: boolean;
  "aria-describedby"?: string;
};

/** A select you can type into to narrow its options, in the app's style, taking plain string options like `SelectField`. */
export function ComboboxField({ options, value, onValueChange, id, placeholder, disabled, className, ...aria }: ComboboxFieldProps) {
  const selected = options.find((option) => option.value === value) ?? null;
  return (
    <Combobox.Root
      items={options}
      disabled={disabled}
      value={selected}
      onValueChange={(next) => onValueChange((next as SelectOption | null)?.value ?? "")}
      itemToStringLabel={(option) => (option as SelectOption).label}
      isItemEqualToValue={(a, b) => (a as SelectOption).value === (b as SelectOption).value}
    >
      <div
        className={cn(
          "relative flex h-8 w-full items-center rounded-lg border border-input bg-transparent text-sm transition-colors focus-within:border-ring focus-within:ring-3 focus-within:ring-ring/50 has-[[aria-invalid=true]]:border-destructive dark:bg-input/30",
          disabled && "pointer-events-none opacity-50",
          className,
        )}
      >
        <Combobox.Input
          id={id}
          placeholder={placeholder}
          className="h-full min-w-0 flex-1 bg-transparent py-2 pr-1 pl-2.5 outline-none placeholder:text-muted-foreground"
          {...aria}
        />
        <Combobox.Trigger aria-label="Show options" className="flex h-full w-8 shrink-0 items-center justify-center text-muted-foreground">
          <ChevronDownIcon className="size-4" />
        </Combobox.Trigger>
      </div>
      <Combobox.Portal>
        <Combobox.Positioner sideOffset={4} className="isolate z-50">
          <Combobox.Popup className="w-(--anchor-width) min-w-36 origin-(--transform-origin) rounded-lg bg-popover text-popover-foreground shadow-md ring-1 ring-foreground/10 duration-100 data-open:animate-in data-open:fade-in-0 data-open:zoom-in-95 data-closed:animate-out data-closed:fade-out-0 data-closed:zoom-out-95">
            <Combobox.Empty className="p-3 text-sm text-muted-foreground empty:hidden">No match.</Combobox.Empty>
            <Combobox.List className="max-h-[min(18rem,var(--available-height))] overflow-y-auto overscroll-contain p-1 outline-0 data-empty:p-0">
              {(option: SelectOption) => (
                <Combobox.Item
                  key={option.value}
                  value={option}
                  className="relative flex w-full cursor-default items-center gap-1.5 rounded-md py-1 pr-8 pl-1.5 text-sm outline-hidden select-none data-highlighted:bg-accent data-highlighted:text-accent-foreground"
                >
                  <span className="flex-1">{option.label}</span>
                  <Combobox.ItemIndicator className="pointer-events-none absolute right-2 flex size-4 items-center justify-center">
                    <CheckIcon className="size-4" />
                  </Combobox.ItemIndicator>
                </Combobox.Item>
              )}
            </Combobox.List>
          </Combobox.Popup>
        </Combobox.Positioner>
      </Combobox.Portal>
    </Combobox.Root>
  );
}
