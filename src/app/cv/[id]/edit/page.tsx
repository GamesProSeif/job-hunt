import { LoadingBlock } from "@/components/loading-block";
import { Suspense } from "react";
import { notFound, redirect } from "next/navigation";
import { connection } from "next/server";
import { getDb } from "@/db/client";
import { findCvVersion } from "@/cv/versions";
import { isCvVersionInUse } from "@/cv/manage-versions";
import { carlitoFontCss } from "@/cv/render-html";
import { CvEditor } from "@/components/cv-editor";
import { getPageLimit } from "@/settings/page-limit";

async function Editor({ params }: { params: Promise<{ id: string }> }) {
  await connection();
  const { id } = await params;
  const version = findCvVersion(getDb(), id);
  if (!version) notFound();
  // A version used by an application is fixed; its page explains why and offers to duplicate it.
  if (isCvVersionInUse(getDb(), version.id)) redirect(`/cv/${version.id}`);

  return (
    <main>
      <CvEditor target={{ kind: "version", id: version.id, name: version.name, fontCss: carlitoFontCss(), pageLimit: getPageLimit(getDb()) }} cv={version.cv} />
    </main>
  );
}

export default function EditCvPage({ params }: PageProps<"/cv/[id]/edit">) {
  return (
    <Suspense fallback={<LoadingBlock />}>
      <Editor params={params} />
    </Suspense>
  );
}
