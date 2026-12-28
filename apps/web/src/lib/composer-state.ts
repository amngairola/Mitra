import type { JobDTO } from "@applyflow/shared";

export type EmailComposerState =
  | "initial"
  | "generating"
  | "generated"
  | "editing"
  | "sending"
  | "sent"
  | "error";

export function shouldShowEmailEditor(params: {
  state: EmailComposerState;
  hasGeneratedDraft: boolean;
  hasRestoredDraft: boolean;
}): boolean {
  if (params.hasGeneratedDraft || params.hasRestoredDraft) return true;
  return (
    params.state === "generated" ||
    params.state === "editing" ||
    params.state === "sending" ||
    params.state === "sent"
  );
}

export function deriveJobComposerPatch(params: {
  job: JobDTO;
  manualRecipientEmail: boolean;
  manualRecipientName: boolean;
  currentRecipientEmail: string;
  currentRecipientName: string;
}): {
  company: string;
  role: string;
  recipientEmail: string;
  recipientName: string;
} {
  const recruiterEmail = params.job.extractedDetails?.recruiterContact?.email?.trim() || "";
  const recruiterName = params.job.extractedDetails?.recruiterContact?.name?.trim() || "";

  return {
    company: params.job.company,
    role: params.job.role,
    recipientEmail: params.manualRecipientEmail
      ? params.currentRecipientEmail
      : recruiterEmail || params.currentRecipientEmail,
    recipientName: params.manualRecipientName
      ? params.currentRecipientName
      : recruiterName || params.currentRecipientName,
  };
}
