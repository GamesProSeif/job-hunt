import { afterAll, describe, expect, it } from "vitest";
import { closePdfRenderer } from "@/cv/render-pdf";
import { readJobDescriptionFromHtml } from "./job-description";

afterAll(closePdfRenderer);

const responsibilities = Array.from({ length: 4 }, (_, i) => `Ship LLM feature number ${i + 1} to production.`);

describe("reading a job description from a posting page", () => {
  it("prefers the posting's JobPosting data, keeping its paragraphs and bullets as lines", async () => {
    const description = `<p>Acme builds AI tools for lawyers.</p><h3>What you will do</h3><ul>${responsibilities
      .map((item) => `<li>${item}</li>`)
      .join("")}</ul>`;
    const html = `<html><head><script type="application/ld+json">${JSON.stringify({
      "@context": "https://schema.org",
      "@graph": [{ "@type": "Organization", name: "Acme" }, { "@type": "JobPosting", title: "AI Engineer", description }],
    })}</script></head><body><nav>Jobs · About · Blog</nav><main>Apply now</main></body></html>`;

    const text = await readJobDescriptionFromHtml(html);

    expect(text).toBe(["Acme builds AI tools for lawyers.", "What you will do", ...responsibilities].join("\n"));
  });

  it("reads a description whose HTML the site escaped once more", async () => {
    const escaped = `&lt;p&gt;Acme builds AI tools.&lt;/p&gt;&lt;ul&gt;${responsibilities.map((item) => `&lt;li&gt;${item}&lt;/li&gt;`).join("")}&lt;/ul&gt;`;
    const html = `<script type="application/ld+json">${JSON.stringify({ "@type": "JobPosting", description: escaped })}</script>`;

    expect(await readJobDescriptionFromHtml(html)).toBe(["Acme builds AI tools.", ...responsibilities].join("\n"));
  });

  it("falls back to the page's main content, leaving out navigation, footer and scripts", async () => {
    const html = `<html><body>
      <header>Acme careers</header><nav>Jobs · About</nav>
      <main><h1>AI Engineer</h1><p>Remote, EMEA.</p><ul>${responsibilities.map((item) => `<li>${item}</li>`).join("")}</ul>
        <script>console.log("tracking")</script></main>
      <footer>© Acme</footer></body></html>`;

    const text = await readJobDescriptionFromHtml(html);

    expect(text).toBe(["AI Engineer", "Remote, EMEA.", ...responsibilities].join("\n"));
  });

  it("reads a Hacker News comment, as in its Who is hiring threads, without the site's header", async () => {
    const html = `<table><tr><td><a href="news">Hacker News</a> new | past | comments</td></tr>
      <tr><td><table class="fatitem"><tr><td>robz75 28 days ago | parent | on: Ask HN: Who is hiring?</td></tr>
      <tr><td><div class="commtext">Acme | AI Engineer | REMOTE<p>${responsibilities.join("</p><p>")}</p></div></td></tr></table></td></tr></table>`;

    expect(await readJobDescriptionFromHtml(html)).toBe(["Acme | AI Engineer | REMOTE", ...responsibilities].join("\n"));
  });

  it("gives null for a page with too little text to be a job description", async () => {
    expect(await readJobDescriptionFromHtml("<html><body><main>Loading…</main></body></html>")).toBeNull();
  });
});
