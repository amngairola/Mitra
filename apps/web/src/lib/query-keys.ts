export const queryKeys = {
  jobs: {
    all: ["jobs"] as const,
    list: (params: Record<string, unknown>) => ["jobs", "list", params] as const,
    detail: (id: string) => ["jobs", "detail", id] as const,
  },
  referrals: {
    all: ["referrals"] as const,
    list: (params: Record<string, unknown>) => ["referrals", "list", params] as const,
    detail: (id: string) => ["referrals", "detail", id] as const,
  },
  profile: {
    current: ["profile", "current"] as const,
  },
  gmail: {
    status: ["gmail", "status"] as const,
    logs: ["gmail", "logs"] as const,
  },
  activity: {
    all: ["activity"] as const,
  },
} as const;
