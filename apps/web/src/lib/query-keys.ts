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
  publicProfile: {
    me: ["public-profile", "me"] as const,
    preview: ["public-profile", "preview"] as const,
    checkSlug: (slug: string) => ["public-profile", "check-slug", slug] as const,
  },
  gmail: {
    status: ["gmail", "status"] as const,
    logs: ["gmail", "logs"] as const,
  },
  strategy: {
    all: ["strategy"] as const,
    list: (jobId?: string) => ["strategy", "list", jobId ?? "all"] as const,
    detail: (executionId: string) => ["strategy", "detail", executionId] as const,
  },
  composio: {
    status: ["composio", "status"] as const,
    gmailStatus: ["composio", "gmail-status"] as const,
  },
  activity: {
    all: ["activity"] as const,
  },
} as const;
