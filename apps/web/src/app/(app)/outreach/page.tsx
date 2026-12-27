import type { Metadata } from "next";
import { Suspense } from "react";
import { OutreachWorkspace } from "@/components/features/outreach/outreach-workspace";
import { ListSkeleton } from "@/components/shared/loading-state";

export const metadata: Metadata = {
  title: "Referral Outreach",
};

export default function OutreachPage() {
  return (
    <Suspense fallback={<ListSkeleton rows={4} />}>
      <OutreachWorkspace />
    </Suspense>
  );
}
