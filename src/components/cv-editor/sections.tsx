"use client";

import { useId, type ReactNode } from "react";
import {
  HEADER_FIELDS,
  LANGUAGE_PROFICIENCIES,
  newEntry,
  newLanguage,
  newListEntry,
  newProject,
  newSkillGroup,
  type DateDraft,
  type EndDateDraft,
  type EntryDraft,
  type HeaderDraft,
  type LanguageDraft,
  type ListEntryDraft,
  type ProjectDraft,
  type SectionDraft,
  type SkillGroupDraft,
} from "@/cv/draft";
import { Field, FieldLabel } from "@/components/ui/field";
import { AddButton, BulletsEditor, ListEditor, TextField, selectClassName } from "./fields";

const HEADER_INPUTS: Record<keyof HeaderDraft, { label: string; type?: string; placeholder?: string }> = {
  name: { label: "Name" },
  title: { label: "Title" },
  email: { label: "Email", type: "email" },
  phone: { label: "Phone (optional)" },
  location: { label: "Location (optional)" },
  website: { label: "Website (optional)", placeholder: "example.com" },
  linkedin: { label: "LinkedIn (optional)", placeholder: "linkedin.com/in/…" },
  github: { label: "GitHub (optional)", placeholder: "github.com/…" },
};

/** The CV's name, title and contact details. */
export function HeaderEditor({ header, onChange }: { header: HeaderDraft; onChange: (header: HeaderDraft) => void }) {
  return (
    <div className="grid gap-3 sm:grid-cols-2">
      {HEADER_FIELDS.map((field) => (
        <TextField
          key={field}
          label={HEADER_INPUTS[field].label}
          path={`header.${field}`}
          type={HEADER_INPUTS[field].type}
          placeholder={HEADER_INPUTS[field].placeholder}
          value={header[field]}
          onChange={(value) => onChange({ ...header, [field]: value })}
        />
      ))}
    </div>
  );
}

const MONTHS = ["Jan", "Feb", "Mar", "Apr", "May", "Jun", "Jul", "Aug", "Sep", "Oct", "Nov", "Dec"];

function DateFields({ label, path, date, onChange, children }: {
  label: string;
  path: string;
  date: DateDraft;
  onChange: (date: DateDraft) => void;
  children?: ReactNode;
}) {
  const monthId = useId();
  return (
    <fieldset className="space-y-1.5">
      <legend className="text-sm font-medium">{label}</legend>
      <div className="flex items-start gap-2">
        <Field className="w-24 shrink-0">
          <FieldLabel htmlFor={monthId} className="sr-only">
            {label} month
          </FieldLabel>
          <select id={monthId} className={selectClassName} value={date.month} onChange={(e) => onChange({ ...date, month: e.target.value })}>
            <option value="">No month</option>
            {MONTHS.map((month, i) => (
              <option key={month} value={String(i + 1)}>
                {month}
              </option>
            ))}
          </select>
        </Field>
        <TextField
          label={`${label} year`}
          hideLabel
          path={`${path}.year`}
          placeholder="Year"
          value={date.year}
          onChange={(year) => onChange({ ...date, year })}
          className="w-24"
        />
        {children}
      </div>
    </fieldset>
  );
}

function EndDateFields({ path, end, onChange }: { path: string; end: EndDateDraft; onChange: (end: EndDateDraft) => void }) {
  const presentId = useId();
  const present = (
    <label htmlFor={presentId} className="flex h-8 items-center gap-1.5 text-sm">
      <input id={presentId} type="checkbox" checked={end.present} onChange={(e) => onChange({ ...end, present: e.target.checked })} />
      Present
    </label>
  );
  if (end.present) {
    return (
      <fieldset className="space-y-1.5">
        <legend className="text-sm font-medium">End</legend>
        {present}
      </fieldset>
    );
  }
  return (
    <DateFields label="End" path={path} date={end} onChange={(date) => onChange({ ...end, ...date })}>
      {present}
    </DateFields>
  );
}

function EntryEditor({ path, entry, onChange, controls }: { path: string; entry: EntryDraft; onChange: (entry: EntryDraft) => void; controls: ReactNode }) {
  return (
    <div className="space-y-3 rounded-lg border bg-background p-3">
      <div className="flex items-start gap-2">
        <div className="grid flex-1 gap-3 sm:grid-cols-2">
          <TextField label="Organisation" path={`${path}.organisation`} value={entry.organisation} onChange={(organisation) => onChange({ ...entry, organisation })} />
          <TextField label="Location (optional)" path={`${path}.location`} value={entry.location} onChange={(location) => onChange({ ...entry, location })} />
          <TextField label="Title" path={`${path}.title`} value={entry.title} onChange={(title) => onChange({ ...entry, title })} className="sm:col-span-2" />
        </div>
        {controls}
      </div>
      <div className="flex flex-wrap gap-x-6 gap-y-3">
        <DateFields label="Start" path={`${path}.start`} date={entry.start} onChange={(start) => onChange({ ...entry, start })} />
        <EndDateFields path={`${path}.end`} end={entry.end} onChange={(end) => onChange({ ...entry, end })} />
      </div>
      <BulletsEditor path={`${path}.bullets`} bullets={entry.bullets} onChange={(bullets) => onChange({ ...entry, bullets })} />
    </div>
  );
}

function ListEntryEditor({ path, entry, onChange, controls }: {
  path: string;
  entry: ListEntryDraft;
  onChange: (entry: ListEntryDraft) => void;
  controls: ReactNode;
}) {
  return (
    <div className="space-y-3 rounded-lg border bg-background p-3">
      <div className="flex items-start gap-2">
        <div className="grid flex-1 gap-3 sm:grid-cols-2">
          <TextField label="Title" path={`${path}.title`} value={entry.title} onChange={(title) => onChange({ ...entry, title })} />
          <TextField
            label="Subtitle (optional)"
            path={`${path}.subtitle`}
            placeholder="Issuer, organisation, …"
            value={entry.subtitle}
            onChange={(subtitle) => onChange({ ...entry, subtitle })}
          />
        </div>
        {controls}
      </div>
      <div className="flex flex-wrap gap-x-6 gap-y-3">
        <DateFields label="Date or start (optional)" path={`${path}.start`} date={entry.start} onChange={(start) => onChange({ ...entry, start })} />
        <EndDateFields path={`${path}.end`} end={entry.end} onChange={(end) => onChange({ ...entry, end })} />
      </div>
      <BulletsEditor path={`${path}.bullets`} bullets={entry.bullets} onChange={(bullets) => onChange({ ...entry, bullets })} />
    </div>
  );
}

function LanguageEditor({ path, language, onChange, controls }: {
  path: string;
  language: LanguageDraft;
  onChange: (language: LanguageDraft) => void;
  controls: ReactNode;
}) {
  return (
    <div className="flex items-start gap-2">
      <div className="grid flex-1 gap-3 sm:grid-cols-2">
        <TextField label="Language" path={`${path}.language`} value={language.language} onChange={(value) => onChange({ ...language, language: value })} />
        <TextField
          label="Proficiency (optional)"
          path={`${path}.proficiency`}
          placeholder="Native, Fluent, B2, …"
          suggestions={LANGUAGE_PROFICIENCIES}
          value={language.proficiency}
          onChange={(proficiency) => onChange({ ...language, proficiency })}
        />
      </div>
      {controls}
    </div>
  );
}

function ProjectEditor({ path, project, onChange, controls }: {
  path: string;
  project: ProjectDraft;
  onChange: (project: ProjectDraft) => void;
  controls: ReactNode;
}) {
  return (
    <div className="space-y-3 rounded-lg border bg-background p-3">
      <div className="flex items-start gap-2">
        <div className="grid flex-1 gap-3 sm:grid-cols-2">
          <TextField label="Name" path={`${path}.name`} value={project.name} onChange={(name) => onChange({ ...project, name })} />
          <TextField label="URL (optional)" path={`${path}.url`} value={project.url} onChange={(url) => onChange({ ...project, url })} />
        </div>
        {controls}
      </div>
      <BulletsEditor path={`${path}.bullets`} bullets={project.bullets} onChange={(bullets) => onChange({ ...project, bullets })} />
    </div>
  );
}

function SkillGroupEditor({ path, group, onChange, controls }: {
  path: string;
  group: SkillGroupDraft;
  onChange: (group: SkillGroupDraft) => void;
  controls: ReactNode;
}) {
  return (
    <div className="flex items-start gap-2">
      <div className="grid flex-1 gap-3 sm:grid-cols-[12rem_1fr]">
        <TextField label="Label" path={`${path}.label`} value={group.label} onChange={(label) => onChange({ ...group, label })} />
        <TextField
          label="Items, separated by commas"
          path={`${path}.items`}
          value={group.items}
          onChange={(items) => onChange({ ...group, items })}
          placeholder="Python, TypeScript, SQL"
        />
      </div>
      {controls}
    </div>
  );
}

/** The fields of one section, by its kind. */
export function SectionBodyEditor({ path, section, onChange }: { path: string; section: SectionDraft; onChange: (section: SectionDraft) => void }) {
  switch (section.kind) {
    case "summary":
      return <TextField label="Summary" path={`${path}.text`} multiline value={section.text} onChange={(text) => onChange({ ...section, text })} />;
    case "experience":
    case "education":
      return (
        <div className="space-y-3">
          <ListEditor
            items={section.entries}
            onChange={(entries) => onChange({ ...section, entries })}
            itemLabel={(i) => `entry ${i + 1}`}
            className="space-y-3"
            renderItem={(entry, i, set, controls) => <EntryEditor path={`${path}.entries.${i}`} entry={entry} onChange={set} controls={controls} />}
          />
          <AddButton onClick={() => onChange({ ...section, entries: [...section.entries, newEntry()] })}>Add entry</AddButton>
        </div>
      );
    case "projects":
      return (
        <div className="space-y-3">
          <ListEditor
            items={section.entries}
            onChange={(entries) => onChange({ ...section, entries })}
            itemLabel={(i) => `project ${i + 1}`}
            className="space-y-3"
            renderItem={(project, i, set, controls) => (
              <ProjectEditor path={`${path}.entries.${i}`} project={project} onChange={set} controls={controls} />
            )}
          />
          <AddButton onClick={() => onChange({ ...section, entries: [...section.entries, newProject()] })}>Add project</AddButton>
        </div>
      );
    case "skills":
      return (
        <div className="space-y-3">
          <ListEditor
            items={section.groups}
            onChange={(groups) => onChange({ ...section, groups })}
            itemLabel={(i) => `skill group ${i + 1}`}
            className="space-y-3"
            renderItem={(group, i, set, controls) => <SkillGroupEditor path={`${path}.groups.${i}`} group={group} onChange={set} controls={controls} />}
          />
          <AddButton onClick={() => onChange({ ...section, groups: [...section.groups, newSkillGroup()] })}>Add skill group</AddButton>
        </div>
      );
    case "list":
      return (
        <div className="space-y-3">
          <ListEditor
            items={section.entries}
            onChange={(entries) => onChange({ ...section, entries })}
            itemLabel={(i) => `entry ${i + 1}`}
            className="space-y-3"
            renderItem={(entry, i, set, controls) => (
              <ListEntryEditor path={`${path}.entries.${i}`} entry={entry} onChange={set} controls={controls} />
            )}
          />
          <AddButton onClick={() => onChange({ ...section, entries: [...section.entries, newListEntry()] })}>Add entry</AddButton>
        </div>
      );
    case "languages":
      return (
        <div className="space-y-3">
          <ListEditor
            items={section.entries}
            onChange={(entries) => onChange({ ...section, entries })}
            itemLabel={(i) => `language ${i + 1}`}
            className="space-y-3"
            renderItem={(language, i, set, controls) => (
              <LanguageEditor path={`${path}.entries.${i}`} language={language} onChange={set} controls={controls} />
            )}
          />
          <AddButton onClick={() => onChange({ ...section, entries: [...section.entries, newLanguage()] })}>Add language</AddButton>
        </div>
      );
  }
}
