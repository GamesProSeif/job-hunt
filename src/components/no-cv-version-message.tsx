import { NoCvYet } from "./no-cv-yet";

/** Shown where a cover letter needs a CV version for its name and contact details, and there is none. */
export function NoCvVersionMessage() {
  return <NoCvYet>A cover letter takes your name and contact details from your CV, and there is none yet.</NoCvYet>;
}
