import { describe, expect, it } from "vitest";
import { sampleCv } from "@/cv/test-fixtures";
import { personalDetailsOf, redact } from "./redact";

const personal = personalDetailsOf([sampleCv]);

describe("redact", () => {
  it("removes the CV's name, email, phone and website wherever they appear", () => {
    const text = [
      "Error: Could not save the CV of Jane Doe <jane.doe@example.com>",
      "Header: +1 555 010 0199, janedoe.example.com",
      "Hello Jane, and DOE in capitals",
    ].join("\n");

    const redacted = redact(text, personal);

    for (const value of ["Jane", "Doe", "DOE", "jane.doe@example.com", "+1 555 010 0199", "janedoe.example.com"]) expect(redacted).not.toContain(value);
    expect(redacted).toContain("Error: Could not save the CV of");
  });

  it("removes emails, phone numbers and posting URLs it was not told about", () => {
    const text = [
      "Could not read the job description at https://boards.greenhouse.io/acme/jobs/123?gh_src=x: 404",
      "Contact: someone.else@corp.co.uk or (020) 7946 0958 or +44 20 7946 0958",
      "Run 12 started at 2026-12-04T10:00:00.000Z",
    ].join("\n");

    const redacted = redact(text);

    expect(redacted).not.toMatch(/greenhouse|someone\.else|7946/);
    expect(redacted).toContain("Run 12 started at 2026-12-04T10:00:00.000Z");
    expect(redacted).toContain("Could not read the job description at [url]: 404");
  });

  it("keeps the app's own local addresses, which say nothing about the user", () => {
    expect(redact("Request failed http://127.0.0.1:51234/applications/3")).toContain("http://127.0.0.1:51234/applications/3");
  });

  it("removes token-shaped strings and CLAUDE_CODE_OAUTH_TOKEN values", () => {
    const text = [
      "Invalid token sk-ant-oat01-AbC_123-xyz",
      "CLAUDE_CODE_OAUTH_TOKEN=abc123.def",
      '{"CLAUDE_CODE_OAUTH_TOKEN":"q9w8e7"}',
    ].join("\n");

    const redacted = redact(text);

    expect(redacted).not.toMatch(/AbC_123|abc123|q9w8e7/);
    expect(redacted).toContain("CLAUDE_CODE_OAUTH_TOKEN=[token]");
  });

  it("replaces the user's home folder in file paths, which carries their account name", () => {
    const redacted = redact("    at save (C:\\Users\\Jane Q Public\\AppData\\Roaming\\Job Hunt\\server\\x.js:1:2)\n    at /home/jqp/app/y.js:3:4");

    expect(redacted).not.toMatch(/Jane Q Public|jqp/);
    expect(redacted).toContain("~\\AppData\\Roaming");
  });

  it("does not take short or common words of a name for personal details", () => {
    expect(personalDetailsOf([{ ...sampleCv, header: { ...sampleCv.header, name: "Al de Souza" } }])).not.toContain("de");
  });
});
