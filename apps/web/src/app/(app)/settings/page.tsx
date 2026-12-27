import type { Metadata } from "next";
import { Suspense } from "react";
import { SettingsView } from "@/components/features/settings/settings-view";

export const metadata: Metadata = {
  title: "Settings",
};

export default function SettingsPage() {
  return (
    <Suspense fallback={<div className="h-96 rounded-xl border border-border bg-card animate-pulse" />}>
      <SettingsView />
    </Suspense>
  );
}
