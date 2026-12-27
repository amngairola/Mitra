import type { Metadata } from "next";
import { ReferralDetailView } from "@/components/features/referrals/referral-detail-view";

export const metadata: Metadata = {
  title: "Referral Details",
};

export default async function ReferralDetailPage({
  params,
}: {
  params: Promise<{ id: string }>;
}) {
  const { id } = await params;
  return <ReferralDetailView referralId={id} />;
}
