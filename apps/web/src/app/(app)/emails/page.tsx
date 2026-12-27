import type { Metadata } from "next";
import { Suspense } from "react";
import { EmailComposerView } from "@/components/features/emails/email-composer";
import { ListSkeleton } from "@/components/shared/loading-state";

export const metadata: Metadata = {
  title: "Email Composer",
};

export default function EmailsPage() {
  return (
    <Suspense fallback={<ListSkeleton rows={4} />}>
      <EmailComposerView />
    </Suspense>
  );
}
