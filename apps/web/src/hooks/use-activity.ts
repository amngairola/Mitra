"use client";

import { useQuery } from "@tanstack/react-query";
import { queryKeys } from "@/lib/query-keys";
import { activityService } from "@/services/activity.service";

export function useActivity() {
  return useQuery({
    queryKey: queryKeys.activity.all,
    queryFn: () => activityService.list(),
  });
}
