"use client";

import { useQuery } from "@tanstack/react-query";
import { QUERY_CACHE_POLICY } from "@/lib/query-config";
import { queryKeys } from "@/lib/query-keys";
import { activityService } from "@/services/activity.service";

export function useActivity() {
  return useQuery({
    queryKey: queryKeys.activity.all,
    queryFn: ({ signal }) => activityService.list(signal),
    staleTime: QUERY_CACHE_POLICY.activity.staleTime,
    gcTime: QUERY_CACHE_POLICY.activity.gcTime,
  });
}
