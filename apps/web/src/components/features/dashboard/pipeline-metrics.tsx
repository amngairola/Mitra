"use client";

import type { JobStatus } from "@applyflow/shared";
import { Briefcase, Building2, Send, Users } from "lucide-react";
import { StatCard } from "@/components/shared/stat-card";

interface DashboardMetricsProps {
  statusCounts: Record<JobStatus, number>;
  totalJobs: number;
  totalReferrals: number;
  referralCompaniesCount: number;
}

export function DashboardMetrics({
  statusCounts,
  totalJobs,
  totalReferrals,
  referralCompaniesCount,
}: DashboardMetricsProps) {
  const activeJobs = Math.max(0, totalJobs - (statusCounts.ARCHIVED ?? 0));
  const submittedCount =
    (statusCounts.APPLIED ?? 0) +
    (statusCounts.INTERVIEW ?? 0) +
    (statusCounts.OFFER ?? 0) +
    (statusCounts.REJECTED ?? 0);

  return (
    <div className="grid gap-4 sm:grid-cols-2 xl:grid-cols-4">
      <StatCard
        label="Total Saved Jobs"
        value={activeJobs}
        helperText={`${statusCounts.READY_TO_APPLY ?? 0} ready to apply`}
        icon={Briefcase}
        accent
      />
      <StatCard
        label="Applications Submitted"
        value={submittedCount}
        helperText={`${statusCounts.INTERVIEW ?? 0} in interview · ${statusCounts.OFFER ?? 0} offer`}
        icon={Send}
      />
      <StatCard
        label="Referral Contacts"
        value={totalReferrals}
        helperText="Personal contact database"
        icon={Users}
      />
      <StatCard
        label="Referral Companies"
        value={referralCompaniesCount}
        helperText="Distinct companies saved"
        icon={Building2}
      />
    </div>
  );
}
