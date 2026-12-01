import Link from "next/link";

/** A stand-in until the setup wizard (import a CV, gap interview, job targets) is built: how to add a first CV today. */
export default function SetupPage() {
  return (
    <main className="max-w-2xl space-y-4">
      <h1 className="text-2xl font-semibold">Set up</h1>
      <p className="text-muted-foreground">
        Setup in the app is not built yet. Until it is, add your first CV from the command line: write it as JSON in the shape{" "}
        <code>yarn -s cv --help</code> shows, then store it.
      </p>
      <pre className="overflow-x-auto rounded-xl bg-card px-5 py-4 text-sm">
        <code>yarn -s cv create --name &quot;CV 1.0&quot; --file my-cv.json</code>
      </pre>
      <p className="text-muted-foreground">
        Then set your target roles in the <Link href="/leads" className="text-foreground underline underline-offset-4">leads</Link> search
        preferences. Your CV appears under <Link href="/cv" className="text-foreground underline underline-offset-4">CV versions</Link>.
      </p>
    </main>
  );
}
