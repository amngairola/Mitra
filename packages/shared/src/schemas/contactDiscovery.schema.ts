import { z } from "zod";

export const contactVerificationStatusSchema = z.enum(["DISCOVERED", "UNVERIFIED", "VERIFIED"]);
export type ContactVerificationStatus = z.infer<typeof contactVerificationStatusSchema>;

export const discoverContactsSchema = z.object({
  company: z.string().trim().min(1, "Company name is required").max(160),
  domain: z
    .string()
    .trim()
    .max(255)
    .optional()
    .transform((v) => (v && v.length > 0 ? v : undefined)),
  jobUrl: z
    .string()
    .trim()
    .max(1000)
    .optional()
    .transform((v) => (v && v.length > 0 ? v : undefined)),
  jobId: z
    .string()
    .trim()
    .max(128)
    .optional()
    .transform((v) => (v && v.length > 0 ? v : undefined)),
});
export type DiscoverContactsRequest = z.infer<typeof discoverContactsSchema>;

export const listDiscoveredContactsQuerySchema = z.object({
  company: z.string().trim().max(160).optional(),
  jobId: z.string().trim().max(128).optional(),
});
export type ListDiscoveredContactsQuery = z.infer<typeof listDiscoveredContactsQuerySchema>;

export interface DiscoveredContactDTO {
  id: string;
  jobId: string | null;
  company: string;
  domain: string;
  name: string | null;
  designation: string;
  email: string;
  sourceUrl: string;
  verificationStatus: ContactVerificationStatus;
  confidenceScore: number;
  discoveredAt: string;
}

export interface DiscoverContactsResponse {
  company: string;
  domain: string | null;
  contacts: DiscoveredContactDTO[];
  message: string;
  sourcesChecked: string[];
}
