"use client";

import {
  canUsePortfolioTemplate,
  DEFAULT_PUBLIC_VISIBLE_SECTIONS,
  PORTFOLIO_ACCENT_COLORS,
  PORTFOLIO_FONTS,
  PORTFOLIO_TEMPLATES,
  PORTFOLIO_THEMES,
  publicSlugSchema,
  type CareerProfileResponse,
  type PlanTier,
  type PortfolioAccentColor,
  type PortfolioAchievementDTO,
  type PortfolioCertificationDTO,
  type PortfolioFontFamily,
  type PortfolioTemplateId,
  type PortfolioTheme,
  type PublicPortfolioDTO,
  type PublicVisibleSections,
} from "@applyflow/shared";
import {
  AlertCircle,
  ArrowDown,
  ArrowUp,
  Award,
  Check,
  CheckCircle2,
  Copy,
  ExternalLink,
  Eye,
  Globe2,
  Loader2,
  Lock,
  Monitor,
  Pencil,
  Plus,
  RefreshCw,
  Save,
  Smartphone,
  Star,
  Trash2,
  Trophy,
  XCircle,
} from "lucide-react";
import Link from "next/link";
import { useEffect, useMemo, useState } from "react";
import { toast } from "sonner";
import { useGuestGuard } from "@/components/auth/guest-upgrade-dialog";
import { TemplateMiniPreview } from "@/components/portfolio/portfolio-templates";
import { PublicPortfolioView } from "@/components/portfolio/public-portfolio-view";
import { SharePortfolioMenu } from "@/components/portfolio/share-portfolio-menu";
import { Alert } from "@/components/ui/alert";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card";
import { Checkbox } from "@/components/ui/checkbox";
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from "@/components/ui/dialog";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Textarea } from "@/components/ui/textarea";
import { useCopyToClipboard } from "@/hooks/use-copy-to-clipboard";
import { useDebouncedValue } from "@/hooks/use-debounced-value";
import {
  useCheckPublicSlug,
  usePublicProfileSettings,
  usePublishPublicProfile,
  useSavePublicProfileSettings,
  useSyncPublicProfile,
  useUnpublishPublicProfile,
} from "@/hooks/use-public-profile";
import { ApiClientError } from "@/lib/api-client";
import { formatRelativeDate } from "@/lib/format";
import { getSafeExternalUrl } from "@/lib/utils";

const VISIBILITY_FIELDS: Array<{
  key: keyof PublicVisibleSections;
  label: string;
  hint?: string;
}> = [
  { key: "profileImage", label: "Profile picture" },
  { key: "name", label: "Name" },
  { key: "headline", label: "Professional headline" },
  { key: "about", label: "About / Summary" },
  { key: "location", label: "Location" },
  { key: "skills", label: "Technical skills" },
  { key: "experience", label: "Experience" },
  { key: "projects", label: "Projects" },
  { key: "projectLinks", label: "GitHub & live project links" },
  { key: "education", label: "Education" },
  { key: "professionalLinks", label: "Professional links" },
  { key: "resumeLink", label: "Resume link", hint: "Strictly opt-in; pick a Resume link below" },
  { key: "introVideo", label: "Introduction video" },
  { key: "walkthroughVideos", label: "Project walkthrough videos" },
  { key: "certifications", label: "Certifications" },
  { key: "achievements", label: "Achievements & milestones" },
  { key: "contactEmail", label: "Public contact email", hint: "Never uses private account email" },
  { key: "contactPhone", label: "Public phone number", hint: "Strictly opt-in" },
];

interface EditorState {
  slug: string;
  allowIndexing: boolean;
  templateId: PortfolioTemplateId;
  theme: PortfolioTheme;
  accentColor: PortfolioAccentColor;
  fontFamily: PortfolioFontFamily;
  displayName: string;
  headline: string;
  about: string;
  locationOverride: string;
  availabilityOverride: string;
  profileImage: string;
  contactEmail: string;
  showContactEmail: boolean;
  publicPhone: string;
  showPhone: boolean;
  showAvailability: boolean;
  visibleSections: PublicVisibleSections;
  featuredProjectIds: string[];
  hiddenProjectIds: string[];
  visibleLinkIds: string[];
  certifications: PortfolioCertificationDTO[];
  achievements: PortfolioAchievementDTO[];
}

function buildInitialEditor(
  data: ReturnType<typeof usePublicProfileSettings>["data"],
): EditorState {
  const s = data?.settings;
  const d = data?.suggestedDraft;
  if (s) {
    return {
      slug: s.slug,
      allowIndexing: s.allowIndexing,
      templateId: s.templateId,
      theme: s.theme,
      accentColor: s.accentColor ?? "orange",
      fontFamily: s.fontFamily ?? "sans",
      displayName: s.displayName ?? "",
      headline: s.headline ?? "",
      about: s.about ?? "",
      locationOverride: s.locationOverride ?? "",
      availabilityOverride: s.availabilityOverride ?? "",
      profileImage: s.profileImage ?? "",
      contactEmail: s.contactEmail ?? "",
      showContactEmail: s.showContactEmail,
      publicPhone: s.publicPhone ?? "",
      showPhone: s.showPhone ?? false,
      showAvailability: s.showAvailability,
      visibleSections: { ...DEFAULT_PUBLIC_VISIBLE_SECTIONS, ...s.visibleSections },
      featuredProjectIds: [...s.featuredProjectIds],
      hiddenProjectIds: [...s.hiddenProjectIds],
      visibleLinkIds: [...s.visibleLinkIds],
      certifications: [...(s.certifications ?? [])],
      achievements: [...(s.achievements ?? [])],
    };
  }
  // Auto-populate directly from backend-computed Career Profile draft (never exposes email/phone/resume!)
  return {
    slug: d?.slug ?? data?.suggestedSlug ?? "",
    allowIndexing: true,
    templateId: d?.templateId ?? "basic",
    theme: d?.theme ?? "navy",
    accentColor: d?.accentColor ?? "orange",
    fontFamily: d?.fontFamily ?? "sans",
    displayName: d?.displayName ?? "",
    headline: d?.headline ?? "",
    about: d?.about ?? "",
    locationOverride: d?.locationOverride ?? "",
    availabilityOverride: d?.availabilityOverride ?? "",
    profileImage: "",
    contactEmail: "",
    showContactEmail: false,
    publicPhone: "",
    showPhone: false,
    showAvailability: d?.showAvailability ?? false,
    visibleSections: d ? { ...d.visibleSections } : { ...DEFAULT_PUBLIC_VISIBLE_SECTIONS },
    featuredProjectIds: d ? [...d.featuredProjectIds] : [],
    hiddenProjectIds: [],
    visibleLinkIds: d ? [...d.visibleLinkIds] : [],
    certifications: [],
    achievements: [],
  };
}

function buildDraftPortfolioDTO(
  draft: EditorState,
  profile: CareerProfileResponse,
): PublicPortfolioDTO {
  const v = draft.visibleSections;
  const visibleLinkSet = new Set(draft.visibleLinkIds);
  const hiddenSet = new Set(draft.hiddenProjectIds);
  const featuredOrder = draft.featuredProjectIds;
  const featuredSet = new Set(featuredOrder);

  const activeVisibleLinks = profile.links.filter(
    (l) => l.isActive && visibleLinkSet.has(l.id) && Boolean(getSafeExternalUrl(l.url)),
  );
  const resumeEntity = v.resumeLink
    ? activeVisibleLinks.find((l) => l.category === "RESUME")
    : undefined;

  const orderIndex = new Map(featuredOrder.map((pid, idx) => [pid, idx]));
  const orderedProjects = v.projects
    ? [...profile.projects]
        .filter((p) => !hiddenSet.has(p.id))
        .sort((a, b) => {
          const af = featuredSet.has(a.id);
          const bf = featuredSet.has(b.id);
          if (af && bf) return (orderIndex.get(a.id) ?? 0) - (orderIndex.get(b.id) ?? 0);
          if (af) return -1;
          if (bf) return 1;
          return a.name.localeCompare(b.name);
        })
        .map((p) => ({
          name: p.name,
          description: p.description,
          technologies: p.technologies,
          githubUrl: v.projectLinks ? getSafeExternalUrl(p.githubUrl) : null,
          projectUrl: v.projectLinks ? getSafeExternalUrl(p.projectUrl) : null,
          featured: featuredSet.has(p.id),
        }))
    : [];

  return {
    slug: draft.slug || "preview",
    allowIndexing: draft.allowIndexing,
    templateId: draft.templateId,
    theme: draft.theme,
    accentColor: draft.accentColor,
    fontFamily: draft.fontFamily,
    name: v.name ? draft.displayName.trim() || profile.user.name : null,
    headline: v.headline ? draft.headline.trim() || null : null,
    about: v.about ? draft.about.trim() || profile.profile?.summary?.trim() || null : null,
    profileImage: v.profileImage ? getSafeExternalUrl(draft.profileImage) : null,
    location: v.location
      ? draft.locationOverride.trim() || profile.profile?.location?.trim() || null
      : null,
    availability: draft.showAvailability
      ? draft.availabilityOverride.trim() || profile.profile?.availability?.trim() || null
      : null,
    contactEmail:
      v.contactEmail && draft.showContactEmail && draft.contactEmail.trim()
        ? draft.contactEmail.trim()
        : null,
    contactPhone:
      v.contactPhone && draft.showPhone && draft.publicPhone.trim()
        ? draft.publicPhone.trim()
        : null,
    skills: v.skills ? profile.skills.map((s) => s.name) : [],
    experience: v.experience
      ? profile.experience.map((e) => ({
          company: e.company,
          designation: e.designation,
          description: e.description,
          startDate: e.startDate,
          endDate: e.endDate,
        }))
      : [],
    education: v.education
      ? profile.education.map((e) => ({
          institution: e.institution,
          degree: e.degree,
          fieldOfStudy: e.fieldOfStudy,
          startDate: e.startDate,
          endDate: e.endDate,
          description: e.description,
        }))
      : [],
    projects: orderedProjects,
    links: v.professionalLinks
      ? activeVisibleLinks
          .filter(
            (l) =>
              l.category !== "RESUME" &&
              l.category !== "INTRO_VIDEO" &&
              l.category !== "WALKTHROUGH_VIDEO",
          )
          .map((l) => ({
            label: l.label,
            url: getSafeExternalUrl(l.url)!,
            description: l.description,
            category: l.category,
          }))
      : [],
    resumeLink: resumeEntity
      ? {
          label: resumeEntity.label,
          url: getSafeExternalUrl(resumeEntity.url)!,
          description: resumeEntity.description,
          category: resumeEntity.category,
        }
      : null,
    videos: [
      ...(v.introVideo
        ? profile.media
            .filter((m) => m.type === "INTRO_VIDEO")
            .map((m) => ({ type: "INTRO_VIDEO" as const, title: m.title, url: m.mediaUrl }))
        : []),
      ...(v.walkthroughVideos
        ? profile.media
            .filter((m) => m.type === "PROJECT_VIDEO")
            .map((m) => ({ type: "PROJECT_VIDEO" as const, title: m.title, url: m.mediaUrl }))
        : []),
    ],
    certifications: v.certifications ? draft.certifications : [],
    achievements: v.achievements ? draft.achievements : [],
  };
}

export function PublicPortfolioCard({ profile }: { profile: CareerProfileResponse }) {
  const { guardGuestAction } = useGuestGuard();
  const settingsQuery = usePublicProfileSettings();
  const saveMutation = useSavePublicProfileSettings();
  const syncMutation = useSyncPublicProfile();
  const publishMutation = usePublishPublicProfile();
  const unpublishMutation = useUnpublishPublicProfile();
  const { copiedKey, copy } = useCopyToClipboard();

  const [isEditing, setIsEditing] = useState(false);
  const [showLivePreview, setShowLivePreview] = useState(true);
  const [previewDevice, setPreviewDevice] = useState<"desktop" | "mobile">("desktop");
  const [upgradeModalTier, setUpgradeModalTier] = useState<"PRO" | "BUSINESS" | null>(null);
  const [origin, setOrigin] = useState("");
  const [draft, setDraft] = useState<EditorState>(() => buildInitialEditor(undefined));

  const [newCert, setNewCert] = useState({ title: "", issuer: "", date: "", url: "" });
  const [newAch, setNewAch] = useState({ title: "", metric: "", description: "" });

  useEffect(() => {
    if (typeof window !== "undefined") setOrigin(window.location.origin);
  }, []);

  useEffect(() => {
    if (!settingsQuery.data || isEditing) return;
    setDraft(buildInitialEditor(settingsQuery.data));
  }, [settingsQuery.data, isEditing]);

  const savedSettings = settingsQuery.data?.settings ?? null;
  const completeness = settingsQuery.data?.completeness ?? null;
  const activeSlug = savedSettings?.slug ?? settingsQuery.data?.suggestedSlug ?? "";
  const isPublished = savedSettings?.isPublished ?? false;
  const publicPath = activeSlug ? `/u/${activeSlug}` : "";
  const publicFullUrl = origin && publicPath ? `${origin}${publicPath}` : publicPath;

  const normalizedSlugDraft = draft.slug.trim().toLowerCase();
  const debouncedSlug = useDebouncedValue(normalizedSlugDraft, 350);
  const localSlugValidation = useMemo(
    () => publicSlugSchema.safeParse(normalizedSlugDraft),
    [normalizedSlugDraft],
  );
  const isSlugChangedFromSaved = normalizedSlugDraft !== (savedSettings?.slug ?? "");
  const shouldCheckSlug =
    isEditing &&
    Boolean(debouncedSlug) &&
    debouncedSlug === normalizedSlugDraft &&
    localSlugValidation.success &&
    isSlugChangedFromSaved;

  const slugCheckQuery = useCheckPublicSlug(debouncedSlug, shouldCheckSlug);

  const initialSnapshot = useMemo(
    () => JSON.stringify(buildInitialEditor(settingsQuery.data)),
    [settingsQuery.data],
  );
  const isDirty = isEditing && JSON.stringify(draft) !== initialSnapshot;

  // Warn user before leaving page with unsaved Portfolio Builder changes
  useEffect(() => {
    if (!isDirty || typeof window === "undefined") return;
    const handler = (e: BeforeUnloadEvent) => {
      e.preventDefault();
      e.returnValue = "";
    };
    window.addEventListener("beforeunload", handler);
    return () => window.removeEventListener("beforeunload", handler);
  }, [isDirty]);

  const activeLinks = useMemo(
    () => profile.links.filter((link) => link.isActive),
    [profile.links],
  );

  const livePreviewDTO = useMemo(
    () => buildDraftPortfolioDTO(draft, profile),
    [draft, profile],
  );

  const handleSyncFromProfile = async () => {
    if (guardGuestAction("Syncing public portfolio")) return;
    try {
      const res = await syncMutation.mutateAsync();
      setDraft(buildInitialEditor({ ...settingsQuery.data, settings: res.settings, suggestedSlug: res.settings.slug, completeness: res.completeness }));
      const totalAdded =
        res.diff.addedProjects +
        res.diff.addedSkills +
        res.diff.addedExperience +
        res.diff.addedEducation +
        res.diff.addedLinks;
      toast.success(
        totalAdded > 0
          ? `Synced ${totalAdded} new item(s) from Career Profile. Manual edits were preserved.`
          : "Career Profile snapshot refreshed. Manual edits were preserved.",
      );
    } catch (err) {
      toast.error(err instanceof ApiClientError ? err.message : "Failed to sync Career Profile.");
    }
  };

  const handleSave = async (): Promise<boolean> => {
    if (guardGuestAction("Saving public portfolio settings")) return false;
    if (!localSlugValidation.success) {
      toast.error(localSlugValidation.error.issues[0]?.message ?? "Enter a valid username.");
      return false;
    }
    if (isSlugChangedFromSaved && slugCheckQuery.data && !slugCheckQuery.data.available) {
      toast.error(slugCheckQuery.data.reason ?? "This username is already taken.");
      return false;
    }
    if (draft.contactEmail.trim() && !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(draft.contactEmail.trim())) {
      toast.error("Enter a valid public contact email.");
      return false;
    }
    if (draft.visibleSections.contactEmail && !draft.contactEmail.trim()) {
      toast.error("Enter a public contact email or disable public contact email visibility.");
      return false;
    }
    if (draft.visibleSections.contactPhone && !draft.publicPhone.trim()) {
      toast.error("Enter a public phone number or disable public phone visibility.");
      return false;
    }

    try {
      await saveMutation.mutateAsync({
        slug: normalizedSlugDraft,
        allowIndexing: draft.allowIndexing,
        templateId: draft.templateId,
        theme: draft.theme,
        accentColor: draft.accentColor,
        fontFamily: draft.fontFamily,
        displayName: draft.displayName.trim() || null,
        headline: draft.headline.trim() || null,
        about: draft.about.trim() || null,
        locationOverride: draft.locationOverride.trim() || null,
        availabilityOverride: draft.availabilityOverride.trim() || null,
        profileImage: draft.profileImage.trim() || null,
        contactEmail: draft.contactEmail.trim() || null,
        showContactEmail: draft.visibleSections.contactEmail && Boolean(draft.contactEmail.trim()),
        publicPhone: draft.publicPhone.trim() || null,
        showPhone: draft.visibleSections.contactPhone && Boolean(draft.publicPhone.trim()),
        showAvailability: draft.showAvailability,
        visibleSections: draft.visibleSections,
        featuredProjectIds: draft.featuredProjectIds,
        hiddenProjectIds: draft.hiddenProjectIds,
        visibleLinkIds: draft.visibleLinkIds,
        certifications: draft.certifications,
        achievements: draft.achievements,
      });
      setIsEditing(false);
      toast.success("Public portfolio settings saved.");
      return true;
    } catch (err) {
      toast.error(
        err instanceof ApiClientError ? err.message : "Failed to save public portfolio settings.",
      );
      return false;
    }
  };

  const handleTogglePublish = async () => {
    if (guardGuestAction("Publishing your public portfolio")) return;
    if (isPublished) {
      try {
        await unpublishMutation.mutateAsync();
        toast.success("Public portfolio unpublished.");
      } catch (err) {
        toast.error(err instanceof ApiClientError ? err.message : "Failed to unpublish portfolio.");
      }
      return;
    }

    if (!savedSettings || isDirty) {
      if (!isEditing) {
        setDraft(buildInitialEditor(settingsQuery.data));
        setIsEditing(true);
        toast.message("Review your auto-populated portfolio, save changes, then publish.");
        return;
      }
      const savedOk = await handleSave();
      if (!savedOk) return;
    }

    try {
      await publishMutation.mutateAsync();
      toast.success("Public portfolio is now live!");
    } catch (err) {
      toast.error(err instanceof ApiClientError ? err.message : "Failed to publish portfolio.");
    }
  };

  const toggleProjectVisibility = (projectId: string) => {
    setDraft((prev) => {
      const isHidden = prev.hiddenProjectIds.includes(projectId);
      if (isHidden) {
        return { ...prev, hiddenProjectIds: prev.hiddenProjectIds.filter((id) => id !== projectId) };
      }
      return {
        ...prev,
        hiddenProjectIds: [...prev.hiddenProjectIds, projectId],
        featuredProjectIds: prev.featuredProjectIds.filter((id) => id !== projectId),
      };
    });
  };

  const toggleFeaturedProject = (projectId: string) => {
    setDraft((prev) => {
      const isFeatured = prev.featuredProjectIds.includes(projectId);
      if (isFeatured) {
        return { ...prev, featuredProjectIds: prev.featuredProjectIds.filter((id) => id !== projectId) };
      }
      return {
        ...prev,
        hiddenProjectIds: prev.hiddenProjectIds.filter((id) => id !== projectId),
        featuredProjectIds: [...prev.featuredProjectIds, projectId],
      };
    });
  };

  const moveFeaturedProject = (projectId: string, direction: -1 | 1) => {
    setDraft((prev) => {
      const list = [...prev.featuredProjectIds];
      const idx = list.indexOf(projectId);
      const nextIdx = idx + direction;
      if (idx === -1 || nextIdx < 0 || nextIdx >= list.length) return prev;
      [list[idx], list[nextIdx]] = [list[nextIdx]!, list[idx]!];
      return { ...prev, featuredProjectIds: list };
    });
  };

  const toggleVisibleLink = (linkId: string) => {
    setDraft((prev) => ({
      ...prev,
      visibleLinkIds: prev.visibleLinkIds.includes(linkId)
        ? prev.visibleLinkIds.filter((id) => id !== linkId)
        : [...prev.visibleLinkIds, linkId],
    }));
  };

  const addCertification = () => {
    if (!newCert.title.trim()) {
      toast.error("Enter a certification title.");
      return;
    }
    const safeUrl = newCert.url.trim() ? getSafeExternalUrl(newCert.url.trim()) : null;
    if (newCert.url.trim() && !safeUrl) {
      toast.error("Enter a valid http:// or https:// URL for the certification.");
      return;
    }
    setDraft((prev) => ({
      ...prev,
      certifications: [
        ...prev.certifications,
        {
          title: newCert.title.trim(),
          issuer: newCert.issuer.trim(),
          date: newCert.date.trim(),
          url: safeUrl,
        },
      ],
      visibleSections: { ...prev.visibleSections, certifications: true },
    }));
    setNewCert({ title: "", issuer: "", date: "", url: "" });
  };

  const addAchievement = () => {
    if (!newAch.title.trim()) {
      toast.error("Enter an achievement title.");
      return;
    }
    setDraft((prev) => ({
      ...prev,
      achievements: [
        ...prev.achievements,
        {
          title: newAch.title.trim(),
          metric: newAch.metric.trim(),
          description: newAch.description.trim(),
        },
      ],
      visibleSections: { ...prev.visibleSections, achievements: true },
    }));
    setNewAch({ title: "", metric: "", description: "" });
  };

  const isTogglingPublish = publishMutation.isPending || unpublishMutation.isPending;

  return (
    <Card>
      <CardHeader>
        <div className="flex flex-wrap items-start justify-between gap-4">
          <div className="space-y-1">
            <div className="flex flex-wrap items-center gap-2">
              <CardTitle className="flex items-center gap-2">
                <Globe2 className="h-4 w-4 text-primary" />
                Public Portfolio Builder
              </CardTitle>
              <Badge variant={isPublished ? "success" : "secondary"}>
                {isPublished ? <CheckCircle2 className="h-3 w-3" /> : <Lock className="h-3 w-3" />}
                {isPublished ? "Published" : "Private Draft"}
              </Badge>
              {isDirty && (
                <Badge variant="warning" className="text-[10px]">
                  Unsaved changes
                </Badge>
              )}
            </div>
            <CardDescription>
              Auto-populated from your Career Profile. Customize templates, themes, visibility, and
              publish a shareable read-only portfolio URL.
            </CardDescription>
          </div>

          <div className="flex flex-wrap items-center gap-2">
            <Button
              type="button"
              size="sm"
              variant="outline"
              disabled={settingsQuery.isLoading || syncMutation.isPending || saveMutation.isPending}
              onClick={() => void handleSyncFromProfile()}
            >
              {syncMutation.isPending ? (
                <Loader2 className="h-3.5 w-3.5 animate-spin" />
              ) : (
                <RefreshCw className="h-3.5 w-3.5" />
              )}
              Sync Profile
            </Button>
            <Button
              type="button"
              size="sm"
              variant={isPublished ? "outline" : "default"}
              disabled={settingsQuery.isLoading || isTogglingPublish || saveMutation.isPending}
              onClick={() => void handleTogglePublish()}
            >
              {isTogglingPublish && <Loader2 className="h-3.5 w-3.5 animate-spin" />}
              {isPublished ? "Unpublish" : "Publish Portfolio"}
            </Button>
          </div>
        </div>
      </CardHeader>

      <CardContent className="space-y-4">
        {settingsQuery.isLoading ? (
          <div className="flex items-center gap-2 text-xs text-muted-foreground">
            <Loader2 className="h-3.5 w-3.5 animate-spin" />
            Loading your Career Profile &amp; portfolio settings…
          </div>
        ) : (
          <>
            {/* Completeness guidance when profile data is sparse */}
            {completeness && completeness.missingItems.length > 0 && (
              <Alert className="border-amber-500/30 bg-amber-500/10 text-amber-100">
                <AlertCircle className="h-4 w-4 shrink-0 text-amber-400 mt-0.5" />
                <div className="text-xs space-y-1">
                  <p className="font-medium text-amber-100">
                    Profile completeness: {completeness.score}% — add more details below for a stronger portfolio:
                  </p>
                  <ul className="list-disc pl-4 text-amber-200/90 space-y-0.5">
                    {completeness.missingItems.slice(0, 3).map((item) => (
                      <li key={item}>{item}</li>
                    ))}
                  </ul>
                </div>
              </Alert>
            )}

            {/* URL Bar + Quick Actions */}
            <div className="flex flex-col gap-3 rounded-lg border border-border bg-[#111114] p-3.5 sm:flex-row sm:items-center sm:justify-between">
              <div className="min-w-0">
                <p className="text-[11px] font-medium uppercase tracking-wider text-muted-foreground">
                  Public portfolio URL
                  {savedSettings?.lastSyncedAt && (
                    <span className="ml-2 font-normal normal-case text-zinc-500">
                      · Synced {formatRelativeDate(savedSettings.lastSyncedAt)}
                    </span>
                  )}
                </p>
                {publicPath ? (
                  <p className="truncate font-mono text-xs text-zinc-200 mt-0.5">{publicFullUrl}</p>
                ) : (
                  <p className="text-xs text-muted-foreground mt-0.5">Not configured yet</p>
                )}
              </div>

              <div className="flex flex-wrap items-center gap-2">
                <Button asChild variant="outline" size="sm">
                  <Link href={`/profile/preview?template=${encodeURIComponent(draft.templateId)}&theme=${encodeURIComponent(draft.theme)}&accent=${encodeURIComponent(draft.accentColor)}&font=${encodeURIComponent(draft.fontFamily)}`}>
                    <Eye className="h-3.5 w-3.5" />
                    Full Preview
                  </Link>
                </Button>
                {publicFullUrl && (
                  <Button
                    type="button"
                    variant="outline"
                    size="sm"
                    onClick={() => void copy(publicFullUrl, "portfolio-url", "Portfolio URL copied")}
                  >
                    {copiedKey === "portfolio-url" ? (
                      <Check className="h-3.5 w-3.5 text-emerald-400" />
                    ) : (
                      <Copy className="h-3.5 w-3.5" />
                    )}
                    Copy Link
                  </Button>
                )}
                {isPublished && publicFullUrl && (
                  <>
                    <SharePortfolioMenu profileUrl={publicFullUrl} displayName={profile.user.name} />
                    <Button asChild variant="ghost" size="sm">
                      <Link href={publicPath} target="_blank" rel="noopener noreferrer">
                        <ExternalLink className="h-3.5 w-3.5" />
                        Open Live
                      </Link>
                    </Button>
                  </>
                )}
                {!isEditing && (
                  <Button
                    type="button"
                    size="sm"
                    onClick={() => {
                      setDraft(buildInitialEditor(settingsQuery.data));
                      setIsEditing(true);
                    }}
                  >
                    <Pencil className="h-3.5 w-3.5" />
                    {savedSettings ? "Customize Portfolio" : "Build Portfolio"}
                  </Button>
                )}
              </div>
            </div>

            {isEditing && (
              <div className="space-y-6 rounded-xl border border-primary/35 bg-[#111114] p-5">
                {/* Templates */}
                <div className="space-y-4 border-b border-border pb-5">
                  <div className="flex flex-wrap items-center justify-between gap-2">
                    <div>
                      <p className="text-sm font-semibold text-foreground">1. Choose Template</p>
                      <p className="text-[11px] text-muted-foreground">
                        All 8 templates render distinct full-page layouts from your real profile data.
                      </p>
                    </div>
                    <Button
                      type="button"
                      variant="outline"
                      size="sm"
                      onClick={() => setShowLivePreview((prev) => !prev)}
                      className="h-7 text-xs"
                    >
                      <Eye className="h-3.5 w-3.5" />
                      {showLivePreview ? "Hide Live Preview" : "Show Live Preview"}
                    </Button>
                  </div>

                  <div className="grid gap-3 sm:grid-cols-2 lg:grid-cols-4">
                    {PORTFOLIO_TEMPLATES.map((template) => {
                      const planTier: PlanTier = settingsQuery.data?.planTier ?? "FREE";
                      const unlocked = canUsePortfolioTemplate(planTier, template.id);
                      const isSelected = draft.templateId === template.id;
                      return (
                        <div
                          key={template.id}
                          className={`flex flex-col justify-between rounded-xl border p-2.5 transition-colors ${
                            isSelected
                              ? "border-primary bg-primary/10"
                              : "border-border bg-[#0d0d10] hover:border-zinc-700"
                          }`}
                        >
                          <div className="space-y-2">
                            <TemplateMiniPreview templateId={template.id} />
                            <div className="flex items-center justify-between gap-2 px-0.5">
                              <span className="text-xs font-semibold text-foreground">
                                {template.name}
                              </span>
                              <Badge
                                variant={
                                  template.tier === "FREE"
                                    ? "success"
                                    : template.tier === "PRO"
                                      ? "info"
                                      : "warning"
                                }
                                className="text-[9px] px-1.5 py-0"
                              >
                                {template.tier === "FREE"
                                  ? "Free"
                                  : template.tier === "PRO"
                                    ? "Pro"
                                    : "Business"}
                              </Badge>
                            </div>
                            <p className="px-0.5 text-[10px] leading-snug text-muted-foreground">
                              {template.description}
                            </p>
                          </div>

                          <div className="mt-3 flex items-center gap-1.5">
                            <Button asChild variant="ghost" size="sm" className="h-7 flex-1 text-[10px] px-2">
                              <Link
                                href={`/profile/preview?template=${encodeURIComponent(template.id)}&theme=${encodeURIComponent(draft.theme)}&accent=${encodeURIComponent(draft.accentColor)}&font=${encodeURIComponent(draft.fontFamily)}`}
                              >
                                Preview
                              </Link>
                            </Button>
                            {unlocked ? (
                              <Button
                                type="button"
                                size="sm"
                                variant={isSelected ? "default" : "outline"}
                                className="h-7 flex-1 text-[10px] px-2"
                                onClick={() =>
                                  setDraft((prev) => ({ ...prev, templateId: template.id }))
                                }
                              >
                                {isSelected ? "Selected" : "Select"}
                              </Button>
                            ) : (
                              <Button
                                type="button"
                                size="sm"
                                variant="outline"
                                className="h-7 flex-1 text-[10px] px-2"
                                onClick={() =>
                                  setUpgradeModalTier(
                                    template.tier === "BUSINESS" ? "BUSINESS" : "PRO",
                                  )
                                }
                              >
                                <Lock className="h-3 w-3" />
                                {template.tier === "BUSINESS" ? "Business" : "Pro"}
                              </Button>
                            )}
                          </div>
                        </div>
                      );
                    })}
                  </div>

                  {/* Theme, Accent Color, and Typography Controls */}
                  <div className="grid gap-4 pt-2 md:grid-cols-3">
                    <div className="space-y-1.5">
                      <Label className="text-[11px] uppercase tracking-wider text-muted-foreground">Theme</Label>
                      <div className="flex flex-wrap gap-1.5">
                        {PORTFOLIO_THEMES.map((t) => (
                          <button
                            key={t.id}
                            type="button"
                            onClick={() => setDraft((prev) => ({ ...prev, theme: t.id }))}
                            className={`inline-flex items-center gap-1.5 rounded-md border px-2.5 py-1 text-[11px] transition-colors cursor-pointer ${
                              draft.theme === t.id
                                ? "border-primary bg-primary/15 text-orange-300 font-medium"
                                : "border-border bg-[#0d0d10] text-zinc-400 hover:text-zinc-200"
                            }`}
                          >
                            <span className="h-2.5 w-2.5 rounded-full border border-white/20" style={{ backgroundColor: t.swatch }} />
                            {t.label}
                          </button>
                        ))}
                      </div>
                    </div>

                    <div className="space-y-1.5">
                      <Label className="text-[11px] uppercase tracking-wider text-muted-foreground">Accent Color</Label>
                      <div className="flex flex-wrap gap-1.5">
                        {PORTFOLIO_ACCENT_COLORS.map((c) => (
                          <button
                            key={c.id}
                            type="button"
                            title={c.label}
                            onClick={() => setDraft((prev) => ({ ...prev, accentColor: c.id }))}
                            className={`inline-flex items-center gap-1.5 rounded-md border px-2 py-1 text-[11px] transition-colors cursor-pointer ${
                              draft.accentColor === c.id
                                ? "border-primary bg-primary/15 text-zinc-100 font-medium"
                                : "border-border bg-[#0d0d10] text-zinc-400 hover:text-zinc-200"
                            }`}
                          >
                            <span className="h-2.5 w-2.5 rounded-full" style={{ backgroundColor: c.swatch }} />
                            {c.label.split(" ")[0]}
                          </button>
                        ))}
                      </div>
                    </div>

                    <div className="space-y-1.5">
                      <Label className="text-[11px] uppercase tracking-wider text-muted-foreground">Typography</Label>
                      <div className="flex flex-wrap gap-1.5">
                        {PORTFOLIO_FONTS.map((f) => (
                          <button
                            key={f.id}
                            type="button"
                            onClick={() => setDraft((prev) => ({ ...prev, fontFamily: f.id }))}
                            className={`rounded-md border px-2.5 py-1 text-[11px] transition-colors cursor-pointer ${
                              draft.fontFamily === f.id
                                ? "border-primary bg-primary/15 text-orange-300 font-medium"
                                : "border-border bg-[#0d0d10] text-zinc-400 hover:text-zinc-200"
                            }`}
                          >
                            {f.label}
                          </button>
                        ))}
                      </div>
                    </div>
                  </div>
                </div>

                {/* Live Embedded Preview */}
                {showLivePreview && (
                  <div className="space-y-2.5 border-b border-border pb-5">
                    <div className="flex flex-wrap items-center justify-between gap-2">
                      <p className="text-xs font-semibold text-foreground">Live Draft Preview</p>
                      <div className="flex items-center rounded-lg border border-border bg-[#0d0d10] p-0.5">
                        <button
                          type="button"
                          onClick={() => setPreviewDevice("desktop")}
                          aria-label="Desktop preview"
                          className={`inline-flex items-center gap-1 rounded px-2.5 py-1 text-[11px] ${
                            previewDevice === "desktop" ? "bg-secondary text-white" : "text-muted-foreground"
                          }`}
                        >
                          <Monitor className="h-3 w-3" /> Desktop
                        </button>
                        <button
                          type="button"
                          onClick={() => setPreviewDevice("mobile")}
                          aria-label="Mobile preview"
                          className={`inline-flex items-center gap-1 rounded px-2.5 py-1 text-[11px] ${
                            previewDevice === "mobile" ? "bg-secondary text-white" : "text-muted-foreground"
                          }`}
                        >
                          <Smartphone className="h-3 w-3" /> Mobile
                        </button>
                      </div>
                    </div>
                    <div
                      className={`mx-auto max-h-[540px] overflow-y-auto rounded-xl border border-border transition-all ${
                        previewDevice === "mobile" ? "max-w-[390px]" : "w-full"
                      }`}
                    >
                      <PublicPortfolioView
                        portfolio={livePreviewDTO}
                        embeddedPreview
                        previewMode
                        isPublished={isPublished}
                        templateOverride={draft.templateId}
                        themeOverride={draft.theme}
                        accentOverride={draft.accentColor}
                        fontOverride={draft.fontFamily}
                      />
                    </div>
                  </div>
                )}

                {/* Identity & Contact Fields */}
                <div className="space-y-4">
                  <p className="text-sm font-semibold text-foreground">2. Public Content &amp; Overrides</p>
                  <div className="grid gap-4 sm:grid-cols-2">
                    <div className="space-y-1.5 sm:col-span-2">
                      <Label htmlFor="pub-slug">Public username</Label>
                      <div className="flex items-center gap-2">
                        <span className="shrink-0 rounded-md border border-border bg-[#0d0d10] px-2.5 py-2 font-mono text-xs text-muted-foreground">
                          /u/
                        </span>
                        <Input
                          id="pub-slug"
                          value={draft.slug}
                          onChange={(e) =>
                            setDraft((prev) => ({
                              ...prev,
                              slug: e.target.value.toLowerCase().replace(/[^a-z0-9-]/g, ""),
                            }))
                          }
                          placeholder="your-name"
                          className="font-mono text-xs"
                        />
                      </div>
                      <div className="min-h-[18px] text-[11px]">
                        {!normalizedSlugDraft ? null : !localSlugValidation.success ? (
                          <p className="flex items-center gap-1 text-red-400">
                            <XCircle className="h-3 w-3 shrink-0" />
                            {localSlugValidation.error.issues[0]?.message}
                          </p>
                        ) : !isSlugChangedFromSaved && savedSettings ? (
                          <p className="flex items-center gap-1 text-emerald-400">
                            <CheckCircle2 className="h-3 w-3 shrink-0" />
                            Your current portfolio URL
                          </p>
                        ) : slugCheckQuery.isFetching || debouncedSlug !== normalizedSlugDraft ? (
                          <p className="text-muted-foreground">Checking availability…</p>
                        ) : slugCheckQuery.data?.available ? (
                          <p className="flex items-center gap-1 text-emerald-400">
                            <CheckCircle2 className="h-3 w-3 shrink-0" />
                            Username is available
                          </p>
                        ) : slugCheckQuery.data ? (
                          <p className="flex items-center gap-1 text-red-400">
                            <XCircle className="h-3 w-3 shrink-0" />
                            {slugCheckQuery.data.reason ?? "Username is unavailable"}
                          </p>
                        ) : null}
                      </div>
                    </div>

                    <div className="space-y-1.5">
                      <Label htmlFor="pub-name">Display name (public override)</Label>
                      <Input
                        id="pub-name"
                        value={draft.displayName}
                        onChange={(e) => setDraft((prev) => ({ ...prev, displayName: e.target.value }))}
                        placeholder={profile.user.name}
                        maxLength={120}
                      />
                    </div>

                    <div className="space-y-1.5">
                      <Label htmlFor="pub-headline">Professional headline</Label>
                      <Input
                        id="pub-headline"
                        value={draft.headline}
                        onChange={(e) => setDraft((prev) => ({ ...prev, headline: e.target.value }))}
                        placeholder="Full Stack Developer | Software Engineer"
                        maxLength={160}
                      />
                    </div>

                    <div className="space-y-1.5">
                      <Label htmlFor="pub-location">Location (public override)</Label>
                      <Input
                        id="pub-location"
                        value={draft.locationOverride}
                        onChange={(e) => setDraft((prev) => ({ ...prev, locationOverride: e.target.value }))}
                        placeholder={profile.profile?.location ?? "e.g., Remote / Bengaluru"}
                        maxLength={120}
                      />
                    </div>

                    <div className="space-y-1.5">
                      <Label htmlFor="pub-availability">Availability badge text</Label>
                      <Input
                        id="pub-availability"
                        value={draft.availabilityOverride}
                        onChange={(e) => setDraft((prev) => ({ ...prev, availabilityOverride: e.target.value }))}
                        placeholder={profile.profile?.availability ?? "e.g., Open to work"}
                        maxLength={80}
                      />
                    </div>

                    <div className="space-y-1.5 sm:col-span-2">
                      <Label htmlFor="pub-image">Profile picture URL</Label>
                      <Input
                        id="pub-image"
                        value={draft.profileImage}
                        onChange={(e) => setDraft((prev) => ({ ...prev, profileImage: e.target.value }))}
                        placeholder="https://…"
                      />
                    </div>

                    <div className="space-y-1.5 sm:col-span-2">
                      <Label htmlFor="pub-about">About / introduction</Label>
                      <Textarea
                        id="pub-about"
                        rows={3}
                        value={draft.about}
                        onChange={(e) => setDraft((prev) => ({ ...prev, about: e.target.value }))}
                        placeholder="Auto-populated from your Career Profile summary."
                        maxLength={4000}
                      />
                    </div>

                    <div className="space-y-1.5">
                      <Label htmlFor="pub-contact-email">Public contact email (opt-in)</Label>
                      <Input
                        id="pub-contact-email"
                        type="email"
                        value={draft.contactEmail}
                        onChange={(e) => setDraft((prev) => ({ ...prev, contactEmail: e.target.value }))}
                        placeholder="hello@yourdomain.com"
                      />
                    </div>

                    <div className="space-y-1.5">
                      <Label htmlFor="pub-contact-phone">Public phone number (opt-in)</Label>
                      <Input
                        id="pub-contact-phone"
                        value={draft.publicPhone}
                        onChange={(e) => setDraft((prev) => ({ ...prev, publicPhone: e.target.value }))}
                        placeholder="Optional — only shown if enabled"
                        maxLength={32}
                      />
                    </div>
                  </div>
                </div>

                {/* Visibility Toggles */}
                <div className="space-y-3 border-t border-border pt-4">
                  <div>
                    <p className="text-xs font-semibold text-foreground">3. Visible sections &amp; privacy</p>
                    <p className="text-[11px] text-muted-foreground">
                      Disabled sections are excluded from both preview and public API responses.
                    </p>
                  </div>
                  <div className="grid gap-2.5 sm:grid-cols-2 lg:grid-cols-3">
                    {VISIBILITY_FIELDS.map(({ key, label, hint }) => (
                      <label
                        key={key}
                        className="flex cursor-pointer items-start gap-2.5 rounded-lg border border-border bg-[#0d0d10] px-3 py-2.5 text-xs hover:border-zinc-700"
                      >
                        <Checkbox
                          checked={draft.visibleSections[key]}
                          onCheckedChange={(checked) => {
                            const next = checked === true;
                            setDraft((prev) => ({
                              ...prev,
                              visibleSections: { ...prev.visibleSections, [key]: next },
                              ...(key === "contactEmail" ? { showContactEmail: next } : {}),
                              ...(key === "contactPhone" ? { showPhone: next } : {}),
                            }));
                          }}
                          className="mt-0.5"
                        />
                        <span className="space-y-0.5">
                          <span className="block font-medium text-zinc-200">{label}</span>
                          {hint && (
                            <span className="block text-[10px] text-muted-foreground">{hint}</span>
                          )}
                        </span>
                      </label>
                    ))}
                  </div>

                  <div className="flex flex-wrap gap-4 pt-1">
                    <label className="flex cursor-pointer items-center gap-2 text-xs text-zinc-300">
                      <Checkbox
                        checked={draft.showAvailability}
                        onCheckedChange={(checked) =>
                          setDraft((prev) => ({ ...prev, showAvailability: checked === true }))
                        }
                      />
                      Show availability badge
                    </label>
                    <label className="flex cursor-pointer items-center gap-2 text-xs text-zinc-300">
                      <Checkbox
                        checked={draft.allowIndexing}
                        onCheckedChange={(checked) =>
                          setDraft((prev) => ({ ...prev, allowIndexing: checked === true }))
                        }
                      />
                      Allow search engines to index this portfolio
                    </label>
                  </div>
                </div>

                {/* Certifications & Achievements Editors */}
                <div className="grid gap-5 border-t border-border pt-4 lg:grid-cols-2">
                  <div className="space-y-2.5">
                    <p className="flex items-center gap-1.5 text-xs font-semibold text-foreground">
                      <Award className="h-3.5 w-3.5 text-primary" /> Certifications
                    </p>
                    <div className="grid gap-2 sm:grid-cols-2">
                      <Input placeholder="Title *" value={newCert.title} onChange={(e) => setNewCert((p) => ({ ...p, title: e.target.value }))} className="h-8 text-xs" />
                      <Input placeholder="Issuer" value={newCert.issuer} onChange={(e) => setNewCert((p) => ({ ...p, issuer: e.target.value }))} className="h-8 text-xs" />
                      <Input placeholder="Year / Date" value={newCert.date} onChange={(e) => setNewCert((p) => ({ ...p, date: e.target.value }))} className="h-8 text-xs" />
                      <div className="flex gap-1.5">
                        <Input placeholder="Credential URL" value={newCert.url} onChange={(e) => setNewCert((p) => ({ ...p, url: e.target.value }))} className="h-8 text-xs" />
                        <Button type="button" size="sm" variant="outline" className="h-8 px-2" onClick={addCertification}>
                          <Plus className="h-3.5 w-3.5" />
                        </Button>
                      </div>
                    </div>
                    {draft.certifications.map((cert, idx) => (
                      <div key={idx} className="flex items-center justify-between gap-2 rounded-lg border border-border bg-[#0d0d10] px-3 py-1.5 text-xs">
                        <span className="truncate text-zinc-200">{cert.title}{cert.issuer ? ` · ${cert.issuer}` : ""}</span>
                        <button type="button" onClick={() => setDraft((p) => ({ ...p, certifications: p.certifications.filter((_, i) => i !== idx) }))} aria-label="Remove certification" className="text-zinc-500 hover:text-red-400">
                          <Trash2 className="h-3.5 w-3.5" />
                        </button>
                      </div>
                    ))}
                  </div>

                  <div className="space-y-2.5">
                    <p className="flex items-center gap-1.5 text-xs font-semibold text-foreground">
                      <Trophy className="h-3.5 w-3.5 text-primary" /> Achievements &amp; Milestones
                    </p>
                    <div className="grid gap-2 sm:grid-cols-2">
                      <Input placeholder="Title *" value={newAch.title} onChange={(e) => setNewAch((p) => ({ ...p, title: e.target.value }))} className="h-8 text-xs" />
                      <Input placeholder="Metric (e.g. Top 5%)" value={newAch.metric} onChange={(e) => setNewAch((p) => ({ ...p, metric: e.target.value }))} className="h-8 text-xs" />
                      <div className="flex gap-1.5 sm:col-span-2">
                        <Input placeholder="Short description" value={newAch.description} onChange={(e) => setNewAch((p) => ({ ...p, description: e.target.value }))} className="h-8 text-xs" />
                        <Button type="button" size="sm" variant="outline" className="h-8 px-2" onClick={addAchievement}>
                          <Plus className="h-3.5 w-3.5" />
                        </Button>
                      </div>
                    </div>
                    {draft.achievements.map((ach, idx) => (
                      <div key={idx} className="flex items-center justify-between gap-2 rounded-lg border border-border bg-[#0d0d10] px-3 py-1.5 text-xs">
                        <span className="truncate text-zinc-200">{ach.title}{ach.metric ? ` (${ach.metric})` : ""}</span>
                        <button type="button" onClick={() => setDraft((p) => ({ ...p, achievements: p.achievements.filter((_, i) => i !== idx) }))} aria-label="Remove achievement" className="text-zinc-500 hover:text-red-400">
                          <Trash2 className="h-3.5 w-3.5" />
                        </button>
                      </div>
                    ))}
                  </div>
                </div>

                {/* Featured & Hidden Projects */}
                {profile.projects.length > 0 && (
                  <div className="space-y-3 border-t border-border pt-4">
                    <p className="text-xs font-semibold text-foreground">Projects curation</p>
                    <div className="space-y-2">
                      {profile.projects.map((project) => {
                        const isHidden = draft.hiddenProjectIds.includes(project.id);
                        const featuredIdx = draft.featuredProjectIds.indexOf(project.id);
                        const isFeatured = featuredIdx !== -1;
                        return (
                          <div key={project.id} className="flex flex-wrap items-center justify-between gap-2 rounded-lg border border-border bg-[#0d0d10] px-3 py-2 text-xs">
                            <label className="flex cursor-pointer items-center gap-2.5">
                              <Checkbox checked={!isHidden} onCheckedChange={() => toggleProjectVisibility(project.id)} />
                              <span className={isHidden ? "text-muted-foreground line-through" : "text-zinc-200 font-medium"}>
                                {project.name}
                              </span>
                            </label>
                            <div className="flex items-center gap-1.5">
                              <Button type="button" size="sm" variant={isFeatured ? "default" : "outline"} className="h-7 px-2.5 text-[11px]" disabled={isHidden} onClick={() => toggleFeaturedProject(project.id)}>
                                <Star className="h-3 w-3" />
                                {isFeatured ? `Featured #${featuredIdx + 1}` : "Feature"}
                              </Button>
                              {isFeatured && (
                                <>
                                  <Button type="button" size="icon" variant="ghost" className="h-7 w-7" disabled={featuredIdx === 0} onClick={() => moveFeaturedProject(project.id, -1)} aria-label={`Move ${project.name} up`}>
                                    <ArrowUp className="h-3.5 w-3.5" />
                                  </Button>
                                  <Button type="button" size="icon" variant="ghost" className="h-7 w-7" disabled={featuredIdx === draft.featuredProjectIds.length - 1} onClick={() => moveFeaturedProject(project.id, 1)} aria-label={`Move ${project.name} down`}>
                                    <ArrowDown className="h-3.5 w-3.5" />
                                  </Button>
                                </>
                              )}
                            </div>
                          </div>
                        );
                      })}
                    </div>
                  </div>
                )}

                {/* Per-link opt-in visibility */}
                {activeLinks.length > 0 && (
                  <div className="space-y-3 border-t border-border pt-4">
                    <p className="text-xs font-semibold text-foreground">Selected public links</p>
                    <div className="grid gap-2 sm:grid-cols-2">
                      {activeLinks.map((link) => (
                        <label key={link.id} className="flex cursor-pointer items-center gap-2.5 rounded-lg border border-border bg-[#0d0d10] px-3 py-2 text-xs">
                          <Checkbox checked={draft.visibleLinkIds.includes(link.id)} onCheckedChange={() => toggleVisibleLink(link.id)} />
                          <div className="min-w-0">
                            <p className="truncate font-medium text-zinc-200">{link.label}</p>
                            <p className="truncate text-[10px] text-muted-foreground">{link.url}</p>
                          </div>
                        </label>
                      ))}
                    </div>
                  </div>
                )}

                {/* Save / Cancel */}
                <div className="flex flex-wrap items-center justify-between gap-2 border-t border-border pt-4">
                  <p className="text-[11px] text-muted-foreground">
                    {isDirty ? "You have unsaved changes." : "All edits are saved."}
                  </p>
                  <div className="flex items-center gap-2">
                    <Button
                      type="button"
                      variant="outline"
                      size="sm"
                      disabled={saveMutation.isPending}
                      onClick={() => {
                        setDraft(buildInitialEditor(settingsQuery.data));
                        setIsEditing(false);
                      }}
                    >
                      Cancel
                    </Button>
                    <Button
                      type="button"
                      size="sm"
                      disabled={(!isDirty && Boolean(savedSettings)) || saveMutation.isPending || !localSlugValidation.success}
                      onClick={() => void handleSave()}
                    >
                      {saveMutation.isPending ? (
                        <Loader2 className="h-3.5 w-3.5 animate-spin" />
                      ) : (
                        <Save className="h-3.5 w-3.5" />
                      )}
                      Save Changes
                    </Button>
                  </div>
                </div>
              </div>
            )}
          </>
        )}
      </CardContent>

      <Dialog open={Boolean(upgradeModalTier)} onOpenChange={(open) => !open && setUpgradeModalTier(null)}>
        <DialogContent>
          <DialogHeader>
            <DialogTitle>Upgrade to {upgradeModalTier === "BUSINESS" ? "Business" : "Pro"}</DialogTitle>
            <DialogDescription>
              Paid subscriptions aren&apos;t active yet in this workspace—no payment has been
              charged. You can still preview every template using your saved profile data, and your
              Free templates (Basic &amp; Profile Card) remain available to publish anytime.
            </DialogDescription>
          </DialogHeader>
          <DialogFooter>
            <Button variant="outline" onClick={() => setUpgradeModalTier(null)}>
              Keep Free Plan
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>
    </Card>
  );
}
