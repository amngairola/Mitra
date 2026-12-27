import type { Metadata } from "next";
import { JobDetailView } from "@/components/features/jobs/job-detail-view";

export const metadata: Metadata = {
  title: "Job Details",
};

export default async function JobDetailPage({ params }: { params: Promise<{ id: string }> }) {
  const { id } = await params;
  return <JobDetailView jobId={id} />;
}
