// The CV CLI for AI agents: `yarn -s cv --help`. Logic lives in src/cli; this file wires it to the process.
import { databasePath, openDb } from "../src/db/client";
import { closePdfRenderer } from "../src/cv/render-pdf";
import { parseCvArgs } from "../src/cli/cv-args";
import { runCvCommand } from "../src/cli/cv-commands";

async function readStdin(): Promise<string> {
  if (process.stdin.isTTY) return "";
  const chunks: Buffer[] = [];
  for await (const chunk of process.stdin) chunks.push(chunk as Buffer);
  return Buffer.concat(chunks).toString("utf8");
}

const command = parseCvArgs(process.argv.slice(2));
try {
  process.exitCode = await runCvCommand(command, {
    db: openDb(databasePath()),
    readStdin,
    stdout: (text) => process.stdout.write(text),
    stderr: (text) => process.stderr.write(text),
  });
} finally {
  await closePdfRenderer();
}
