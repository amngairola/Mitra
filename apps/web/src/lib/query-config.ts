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
    staleTime: 5 * 60_000,
    gcTime: 15 * 60_000,
  },
  jobs: {
    staleTime: 60_000,
    gcTime: 10 * 60_000,
  },
  referrals: {
    staleTime: 60_000,
    gcTime: 10 * 60_000,
  },
  dashboard: {
    staleTime: 60_000,
    gcTime: 10 * 60_000,
  },
  activity: {
    staleTime: 60_000,
    gcTime: 5 * 60_000,
  },
  gmailStatus: {
    staleTime: 60_000,
    gcTime: 10 * 60_000,
  },
  gmailLogs: {
    staleTime: 60_000,
    gcTime: 5 * 60_000,
  },
  contacts: {
    staleTime: 5 * 60_000,
    gcTime: 15 * 60_000,
  },
  staticConfig: {
    staleTime: 30 * 60_000,
    gcTime: 60 * 60_000,
  },
} as const;
