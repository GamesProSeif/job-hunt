import { LoadingBlock } from "@/components/loading-block";
import { Suspense } from "react";
import { connection } from "next/server";
import { getDb } from "@/db/client";
import { getMasterProfile } from "@/cv/master-profile";
import { carlitoFontCss } from "@/cv/render-html";
import { CvEditor } from "@/components/cv-editor";

/** The master profile, edited in place: an empty editor until it is first saved. */
async function Editor() {
  await connection();
  const cv = getMasterProfile(getDb()) ?? null;
  return (
    <main>
      <CvEditor target={{ kind: "master-profile" }} cv={cv} fontCss={carlitoFontCss()} />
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
