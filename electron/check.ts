import { app } from "electron";
import fs from "node:fs";
import path from "node:path";
import { fetchJobDescription, readJobDescriptionFromHtml } from "../src/leads/job-description";
import { setPlatformServices } from "../src/platform/services";
import { createElectronServices } from "./browser-services";

/**
 * Run by `yarn electron:check` (scripts/check-electron.mts): prints every `<name>.html` in the folder given as the
 * last argument to `<name>.pdf` with the packaged app's Electron printer, and reads every `<name>.posting.html` with
 * its page reader (or opens the URL in every `<name>.posting.url`) into `<name>.posting.txt`, so the script can
 * compare them with the Playwright path.
 */
// argv is [electron, app folder, documents folder].
const dir = path.resolve(process.argv[2] ?? fail("No folder given."));
// Its Chromium profile goes beside the documents, not in the user's app-data folder.
app.setPath("userData", path.join(dir, "..", "user-data"));

function fail(message: string): never {
  console.error(message);
  app.exit(1);
  throw new Error(message);
}

async function main(): Promise<void> {
  // The hidden print and reader windows come and go; closing the last one must not end the check.
  app.on("window-all-closed", () => {});
  await app.whenReady();
  const services = createElectronServices({ tmpDir: path.join(dir, "tmp") });
  setPlatformServices(services);
  for (const file of fs.readdirSync(dir)) {
    const html = () => fs.readFileSync(path.join(dir, file), "utf8");
    if (file.endsWith(".posting.url")) {
      const text = await fetchJobDescription(html().trim()).catch((error: unknown) => `<error> ${String(error)}`);
      fs.writeFileSync(path.join(dir, file.replace(/\.url$/, ".txt")), text ?? "<null>");
    } else if (file.endsWith(".posting.html")) {
      const text = await readJobDescriptionFromHtml(html());
      fs.writeFileSync(path.join(dir, file.replace(/\.html$/, ".txt")), text ?? "<null>");
    } else if (file.endsWith(".html")) {
      fs.writeFileSync(path.join(dir, file.replace(/\.html$/, ".pdf")), await services.printPdf(html()));
    }
  }
  app.exit(0);
}

main().catch((error: unknown) => {
  console.error(error);
  app.exit(1);
});
