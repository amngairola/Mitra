import type { Metadata } from "next";
import { Suspense } from "react";
import { JobsView } from "@/components/features/jobs/jobs-view";
import { ListSkeleton } from "@/components/shared/loading-state";

export const metadata: Metadata = {
  title: "Jobs",
};

export default function JobsPage() {
  return (
    <Suspense fallback={<ListSkeleton rows={5} />}>
      <JobsView />
    </Suspense>
  );
}
