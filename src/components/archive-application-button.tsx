"use client";

import { useState, useTransition } from "react";
import { ArchiveIcon, ArchiveRestoreIcon } from "lucide-react";
import { setApplicationArchivedAction } from "@/app/applications/actions";
import { Button } from "@/components/ui/button";

/** Archives an application, clearing it out of the list, or brings an archived one back. */
export function ArchiveApplicationButton({ applicationId, archived }: { applicationId: number; archived: boolean }) {
  const [pending, startTransition] = useTransition();
  const [error, setError] = useState<string | null>(null);

  function toggle() {
    setError(null);
    startTransition(async () => {
      const result = await setApplicationArchivedAction(applicationId, !archived);
      if (result.error) setError(result.error);
    });
  }

  return (
    <>
      <Button
        variant="outline"
        size="sm"
        disabled={pending}
        onClick={toggle}
        title={archived ? "Bring it back to the applications list" : "Clear it out of the applications list; it still counts in the stats"}
      >
        {archived ? <ArchiveRestoreIcon data-icon="inline-start" /> : <ArchiveIcon data-icon="inline-start" />}
        {archived ? "Unarchive" : "Archive"}
      </Button>
      {error && <p className="basis-full text-sm text-destructive">{error}</p>}
    </>
  );
}
