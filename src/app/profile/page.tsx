import { LoadingBlock } from "@/components/loading-block";
import { Suspense } from "react";
import { connection } from "next/server";
import { getDb } from "@/db/client";
import { getMasterProfile } from "@/cv/master-profile";
import { CvEditor } from "@/components/cv-editor";

/** The master profile, edited in place: an empty editor until it is first saved. Not a CV, so nothing is rendered. */
async function Editor() {
  await connection();
  const cv = getMasterProfile(getDb()) ?? null;
  return (
    <main>
      <CvEditor target={{ kind: "master-profile" }} cv={cv} />
    </main>
  );
}

export default function MasterProfilePage() {
  return (
    <Suspense fallback={<LoadingBlock />}>
      <Editor />
    </Suspense>
  );
}
