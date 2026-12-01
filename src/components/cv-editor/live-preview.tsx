"use client";

import { useEffect, useRef, useState } from "react";
import { estimatePageCount, harvardDocument } from "@/cv/harvard";

/** The margin `harvardCss` puts around the page on screen. */
const BODY_MARGIN_PX = 16;
/** Rendered width of the preview document: an A4 page (210mm) plus its side margins. */
const DOCUMENT_WIDTH_PX = (210 / 25.4) * 96 + 2 * BODY_MARGIN_PX;

type Props = {
  /** Body markup in the Harvard style: a CV (`harvardMarkup`) or a cover letter (`coverLetterMarkup`), in a `main.cv`. */
  markup: string;
  /** CSS of the document's own, on top of the Harvard CSS (a cover letter's). */
  css?: string;
  title: string;
  fontCss: string;
  /** Called with the estimated page count each time the preview is measured. */
  onPageCount?: (pages: number) => void;
};

/**
 * A CV or cover letter rendered in the Harvard style, updated in place as `markup` changes (the iframe loads once,
 * so typing doesn't reload fonts or flicker). Scaled to fit its column. Reports the estimated page count.
 */
export function LivePreview({ markup, css, title, fontCss, onPageCount }: Props) {
  const frame = useRef<HTMLIFrameElement>(null);
  const container = useRef<HTMLDivElement>(null);
  const [srcDoc] = useState(() => harvardDocument({ title, fontCss, body: "", css }));
  const [height, setHeight] = useState(0);
  const [scale, setScale] = useState(1);

  useEffect(() => {
    const element = container.current;
    if (!element) return;
    const observer = new ResizeObserver(([entry]) => setScale(Math.min(1, entry.contentRect.width / DOCUMENT_WIDTH_PX)));
    observer.observe(element);
    return () => observer.disconnect();
  }, []);

  useEffect(() => {
    const iframe = frame.current;
    if (!iframe) return;
    let cancelled = false;
    function render() {
      const doc = iframe!.contentDocument;
      if (cancelled || !doc) return;
      doc.body.innerHTML = markup;
      // Measure once the fonts are in, since they set the line heights.
      void doc.fonts.ready.then(() => {
        if (cancelled) return;
        const content = doc.querySelector("main.cv");
        if (content) onPageCount?.(estimatePageCount(content.getBoundingClientRect().height));
        // The body's own height, not the document's scroll height, which never drops below the iframe's.
        setHeight(Math.ceil(doc.body.getBoundingClientRect().height) + 2 * BODY_MARGIN_PX);
      });
    }
    // A server-rendered iframe may have loaded before React hydrated, so check rather than only listen for `load`.
    const doc = iframe.contentDocument;
    if (doc?.URL === "about:srcdoc" && doc.readyState === "complete") render();
    else iframe.addEventListener("load", render);
    return () => {
      cancelled = true;
      iframe.removeEventListener("load", render);
    };
  }, [markup, onPageCount]);

  return (
    <div ref={container} className="overflow-hidden rounded-md border bg-[#e5e5e5]" style={{ height: height ? height * scale : undefined }}>
      <iframe
        ref={frame}
        title={`Live ${title.toLowerCase()}`}
        srcDoc={srcDoc}
        className="origin-top-left border-0"
        style={{ width: DOCUMENT_WIDTH_PX, height: height || 1200, transform: `scale(${scale})` }}
      />
    </div>
  );
}
