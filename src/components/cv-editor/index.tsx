"use client";

import dynamic from "next/dynamic";

/**
 * The CV editor, rendered in the browser only: it restores unsaved drafts from local storage as it starts,
 * and its preview measures the CV in an iframe.
 */
export const CvEditor = dynamic(() => import("./cv-editor").then((m) => m.CvEditor), {
  ssr: false,
  loading: () => <p className="text-muted-foreground">Loading editor…</p>,
});
