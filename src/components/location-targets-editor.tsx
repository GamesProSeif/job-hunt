"use client";

import { useRef, useState } from "react";
import { ArrowDownIcon, ArrowUpIcon, PlusIcon, Trash2Icon, XIcon } from "lucide-react";
import type { TargetErrors } from "@/app/leads/actions";
import { blankTarget, toTarget, type TargetFormValue, type WorkModesChoice } from "@/app/leads/preferences-form";
import { COUNTRY_CODES, countryName, CURRENCIES, currencyName, REGIONS, targetLabel, type SalaryPeriod } from "@/leads/locations";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { ComboboxField } from "@/components/combobox-field";
import { SelectField } from "@/components/select-field";
import { cn } from "@/lib/utils";

const KIND_OPTIONS = [
  { value: "remote", label: "Remote" },
  { value: "country", label: "Country" },
  { value: "city", label: "City" },
];
const WORK_MODE_OPTIONS: { value: WorkModesChoice; label: string }[] = [
  { value: "both", label: "On-site and hybrid" },
  { value: "on-site", label: "On-site only" },
  { value: "hybrid", label: "Hybrid only" },
];
const PERIOD_OPTIONS = [
  { value: "year", label: "Year" },
  { value: "month", label: "Month" },
];
const COUNTRY_OPTIONS = COUNTRY_CODES.map((code) => ({ value: code, label: countryName(code) })).sort((a, b) => a.label.localeCompare(b.label));
const CURRENCY_OPTIONS = CURRENCIES.map((code) => ({ value: code, label: `${code} · ${currencyName(code)}` }));

/** Whether a card has what its kind needs to be named. */
function isNameable(form: TargetFormValue): boolean {
  if (form.kind === "remote") return form.worldwide || form.regions.length + form.countries.length > 0;
  if (form.kind === "country") return form.country !== "";
  return form.country !== "" && form.city.trim() !== "";
}

/** The name a card would be saved under, or null while it is too incomplete to have one. */
function previewLabel(form: TargetFormValue): string | null {
  return isNameable(form) ? targetLabel(toTarget(form)) : null;
}

function FieldError({ id, message }: { id: string; message?: string }) {
  return message ? (
    <p id={id} className="text-sm text-destructive">
      {message}
    </p>
  ) : null;
}

type Card = { key: number; value: TargetFormValue };

type Props = {
  initial: TargetFormValue[];
  /** Errors from the last save, by card; replaced whenever a save returns a new set. */
  errors: TargetErrors;
  /** The error on the list as a whole, e.g. that there is no target. */
  listError?: string;
};

/**
 * The ordered location targets as cards: add, edit, reorder and remove them. The targets are submitted as JSON in one
 * hidden field, `locationTargets`.
 */
export function LocationTargetsEditor({ initial, errors: submittedErrors, listError }: Props) {
  const nextKey = useRef(initial.length);
  const [cards, setCards] = useState<Card[]>(() => initial.map((value, key) => ({ key, value })));
  // Each save's errors are shown until the card they are on is changed; a new save brings new ones.
  const [errors, setErrors] = useState(submittedErrors);
  const [seenErrors, setSeenErrors] = useState(submittedErrors);
  if (submittedErrors !== seenErrors) {
    setSeenErrors(submittedErrors);
    setErrors(submittedErrors);
  }

  const clearErrors = (position?: number) =>
    setErrors((current) => (position === undefined ? {} : Object.fromEntries(Object.entries(current).filter(([index]) => Number(index) !== position))));

  const edit = (position: number, changes: Partial<TargetFormValue>) => {
    setCards((current) => current.map((card, index) => (index === position ? { ...card, value: { ...card.value, ...changes } } : card)));
    clearErrors(position);
  };
  const move = (position: number, by: -1 | 1) => {
    setCards((current) => {
      const next = [...current];
      [next[position], next[position + by]] = [next[position + by], next[position]];
      return next;
    });
    clearErrors();
  };
  const remove = (position: number) => {
    setCards((current) => current.filter((_, index) => index !== position));
    clearErrors();
  };
  const add = () => setCards((current) => [...current, { key: nextKey.current++, value: blankTarget("remote") }]);

  return (
    <div className="grid grid-cols-[minmax(0,1fr)] gap-3">
      <input type="hidden" name="locationTargets" value={JSON.stringify(cards.map((card) => card.value))} />
      {cards.map((card, position) => (
        <TargetCard
          key={card.key}
          cardId={`target-${card.key}`}
          position={position}
          last={position === cards.length - 1}
          value={card.value}
          errors={errors[position] ?? {}}
          onChange={(changes) => edit(position, changes)}
          onMove={(by) => move(position, by)}
          onRemove={() => remove(position)}
        />
      ))}
      <FieldError id="preferences-locationTargets-error" message={listError} />
      <div>
        <Button type="button" variant="outline" size="sm" onClick={add}>
          <PlusIcon data-icon="inline-start" />
          Add target
        </Button>
      </div>
    </div>
  );
}

type CardProps = {
  cardId: string;
  position: number;
  last: boolean;
  value: TargetFormValue;
  errors: Record<string, string>;
  onChange: (changes: Partial<TargetFormValue>) => void;
  onMove: (by: -1 | 1) => void;
  onRemove: () => void;
};

function TargetCard({ cardId, position, last, value, errors, onChange, onMove, onRemove }: CardProps) {
  const label = previewLabel(value);
  const aria = (field: string) => ({
    "aria-invalid": errors[field] ? true : undefined,
    "aria-describedby": errors[field] ? `${cardId}-${field}-error` : undefined,
  });
  const error = (field: string) => <FieldError id={`${cardId}-${field}-error`} message={errors[field]} />;
  const inPerson = value.kind === "country" || value.kind === "city";

  return (
    <div className={cn("grid grid-cols-[minmax(0,1fr)] gap-3 rounded-lg border p-3", Object.keys(errors).length > 0 && "border-destructive")}>
      <div className="flex items-center gap-2">
        <p className="min-w-0 flex-1 truncate text-sm font-medium">
          <span className="text-muted-foreground">{position + 1}. </span>
          {label ?? "New target"}
        </p>
        <Button type="button" variant="ghost" size="icon-sm" disabled={position === 0} onClick={() => onMove(-1)} aria-label={`Move target ${position + 1} up`}>
          <ArrowUpIcon />
        </Button>
        <Button type="button" variant="ghost" size="icon-sm" disabled={last} onClick={() => onMove(1)} aria-label={`Move target ${position + 1} down`}>
          <ArrowDownIcon />
        </Button>
        <Button type="button" variant="ghost" size="icon-sm" onClick={onRemove} aria-label={`Remove target ${position + 1}`}>
          <Trash2Icon />
        </Button>
      </div>

      <div className="grid gap-3 sm:grid-cols-2">
        <div className="grid content-start gap-1.5">
          <Label htmlFor={`${cardId}-kind`}>Kind</Label>
          <SelectField id={`${cardId}-kind`} options={KIND_OPTIONS} value={value.kind} onValueChange={(kind) => onChange({ kind: kind as TargetFormValue["kind"] })} {...aria("kind")} />
          {error("kind")}
        </div>

        {inPerson && (
          <div className="grid content-start gap-1.5">
            <Label htmlFor={`${cardId}-country`}>Country</Label>
            <ComboboxField id={`${cardId}-country`} options={COUNTRY_OPTIONS} value={value.country} onValueChange={(country) => onChange({ country })} placeholder="Search countries" {...aria("country")} />
            {error("country")}
          </div>
        )}
        {value.kind === "city" && (
          <div className="grid content-start gap-1.5">
            <Label htmlFor={`${cardId}-city`}>City</Label>
            <Input id={`${cardId}-city`} value={value.city} onChange={(event) => onChange({ city: event.target.value })} placeholder="Cairo" {...aria("city")} />
            <p className="text-xs text-muted-foreground">Covers the city and its metropolitan area, not nearby cities; add those as their own targets.</p>
            {error("city")}
          </div>
        )}
        {inPerson && (
          <div className="grid content-start gap-1.5">
            <Label htmlFor={`${cardId}-workModes`}>Work mode</Label>
            <SelectField id={`${cardId}-workModes`} options={WORK_MODE_OPTIONS} value={value.workModes} onValueChange={(workModes) => onChange({ workModes: workModes as WorkModesChoice })} {...aria("workModes")} />
            {error("workModes")}
          </div>
        )}
      </div>

      {value.kind === "remote" && <RemotePlaces cardId={cardId} value={value} onChange={onChange} errors={errors} />}

      <div className="grid gap-3 sm:grid-cols-3">
        <div className="grid content-start gap-1.5">
          <Label htmlFor={`${cardId}-minAmount`}>Minimum salary (optional)</Label>
          <Input id={`${cardId}-minAmount`} value={value.minAmount} onChange={(event) => onChange({ minAmount: event.target.value })} inputMode="numeric" placeholder="No minimum" {...aria("minAmount")} />
          {error("minAmount")}
        </div>
        <div className="grid content-start gap-1.5">
          <Label htmlFor={`${cardId}-minCurrency`}>Currency</Label>
          <ComboboxField id={`${cardId}-minCurrency`} options={CURRENCY_OPTIONS} value={value.minCurrency} onValueChange={(minCurrency) => onChange({ minCurrency })} placeholder="Search currencies" {...aria("minCurrency")} />
          {error("minCurrency")}
        </div>
        <div className="grid content-start gap-1.5">
          <Label htmlFor={`${cardId}-minPeriod`}>Per</Label>
          <SelectField id={`${cardId}-minPeriod`} options={PERIOD_OPTIONS} value={value.minPeriod} onValueChange={(minPeriod) => onChange({ minPeriod: minPeriod as SalaryPeriod })} {...aria("minPeriod")} />
          {error("minPeriod")}
        </div>
      </div>
    </div>
  );
}

function RemotePlaces({ cardId, value, onChange, errors }: Pick<CardProps, "cardId" | "value" | "onChange" | "errors">) {
  const [added, setAdded] = useState(0);
  const places = errors.regions ?? errors.countries;
  return (
    <fieldset className="grid gap-2" aria-invalid={places || errors.worldwide ? true : undefined}>
      <legend className="mb-1.5 text-sm font-medium">Work from</legend>
      <label className="flex items-center gap-2 text-sm">
        <input
          type="checkbox"
          className="size-4"
          checked={value.worldwide}
          onChange={(event) => onChange(event.target.checked ? { worldwide: true, regions: [], countries: [] } : { worldwide: false })}
        />
        Worldwide
      </label>
      <FieldError id={`${cardId}-worldwide-error`} message={errors.worldwide} />
      <div className="flex flex-wrap gap-x-4 gap-y-1.5">
        {REGIONS.map((region) => (
          <label key={region} className="flex items-center gap-2 text-sm">
            <input
              type="checkbox"
              className="size-4"
              disabled={value.worldwide}
              checked={value.regions.includes(region)}
              onChange={(event) => onChange({ regions: event.target.checked ? [...value.regions, region] : value.regions.filter((chosen) => chosen !== region) })}
            />
            {region}
          </label>
        ))}
      </div>
      <FieldError id={`${cardId}-regions-error`} message={errors.regions} />
      <div className="grid gap-1.5">
        <Label htmlFor={`${cardId}-countries`}>Countries</Label>
        {value.countries.length > 0 && (
          <ul className="flex flex-wrap gap-1.5">
            {value.countries.map((code) => (
              <li key={code} className="flex items-center gap-1 rounded-md bg-muted py-0.5 pr-0.5 pl-2 text-sm">
                {countryName(code)}
                <Button type="button" variant="ghost" size="icon-xs" aria-label={`Remove ${countryName(code)}`} onClick={() => onChange({ countries: value.countries.filter((chosen) => chosen !== code) })}>
                  <XIcon />
                </Button>
              </li>
            ))}
          </ul>
        )}
        <ComboboxField
          // Remount after each pick, so the box is empty for the next one.
          key={added}
          id={`${cardId}-countries`}
          options={COUNTRY_OPTIONS.filter((option) => !value.countries.includes(option.value))}
          value=""
          onValueChange={(country) => {
            if (!country) return;
            setAdded((count) => count + 1);
            onChange({ countries: [...value.countries, country] });
          }}
          placeholder={value.worldwide ? "Worldwide is chosen" : "Add a country"}
          aria-invalid={errors.countries ? true : undefined}
          aria-describedby={errors.countries ? `${cardId}-countries-error` : undefined}
          disabled={value.worldwide}
        />
        <FieldError id={`${cardId}-countries-error`} message={errors.countries} />
      </div>
    </fieldset>
  );
}
