export const QUERY_CACHE_POLICY = {
  default: {
    staleTime: 60_000,
    gcTime: 10 * 60_000,
  },
  profile: {
    staleTime: 2 * 60_000,
    gcTime: 15 * 60_000,
  },
  publicProfile: {
    staleTime: 30_000,
    gcTime: 10 * 60_000,
  },
  jobs: {
    staleTime: 45_000,
    gcTime: 10 * 60_000,
  },
  referrals: {
    staleTime: 45_000,
    gcTime: 10 * 60_000,
  },
  activity: {
    staleTime: 30_000,
    gcTime: 5 * 60_000,
  },
  gmailStatus: {
    staleTime: 60_000,
    gcTime: 10 * 60_000,
  },
  gmailLogs: {
    staleTime: 30_000,
    gcTime: 5 * 60_000,
  },
} as const;
