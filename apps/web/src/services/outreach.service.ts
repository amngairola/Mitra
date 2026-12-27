import type { GenerateOutreachRequest, GenerateOutreachResponse } from "@applyflow/shared";
import { apiClient } from "@/lib/api-client";

export const outreachService = {
  generate(input: GenerateOutreachRequest): Promise<GenerateOutreachResponse> {
    return apiClient.post<GenerateOutreachResponse>("/api/outreach/generate", input);
  },
};
