import type { Metadata } from "next";
import { ActivityView } from "@/components/features/activity/activity-view";

export const metadata: Metadata = {
  title: "Recent Activity",
};

export default function ActivityPage() {
  return <ActivityView />;
}
