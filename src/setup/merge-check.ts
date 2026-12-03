import type { Cv, CvSection } from "@/cv/schema";

const norm = (text: string) => text.trim().replace(/\s+/g, " ").toLowerCase();

/** What identifies an entry of a section: its organisation, name, title, skill group label or language. */
function entryKeys(section: CvSection): { key: string; label: string }[] {
  switch (section.kind) {
    case "summary":
      return [];
    case "experience":
    case "education":
      return section.entries.map((entry) => ({ key: norm(entry.organisation), label: entry.organisation }));
    case "projects":
      return section.entries.map((entry) => ({ key: norm(entry.name), label: entry.name }));
    case "skills":
      return section.groups.map((group) => ({ key: norm(group.label), label: group.label }));
    case "list":
      return section.entries.map((entry) => ({ key: norm(entry.title), label: entry.title }));
    case "languages":
      return section.entries.map((entry) => ({ key: norm(entry.language), label: entry.language }));
  }
}

/** How many bullets an entry has, for the sections whose entries have bullets. */
function bulletCounts(section: CvSection): Map<string, number[]> {
  const counts = new Map<string, number[]>();
  if (section.kind === "experience" || section.kind === "education" || section.kind === "projects" || section.kind === "list") {
    for (const entry of section.entries) {
      const key = norm("organisation" in entry ? entry.organisation : "name" in entry ? entry.name : entry.title);
      counts.set(key, [...(counts.get(key) ?? []), entry.bullets.length]);
    }
  }
  return counts;
}

const OPTIONAL_HEADER_FIELDS = ["phone", "location", "website", "linkedin", "github"] as const;

const entryLabel = (section: CvSection, key: string) => entryKeys(section).find((entry) => entry.key === key)?.label ?? key;

const sectionKey = (section: CvSection) => `${section.kind}:${norm(section.heading)}`;

/** The sections of `cv` by kind and heading, their entries together (two sections of one kind and heading are one). */
function indexSections(cv: Cv): Map<string, CvSection[]> {
  const sections = new Map<string, CvSection[]>();
  for (const section of cv.sections) sections.set(sectionKey(section), [...(sections.get(sectionKey(section)) ?? []), section]);
  return sections;
}

function count<T>(items: T[], keyOf: (item: T) => string): Map<string, number> {
  const counts = new Map<string, number>();
  for (const item of items) counts.set(keyOf(item), (counts.get(keyOf(item)) ?? 0) + 1);
  return counts;
}

/**
 * What `merged` removes from the master profile `before`, for the setup extraction run's merge rule (it adds and
 * updates, never removes): a section (by kind and heading), an entry (by its organisation, name, title or label, so
 * retitling a role or rewording bullets is an update) or a skill. Empty when nothing is removed or there was no
 * master profile. Each item reads as a line for the agent to fix.
 */
export function findRemovals(before: Cv | undefined, merged: Cv): string[] {
  if (!before) return [];
  const after = indexSections(merged);
  const removed: string[] = [];
  for (const field of OPTIONAL_HEADER_FIELDS) if (before.header[field] && !merged.header[field]) removed.push(`Header: ${field}`);
  for (const [key, olds] of indexSections(before)) {
    const news = after.get(key);
    if (!news) {
      removed.push(`Section "${olds[0].heading}"`);
      continue;
    }
    const kept = count(news.flatMap(entryKeys), (entry) => entry.key);
    for (const { key: entryKey, label } of olds.flatMap(entryKeys)) {
      const left = kept.get(entryKey) ?? 0;
      if (left > 0) kept.set(entryKey, left - 1);
      else removed.push(`${olds[0].heading}: "${label}"`);
    }
    // An entry that stays keeps its bullets (rewording one is an update; dropping one is not).
    const newBullets = new Map<string, number[]>();
    for (const section of news) for (const [key, list] of bulletCounts(section)) newBullets.set(key, [...(newBullets.get(key) ?? []), ...list]);
    for (const section of olds) {
      for (const [entryKey, list] of bulletCounts(section)) {
        const now = newBullets.get(entryKey) ?? [];
        list.forEach((was, i) => {
          if (i < now.length && now[i] < was) removed.push(`${section.heading}: "${entryLabel(section, entryKey)}" has ${now[i]} bullets, it had ${was}`);
        });
      }
    }
    // Skills inside the groups that stay.
    const oldGroups = olds.flatMap((s) => (s.kind === "skills" ? s.groups : []));
    const newGroups = news.flatMap((s) => (s.kind === "skills" ? s.groups : []));
    for (const group of oldGroups) {
      const same = newGroups.filter((g) => norm(g.label) === norm(group.label));
      if (same.length === 0) continue;
      const items = new Set(same.flatMap((g) => g.items.map(norm)));
      for (const item of group.items) if (!items.has(norm(item))) removed.push(`${olds[0].heading} / ${group.label}: "${item}"`);
    }
  }
  return removed;
}
