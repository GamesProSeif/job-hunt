"use client";

import { useId } from "react";
import { cn } from "@/lib/utils";

/** The app's logo: a briefcase with a tick and rising bars. The same drawing is `src/app/icon.svg` and `electron/icon.png`. */
export function Logo({ className }: { className?: string }) {
  // Mask and clip ids must be unique on the page, which can show the logo more than once.
  const id = useId();
  const cutouts = `${id}-cutouts`;
  const barsCutout = `${id}-bars`;
  const bounds = `${id}-bounds`;
  return (
    <svg viewBox="128 132 256 256" className={cn("size-6 shrink-0", className)} aria-hidden="true">
      <defs>
        <mask id={cutouts}>
          <rect width="512" height="512" fill="white" />
          <path d="M 192 252 L 222 282 L 325 179" fill="none" stroke="black" strokeWidth="46" strokeLinecap="round" strokeLinejoin="round" />
          <rect x="190" y="302" width="54" height="70" rx="12" fill="black" />
          <rect x="242" y="268" width="54" height="104" rx="12" fill="black" />
          <rect x="294" y="232" width="54" height="140" rx="12" fill="black" />
          <line x1="252" y1="382" x2="395" y2="239" stroke="black" strokeWidth="34" strokeLinecap="round" />
          <line x1="296" y1="382" x2="395" y2="283" stroke="black" strokeWidth="34" strokeLinecap="round" />
        </mask>
        <mask id={barsCutout}>
          <rect width="512" height="512" fill="white" />
          <line x1="252" y1="382" x2="395" y2="239" stroke="black" strokeWidth="34" strokeLinecap="round" />
          <line x1="296" y1="382" x2="395" y2="283" stroke="black" strokeWidth="34" strokeLinecap="round" />
        </mask>
        <clipPath id={bounds}>
          <rect x="148" y="196" width="216" height="162" rx="24" />
        </clipPath>
      </defs>
      <g fill="none" stroke="#489389" strokeWidth="20" strokeLinecap="round" strokeLinejoin="round" mask={`url(#${cutouts})`}>
        <path d="M 218 196 L 218 176 A 14 14 0 0 1 232 162 L 280 162 A 14 14 0 0 1 294 176 L 294 196" />
        <rect x="148" y="196" width="216" height="162" rx="24" />
      </g>
      <path d="M 192 252 L 222 282 L 302 202 C 314 190 310 162 284 162 L 232 162" fill="none" stroke="#489389" strokeWidth="20" strokeLinecap="round" strokeLinejoin="round" />
      <g fill="#489389" mask={`url(#${barsCutout})`} clipPath={`url(#${bounds})`}>
        <rect x="200" y="312" width="34" height="60" rx="6" />
        <rect x="252" y="278" width="34" height="94" rx="6" />
        <rect x="304" y="242" width="34" height="130" rx="6" />
      </g>
      <g stroke="#489389" strokeWidth="18" strokeLinecap="round" clipPath={`url(#${bounds})`}>
        <line x1="252" y1="382" x2="395" y2="239" />
        <line x1="296" y1="382" x2="395" y2="283" />
      </g>
    </svg>
  );
}
