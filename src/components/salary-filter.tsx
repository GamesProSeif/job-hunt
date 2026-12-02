"use client";

import { usePathname, useRouter } from "next/navigation";
import { Switch } from "@/components/ui/switch";

/** The leads page's switch to hide leads with no salary; its state is the `?salary=listed` in the URL. */
export function SalaryFilter({ listedOnly }: { listedOnly: boolean }) {
  const router = useRouter();
  const pathname = usePathname();
  return (
    <label className="flex w-fit items-center gap-2 text-sm">
      <Switch checked={listedOnly} onCheckedChange={(checked) => router.replace(checked ? `${pathname}?salary=listed` : pathname, { scroll: false })} />
      Hide leads with no salary
    </label>
  );
}
