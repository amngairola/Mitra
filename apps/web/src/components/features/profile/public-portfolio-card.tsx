"use client";

import {
  DEFAULT_PUBLIC_VISIBLE_SECTIONS,
  publicSlugSchema,
  type CareerProfileResponse,
  type PublicVisibleSections,
} from "@applyflow/shared";
import {
  ArrowDown,
  ArrowUp,
  Check,
  CheckCircle2,
  Copy,
  ExternalLink,
  Eye,
  Globe2,
  Loader2,
  Lock,
  Pencil,
  Save,
  Star,
  XCircle,
} from "lucide-react";
import Link from "next/link";
import { useEffect, useMemo, useState } from "react";
import { toast } from "sonner";
import { SharePortfolioMenu } from "@/components/portfolio/share-portfolio-menu";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card";
import { Checkbox } from "@/components/ui/checkbox";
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
  useUnpublishPublicProfile,
} from "@/hooks/use-public-profile";
import { ApiClientError } from "@/lib/api-client";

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
  { key: "resumeLink", label: "Resume link", hint: "Uses an opted-in Resume link below" },
  { key: "introVideo", label: "Introduction video" },
  { key: "walkthroughVideos", label: "Project walkthrough videos" },
  {
    key: "contactEmail",
    label: "Public contact email",
    hint: "Uses only the email entered above",
  },
];

interface EditorState {
  slug: string;
  allowIndexing: boolean;
  headline: string;
  about: string;
  profileImage: string;
  contactEmail: string;
  showContactEmail: boolean;
  showAvailability: boolean;
  visibleSections: PublicVisibleSections;
  featuredProjectIds: string[];
  hiddenProjectIds: string[];
  visibleLinkIds: string[];
}

function buildInitialEditor(
  settings: ReturnType<typeof usePublicProfileSettings>["data"],
): EditorState {
  const s = settings?.settings;
  return {
    slug: s?.slug ?? settings?.suggestedSlug ?? "",
    allowIndexing: s?.allowIndexing ?? true,
    headline: s?.headline ?? "",
    about: s?.about ?? "",
    profileImage: s?.profileImage ?? "",
    contactEmail: s?.contactEmail ?? "",
    showContactEmail: s?.showContactEmail ?? false,
    showAvailability: s?.showAvailability ?? false,
    visibleSections: s ? { ...s.visibleSections } : { ...DEFAULT_PUBLIC_VISIBLE_SECTIONS },
    featuredProjectIds: s ? [...s.featuredProjectIds] : [],
    hiddenProjectIds: s ? [...s.hiddenProjectIds] : [],
    visibleLinkIds: s ? [...s.visibleLinkIds] : [],
  };
}

export function PublicPortfolioCard({ profile }: { profile: CareerProfileResponse }) {
  const settingsQuery = usePublicProfileSettings();
  const saveMutation = useSavePublicProfileSettings();
  const publishMutation = usePublishPublicProfile();
  const unpublishMutation = useUnpublishPublicProfile();
  const { copiedKey, copy } = useCopyToClipboard();

  const [isEditing, setIsEditing] = useState(false);
  const [origin, setOrigin] = useState("");
  const [draft, setDraft] = useState<EditorState>(() => buildInitialEditor(undefined));

  useEffect(() => {
    if (typeof window !== "undefined") {
      setOrigin(window.location.origin);
    }
  }, []);

  useEffect(() => {
    if (!settingsQuery.data || isEditing) return;
    setDraft(buildInitialEditor(settingsQuery.data));
  }, [settingsQuery.data, isEditing]);

  const savedSettings = settingsQuery.data?.settings ?? null;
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

  const activeLinks = useMemo(
    () => profile.links.filter((link) => link.isActive),
    [profile.links],
  );

  const handleSave = async (): Promise<boolean> => {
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

    try {
      await saveMutation.mutateAsync({
        slug: normalizedSlugDraft,
        allowIndexing: draft.allowIndexing,
        headline: draft.headline.trim() || null,
        about: draft.about.trim() || null,
        profileImage: draft.profileImage.trim() || null,
        contactEmail: draft.contactEmail.trim() || null,
        showContactEmail: draft.visibleSections.contactEmail && Boolean(draft.contactEmail.trim()),
        showAvailability: draft.showAvailability,
        visibleSections: draft.visibleSections,
        featuredProjectIds: draft.featuredProjectIds,
        hiddenProjectIds: draft.hiddenProjectIds,
        visibleLinkIds: draft.visibleLinkIds,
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
    if (isPublished) {
      try {
        await unpublishMutation.mutateAsync();
        toast.success("Public portfolio unpublished.");
      } catch (err) {
        toast.error(err instanceof ApiClientError ? err.message : "Failed to unpublish portfolio.");
      }
      return;
    }

    if (!savedSettings) {
      if (!isEditing) {
        setDraft(buildInitialEditor(settingsQuery.data));
        setIsEditing(true);
        toast.message("Review your username and visibility settings, save, then publish.");
        return;
      }
      const savedOk = await handleSave();
      if (!savedOk) return;
    } else if (isDirty) {
      const savedOk = await handleSave();
      if (!savedOk) return;
    }

    try {
      await publishMutation.mutateAsync();
      toast.success("Public portfolio is now live.");
    } catch (err) {
      toast.error(err instanceof ApiClientError ? err.message : "Failed to publish portfolio.");
    }
  };

  const toggleProjectVisibility = (projectId: string) => {
    setDraft((prev) => {
      const isHidden = prev.hiddenProjectIds.includes(projectId);
      if (isHidden) {
        return {
          ...prev,
          hiddenProjectIds: prev.hiddenProjectIds.filter((id) => id !== projectId),
        };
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
        return {
          ...prev,
          featuredProjectIds: prev.featuredProjectIds.filter((id) => id !== projectId),
        };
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

  const isTogglingPublish = publishMutation.isPending || unpublishMutation.isPending;

  return (
    <Card>
      <CardHeader>
        <div className="flex flex-wrap items-start justify-between gap-4">
          <div className="space-y-1">
            <div className="flex flex-wrap items-center gap-2">
              <CardTitle className="flex items-center gap-2">
                <Globe2 className="h-4 w-4 text-primary" />
                Public Portfolio
              </CardTitle>
              <Badge variant={isPublished ? "success" : "secondary"}>
                {isPublished ? (
                  <CheckCircle2 className="h-3 w-3" />
                ) : (
                  <Lock className="h-3 w-3" />
                )}
                {isPublished ? "Published" : "Private"}
              </Badge>
            </div>
            <CardDescription>
              Share a read-only portfolio page with only the sections you explicitly choose to show.
            </CardDescription>
          </div>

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
      </CardHeader>

      <CardContent className="space-y-4">
        {settingsQuery.isLoading ? (
          <div className="flex items-center gap-2 text-xs text-muted-foreground">
            <Loader2 className="h-3.5 w-3.5 animate-spin" />
            Loading public portfolio settings…
          </div>
        ) : (
          <>
            {/* URL Bar + Quick Actions */}
            <div className="flex flex-col gap-3 rounded-lg border border-border bg-[#111114] p-3.5 sm:flex-row sm:items-center sm:justify-between">
              <div className="min-w-0">
                <p className="text-[11px] font-medium uppercase tracking-wider text-muted-foreground">
                  Public portfolio URL
                </p>
                {publicPath ? (
                  <p className="truncate font-mono text-xs text-zinc-200 mt-0.5">{publicFullUrl}</p>
                ) : (
                  <p className="text-xs text-muted-foreground mt-0.5">Not configured yet</p>
                )}
              </div>

              <div className="flex flex-wrap items-center gap-2">
                <Button asChild type="button" variant="outline" size="sm">
                  <Link href="/profile/preview">
                    <Eye className="h-3.5 w-3.5" />
                    Preview Profile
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
                    <Button asChild type="button" variant="ghost" size="sm">
                      <Link href={publicPath} target="_blank" rel="noopener noreferrer">
                        <ExternalLink className="h-3.5 w-3.5" />
                        Open
                      </Link>
                    </Button>
                  </>
                )}
                {!isEditing && (
                  <Button
                    type="button"
                    variant="outline"
                    size="sm"
                    onClick={() => {
                      setDraft(buildInitialEditor(settingsQuery.data));
                      setIsEditing(true);
                    }}
                  >
                    <Pencil className="h-3.5 w-3.5" />
                    Edit Public Profile
                  </Button>
                )}
              </div>
            </div>

            {isEditing && (
              <div className="space-y-6 rounded-xl border border-primary/35 bg-[#111114] p-5">
                {/* Slug & Core Public Details */}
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
                    <Label htmlFor="pub-image">Profile picture URL</Label>
                    <Input
                      id="pub-image"
                      value={draft.profileImage}
                      onChange={(e) =>
                        setDraft((prev) => ({ ...prev, profileImage: e.target.value }))
                      }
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
                      placeholder="Leave blank to use your Career Profile summary when About is enabled."
                      maxLength={4000}
                    />
                  </div>

                  <div className="space-y-1.5 sm:col-span-2">
                    <Label htmlFor="pub-contact-email">Public contact email</Label>
                    <Input
                      id="pub-contact-email"
                      type="email"
                      value={draft.contactEmail}
                      onChange={(e) =>
                        setDraft((prev) => ({ ...prev, contactEmail: e.target.value }))
                      }
                      placeholder="Optional — never defaults to your private account email"
                    />
                  </div>
                </div>

                {/* Visibility Toggles */}
                <div className="space-y-3 border-t border-border pt-4">
                  <div>
                    <p className="text-xs font-semibold text-foreground">Visible sections</p>
                    <p className="text-[11px] text-muted-foreground">
                      Choose exactly what appears publicly. Disabled items are excluded from the
                      public page.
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

                {/* Featured & Hidden Projects */}
                {profile.projects.length > 0 && (
                  <div className="space-y-3 border-t border-border pt-4">
                    <div>
                      <p className="text-xs font-semibold text-foreground">Projects curation</p>
                      <p className="text-[11px] text-muted-foreground">
                        Show or hide individual projects, mark featured work, and reorder featured
                        cards.
                      </p>
                    </div>
                    <div className="space-y-2">
                      {profile.projects.map((project) => {
                        const isHidden = draft.hiddenProjectIds.includes(project.id);
                        const featuredIdx = draft.featuredProjectIds.indexOf(project.id);
                        const isFeatured = featuredIdx !== -1;
                        return (
                          <div
                            key={project.id}
                            className="flex flex-wrap items-center justify-between gap-2 rounded-lg border border-border bg-[#0d0d10] px-3 py-2 text-xs"
                          >
                            <label className="flex cursor-pointer items-center gap-2.5">
                              <Checkbox
                                checked={!isHidden}
                                onCheckedChange={() => toggleProjectVisibility(project.id)}
                              />
                              <span className={isHidden ? "text-muted-foreground line-through" : "text-zinc-200 font-medium"}>
                                {project.name}
                              </span>
                            </label>

                            <div className="flex items-center gap-1.5">
                              <Button
                                type="button"
                                size="sm"
                                variant={isFeatured ? "default" : "outline"}
                                className="h-7 px-2.5 text-[11px]"
                                disabled={isHidden}
                                onClick={() => toggleFeaturedProject(project.id)}
                              >
                                <Star className="h-3 w-3" />
                                {isFeatured ? `Featured #${featuredIdx + 1}` : "Feature"}
                              </Button>
                              {isFeatured && (
                                <>
                                  <Button
                                    type="button"
                                    size="icon"
                                    variant="ghost"
                                    className="h-7 w-7"
                                    disabled={featuredIdx === 0}
                                    onClick={() => moveFeaturedProject(project.id, -1)}
                                    aria-label={`Move ${project.name} up`}
                                  >
                                    <ArrowUp className="h-3.5 w-3.5" />
                                  </Button>
                                  <Button
                                    type="button"
                                    size="icon"
                                    variant="ghost"
                                    className="h-7 w-7"
                                    disabled={featuredIdx === draft.featuredProjectIds.length - 1}
                                    onClick={() => moveFeaturedProject(project.id, 1)}
                                    aria-label={`Move ${project.name} down`}
                                  >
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
                    <div>
                      <p className="text-xs font-semibold text-foreground">
                        Selected public links
                      </p>
                      <p className="text-[11px] text-muted-foreground">
                        Only checked links appear on your public portfolio.
                      </p>
                    </div>
                    <div className="grid gap-2 sm:grid-cols-2">
                      {activeLinks.map((link) => (
                        <label
                          key={link.id}
                          className="flex cursor-pointer items-center gap-2.5 rounded-lg border border-border bg-[#0d0d10] px-3 py-2 text-xs"
                        >
                          <Checkbox
                            checked={draft.visibleLinkIds.includes(link.id)}
                            onCheckedChange={() => toggleVisibleLink(link.id)}
                          />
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
                <div className="flex flex-wrap items-center justify-end gap-2 border-t border-border pt-4">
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
                    disabled={!isDirty || saveMutation.isPending || !localSlugValidation.success}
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
            )}
          </>
        )}
      </CardContent>
    </Card>
  );
}
