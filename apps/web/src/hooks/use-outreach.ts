"use client";

import type { GenerateOutreachRequest } from "@applyflow/shared";
import { useMutation } from "@tanstack/react-query";
import { outreachService } from "@/services/outreach.service";

export function useGenerateOutreach() {
  return useMutation({
    mutationFn: (input: GenerateOutreachRequest) => outreachService.generate(input),
  });
}
