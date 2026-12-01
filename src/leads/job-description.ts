import type { Page } from "playwright";
import { sharedBrowser } from "@/cv/render-pdf";

/** Shorter than this, the text is a loading screen or an error page, not a job description. */
const MIN_LENGTH = 100;
const TIMEOUT_MS = 20_000;
/** How long to let a script-rendered posting settle after it loads. */
const SETTLE_MS = 5_000;

/**
 * Evaluated in the page: the job description as rendered text, from the posting's schema.org JobPosting data when it
 * has one (most applicant tracking systems publish it), else from the page's main content without its navigation.
 * Plain JavaScript in a string, so no transpiler adds helpers (such as esbuild's `__name`) the page does not have.
 */
const READ_IN_PAGE = `(() => {
  const found = [];
  for (const script of document.querySelectorAll('script[type="application/ld+json"]')) {
    try {
      found.push(JSON.parse(script.textContent || ""));
    } catch {
      // Not valid JSON: skip it.
    }
  }
  let description = null;
  while (found.length && description === null) {
    const item = found.shift();
    if (Array.isArray(item)) found.push(...item);
    else if (item && typeof item === "object") {
      const type = item["@type"];
      const isJobPosting = type === "JobPosting" || (Array.isArray(type) && type.includes("JobPosting"));
      if (isJobPosting && typeof item.description === "string") description = item.description;
      else if (item["@graph"]) found.push(item["@graph"]);
    }
  }

  if (description !== null) {
    // Rendered off-screen so innerText lays it out into lines. Some sites escape the HTML once more.
    const holder = document.createElement("div");
    holder.style.cssText = "position:absolute;left:-100000px;top:0;width:800px";
    document.body.append(holder);
    holder.innerHTML = description;
    if (/<\\/?(p|li|ul|br|div|h\\d)\\b/i.test(holder.textContent || "")) holder.innerHTML = holder.textContent || "";
    return holder.innerText;
  }

  for (const chrome of document.querySelectorAll("script, style, noscript, template, nav, header, footer, aside")) chrome.remove();
  // ".fatitem .commtext" is a Hacker News comment, as in its "Who is hiring" threads.
  const main = document.querySelector("main, [role=main], article, .fatitem .commtext") || document.body;
  return main.innerText;
})()`;

/** One line per paragraph or bullet; null when too short to be a job description. */
function tidy(text: string): string | null {
  const lines = text
    .split("\n")
    .map((line) => line.replace(/\s+/g, " ").trim())
    .filter(Boolean);
  const tidied = lines.join("\n");
  return tidied.length >= MIN_LENGTH ? tidied : null;
}

async function withPage<T>(read: (page: Page) => Promise<T>): Promise<T> {
  const context = await (await sharedBrowser()).newContext({ javaScriptEnabled: true });
  try {
    const page = await context.newPage();
    page.setDefaultTimeout(TIMEOUT_MS);
    return await read(page);
  } finally {
    await context.close();
  }
}

/** The job description in a posting page's HTML; null when it has none to speak of. Scripts in it do not run. */
export async function readJobDescriptionFromHtml(html: string): Promise<string | null> {
  return withPage(async (page) => {
    await page.route("**/*", (route) => route.abort());
    await page.setContent(html, { waitUntil: "domcontentloaded" });
    return tidy(await page.evaluate<string>(READ_IN_PAGE));
  });
}

/**
 * Open a job posting in headless Chromium (so script-rendered postings work) and read its job description; null when
 * the page has none to speak of. Throws when the page cannot be loaded.
 */
export async function fetchJobDescription(postingUrl: string): Promise<string | null> {
  return withPage(async (page) => {
    const response = await page.goto(postingUrl, { waitUntil: "domcontentloaded" });
    if (response && !response.ok()) throw new Error(`The posting answered ${response.status()} ${response.statusText()}`);
    await page.waitForLoadState("networkidle", { timeout: SETTLE_MS }).catch(() => {
      // Still busy (analytics, chat widgets): read what has rendered.
    });
    return tidy(await page.evaluate<string>(READ_IN_PAGE));
  });
}
