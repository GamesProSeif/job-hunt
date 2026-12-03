import { describe, expect, it } from "vitest";
import { checkReleaseTag } from "./release-tag";

describe("the release check", () => {
  it("accepts a v-tag matching package.json's version on a commit on main", () => {
    expect(checkReleaseTag({ tag: "v1.2.3", version: "1.2.3", onMain: true })).toEqual([]);
  });

  it("refuses a tag that does not match the version, or lacks the v", () => {
    expect(checkReleaseTag({ tag: "v1.2.4", version: "1.2.3", onMain: true })).toEqual([expect.stringContaining("does not match package.json's version 1.2.3")]);
    expect(checkReleaseTag({ tag: "1.2.3", version: "1.2.3", onMain: true })).toHaveLength(1);
  });

  it("refuses a tag on a commit that is not on main", () => {
    expect(checkReleaseTag({ tag: "v1.2.3", version: "1.2.3", onMain: false })).toEqual([expect.stringContaining("not on main")]);
  });
});
