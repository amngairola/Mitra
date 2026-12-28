import type {
  CreateGmailDraftRequest,
  GmailConnectUrlResponse,
  GmailConnectionStatusDTO,
  GmailDraftResponse,
  GmailMessageLogDTO,
  GmailSendResponse,
  SendGmailEmailRequest,
} from "@applyflow/shared";
import { apiClient } from "@/lib/api-client";

export const gmailService = {
  getStatus(signal?: AbortSignal): Promise<GmailConnectionStatusDTO> {
    return apiClient.get<GmailConnectionStatusDTO>("/api/gmail/status", { signal });
  },

  async listLogs(jobId?: string, signal?: AbortSignal): Promise<GmailMessageLogDTO[]> {
    const suffix = jobId ? `?jobId=${encodeURIComponent(jobId)}` : "";
    const res = await apiClient.get<{ logs: GmailMessageLogDTO[] }>(`/api/gmail/logs${suffix}`, {
      signal,
    });
    return res.logs;
  },

  getConnectUrl(): Promise<GmailConnectUrlResponse> {
    return apiClient.get<GmailConnectUrlResponse>("/api/gmail/connect");
  },

  createDraft(input: CreateGmailDraftRequest): Promise<GmailDraftResponse> {
    return apiClient.post<GmailDraftResponse>("/api/gmail/drafts", input);
  },

  sendEmail(input: SendGmailEmailRequest): Promise<GmailSendResponse> {
    return apiClient.post<GmailSendResponse>("/api/gmail/send", input);
  },

  disconnect(): Promise<void> {
    return apiClient.delete<void>("/api/gmail/disconnect");
  },
};
