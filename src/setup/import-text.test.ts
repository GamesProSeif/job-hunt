import { describe, expect, it } from "vitest";
import { joinImportedText } from "./import-text";

describe("joining the imported text", () => {
  it("joins the file's text and the pasted text into one, the file's first", () => {
    expect(joinImportedText("From the file\n", "  Pasted from LinkedIn ")).toBe("From the file\n\nPasted from LinkedIn");
  });

  it("takes either alone", () => {
    expect(joinImportedText("File only", "  ")).toBe("File only");
    expect(joinImportedText(undefined, "Pasted only")).toBe("Pasted only");
  });

  it("is nothing when both are blank", () => {
    expect(joinImportedText(undefined, " \n ")).toBeUndefined();
  });
});
