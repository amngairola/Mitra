import type {
  ComposioConnectRequest,
  ComposioConnectResponse,
  ComposioExecuteToolRequest,
  ComposioExecuteToolResponse,
  ComposioGmailConnectRequest,
  ComposioGmailConnectResponse,
  ComposioGmailDraftDetailResponse,
  ComposioGmailDraftRequest,
  ComposioGmailDraftResponse,
  ComposioGmailSendDraftRequest,
  ComposioGmailSendRequest,
  ComposioGmailSendResponse,
  ComposioGmailStatusResponse,
  ComposioGmailVerifyRequest,
  ComposioSearchToolsRequest,
  ComposioSearchToolsResponse,
  ComposioStatusResponse,
} from "@applyflow/shared";
import { apiClient } from "@/lib/api-client";

export const composioService = {
  getStatus(toolkits?: string[], signal?: AbortSignal): Promise<ComposioStatusResponse> {
    const suffix =
      toolkits && toolkits.length > 0
        ? `?toolkits=${encodeURIComponent(toolkits.join(","))}`
        : "";
    return apiClient.get<ComposioStatusResponse>(`/api/composio/status${suffix}`, { signal });
  },

  connectToolkit(input: ComposioConnectRequest): Promise<ComposioConnectResponse> {
    return apiClient.post<ComposioConnectResponse>("/api/composio/connect", input);
  },

  searchTools(input: ComposioSearchToolsRequest): Promise<ComposioSearchToolsResponse> {
    return apiClient.post<ComposioSearchToolsResponse>("/api/composio/tools/search", input);
  },

  executeTool(input: ComposioExecuteToolRequest): Promise<ComposioExecuteToolResponse> {
    return apiClient.post<ComposioExecuteToolResponse>("/api/composio/tools/execute", input);
  },

  getGmailStatus(signal?: AbortSignal): Promise<ComposioGmailStatusResponse> {
    return apiClient.get<ComposioGmailStatusResponse>("/api/composio/gmail/status", { signal });
  },

  connectGmail(input: ComposioGmailConnectRequest = {}): Promise<ComposioGmailConnectResponse> {
    return apiClient.post<ComposioGmailConnectResponse>("/api/composio/gmail/connect", input);
  },

  verifyGmailConnection(
    input: ComposioGmailVerifyRequest = {},
  ): Promise<ComposioGmailStatusResponse> {
    return apiClient.post<ComposioGmailStatusResponse>("/api/composio/gmail/verify", input);
  },

  disconnectGmail(): Promise<void> {
    return apiClient.delete<void>("/api/composio/gmail/disconnect");
  },

  createGmailDraft(input: ComposioGmailDraftRequest): Promise<ComposioGmailDraftResponse> {
    return apiClient.post<ComposioGmailDraftResponse>("/api/composio/gmail/drafts", input);
  },

  getGmailDraft(draftId: string, signal?: AbortSignal): Promise<ComposioGmailDraftDetailResponse> {
    return apiClient.get<ComposioGmailDraftDetailResponse>(
      `/api/composio/gmail/drafts/${encodeURIComponent(draftId)}`,
      { signal },
    );
  },

  sendGmailDraft(
    draftId: string,
    input: ComposioGmailSendDraftRequest,
  ): Promise<ComposioGmailSendResponse> {
    return apiClient.post<ComposioGmailSendResponse>(
      `/api/composio/gmail/drafts/${encodeURIComponent(draftId)}/send`,
      input,
    );
  },

  sendGmailEmail(input: ComposioGmailSendRequest): Promise<ComposioGmailSendResponse> {
    return apiClient.post<ComposioGmailSendResponse>("/api/composio/gmail/send", input);
  },
};
