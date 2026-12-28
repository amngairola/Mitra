import type { AuthResponse, DemoGuestResponse } from "@applyflow/shared";
import { apiClient } from "@/lib/api-client";

export const demoService = {
  getGuestData(signal?: AbortSignal): Promise<DemoGuestResponse> {
    return apiClient.get<DemoGuestResponse>("/api/demo/guest", { signal, skipAuth: true });
  },

  loginAsDemo(): Promise<AuthResponse> {
    return apiClient.post<AuthResponse>("/api/demo/login", undefined, { skipAuth: true });
  },

  reset(): Promise<{ message: string }> {
    return apiClient.post<{ message: string }>("/api/demo/reset");
  },
};
