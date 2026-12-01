import { LoadingBlock } from "@/components/loading-block";
import Link from "next/link";
import { Suspense } from "react";
import { connection } from "next/server";
import { getDb } from "@/db/client";
import { cvVersionOverview } from "@/cv/manage-versions";
import { NoCvYet } from "@/components/no-cv-yet";
import { DuplicateVersionButton } from "@/components/duplicate-version-button";
import { CreateFromProfileButton } from "@/components/create-from-profile-button";
import { getMasterProfile } from "@/cv/master-profile";
import { buttonVariants } from "@/components/ui/button";
import { cn } from "@/lib/utils";
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from "@/components/ui/table";

/** Outline buttons for the row links (cn resolves the variant classes that conflict). */
const linkButtonClass = cn(buttonVariants({ variant: "outline", size: "sm" }));

async function CvVersionTable() {
  await connection();
  const versions = cvVersionOverview(getDb());
  if (versions.length === 0) {
    return <NoCvYet />;
  }
  return (
    <div className="rounded-xl bg-card px-2">
      <Table>
        <TableHeader>
          <TableRow>
            <TableHead className="pl-3">Name</TableHead>
            <TableHead className="max-md:hidden">Target role</TableHead>
            <TableHead className="max-lg:hidden">Parent</TableHead>
            <TableHead className="text-right max-lg:hidden">Created</TableHead>
            <TableHead className="pr-3 text-right max-sm:hidden">Actions</TableHead>
          </TableRow>
        </TableHeader>
        <TableBody>
          {versions.map((version) => (
            <TableRow key={version.id}>
              <TableCell className="pl-3 font-medium whitespace-normal">
                <Link href={`/cv/${version.id}`} className="underline-offset-4 hover:underline">{version.name}</Link>
                {version.inUse && <span className="pill ml-2">In use</span>}
                {/* Below 1024px the other fields join the name as a grey line; below 640px the actions follow. */}
                <p className="text-[13px] font-normal text-muted-foreground lg:hidden">
                  {[
                    version.targetRole && <span key="role" className="md:hidden">{version.targetRole} · </span>,
                    version.parent && <span key="parent">From {version.parent.name} · </span>,
                    <span key="created" className="num">{version.createdAt.toLocaleDateString("en-GB")}</span>,
                  ]}
                </p>
                <div className="mt-2 flex flex-wrap gap-2 sm:hidden">
                  <Link href={`/cv/${version.id}`} className={linkButtonClass}>Preview</Link>
                  <a href={`/cv/${version.id}/pdf`} target="_blank" className={linkButtonClass}>PDF</a>
                  <DuplicateVersionButton versionId={version.id} />
                </div>
              </TableCell>
              <TableCell className="whitespace-normal max-md:hidden">{version.targetRole ?? <span className="text-muted-foreground">-</span>}</TableCell>
              <TableCell className="max-lg:hidden">
                {version.parent ? (
                  <Link href={version.parent.kind === "master-profile" ? "/profile" : `/cv/${version.parent.id}`} className="hover:underline">
                    {version.parent.name}
                  </Link>
                ) : (
                  <span className="text-muted-foreground">-</span>
                )}
              </TableCell>
              <TableCell className="num text-right max-lg:hidden">{version.createdAt.toLocaleDateString("en-GB")}</TableCell>
              <TableCell className="pr-3 max-sm:hidden">
                <div className="flex justify-end gap-2">
                  <Link href={`/cv/${version.id}`} className={linkButtonClass}>Preview</Link>
                  <a href={`/cv/${version.id}/pdf`} target="_blank" className={linkButtonClass}>PDF</a>
                  <DuplicateVersionButton versionId={version.id} />
                </div>
              </TableCell>
            </TableRow>
          ))}
        </TableBody>
      </Table>
    </div>
  );
}

/** Make a version from the master profile, or point to it while it is empty. */
async function FromProfile() {
  await connection();
  if (getMasterProfile(getDb())) return <CreateFromProfileButton />;
  return (
    <Link href="/profile" className={linkButtonClass}>
      Fill in your master profile
    </Link>
  );
}

export default function CvVersionsPage() {
  return (
    <main className="space-y-4">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <h1 className="text-2xl font-semibold">CV versions</h1>
        <Suspense>
          <FromProfile />
        </Suspense>
      </div>
      <Suspense fallback={<LoadingBlock />}>
        <CvVersionTable />
      </Suspense>
    </main>
  );
}
