"use client";

import {
  PROFESSIONAL_LINK_CATEGORIES,
  type ProfessionalLinkCategory,
  type ProfessionalLinkDTO,
} from "@applyflow/shared";
import {
  ArrowDown,
  ArrowUp,
  ExternalLink,
  Link2,
  Loader2,
  Pencil,
  Plus,
  Save,
  Trash2,
} from "lucide-react";
import { useState } from "react";
import { toast } from "sonner";
import { useGuestGuard } from "@/components/auth/guest-upgrade-dialog";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from "@/components/ui/select";
import {
  useCreateProfessionalLink,
  useDeleteProfessionalLink,
  useReorderProfessionalLinks,
  useUpdateProfessionalLink,
} from "@/hooks/use-profile";
import { ApiClientError } from "@/lib/api-client";
import { getSafeExternalUrl } from "@/lib/utils";

const CATEGORY_LABELS: Record<ProfessionalLinkCategory, string> = {
  RESUME: "Resume URL",
  PORTFOLIO: "Portfolio URL",
  GITHUB: "GitHub URL",
  LINKEDIN: "LinkedIn URL",
  LEETCODE: "LeetCode URL",
  CODEFORCES: "Codeforces URL",
  GEEKSFORGEEKS: "GeeksforGeeks URL",
  WEBSITE: "Personal Website",
  INTRO_VIDEO: "Introduction Video",
  WALKTHROUGH_VIDEO: "Project Walkthrough Video",
  CUSTOM: "Custom Link",
};

interface LinkDraft {
  label: string;
  url: string;
  description: string;
  category: ProfessionalLinkCategory;
  isActive: boolean;
}

const EMPTY_DRAFT: LinkDraft = {
  label: "",
  url: "",
  description: "",
  category: "PORTFOLIO",
  isActive: true,
};

function isValidHttpUrl(raw: string): boolean {
  try {
    const parsed = new URL(raw.trim());
    return parsed.protocol === "http:" || parsed.protocol === "https:";
  } catch {
    return false;
  }
}

export function ProfessionalLinksCard({ links }: { links: ProfessionalLinkDTO[] }) {
  const { guardGuestAction } = useGuestGuard();
  const createLink = useCreateProfessionalLink();
  const updateLink = useUpdateProfessionalLink();
  const reorderLinks = useReorderProfessionalLinks();
  const deleteLink = useDeleteProfessionalLink();

  const [isAdding, setIsAdding] = useState(false);
  const [addDraft, setAddDraft] = useState<LinkDraft>(EMPTY_DRAFT);
  const [editingId, setEditingId] = useState<string | null>(null);
  const [editDraft, setEditDraft] = useState<LinkDraft>(EMPTY_DRAFT);

  const editingOriginal = links.find((l) => l.id === editingId);
  const isEditDirty = Boolean(
    editingOriginal &&
      (editDraft.label.trim() !== editingOriginal.label ||
        editDraft.url.trim() !== editingOriginal.url ||
        editDraft.description.trim() !== (editingOriginal.description ?? "") ||
        editDraft.category !== editingOriginal.category ||
        editDraft.isActive !== editingOriginal.isActive),
  );

  const handleCreate = async () => {
    if (guardGuestAction("Saving professional links")) return;
    const label = addDraft.label.trim() || CATEGORY_LABELS[addDraft.category];
    if (!isValidHttpUrl(addDraft.url)) {
      toast.error("Enter a valid URL starting with http:// or https://");
      return;
    }
    try {
      await createLink.mutateAsync({
        label,
        url: addDraft.url.trim(),
        description: addDraft.description.trim() || null,
        category: addDraft.category,
        isActive: addDraft.isActive,
      });
      setAddDraft(EMPTY_DRAFT);
      setIsAdding(false);
      toast.success("Professional link added.");
    } catch (err) {
      toast.error(err instanceof ApiClientError ? err.message : "Failed to add link.");
    }
  };

  const handleStartEdit = (link: ProfessionalLinkDTO) => {
    if (guardGuestAction("Updating professional links")) return;
    setEditingId(link.id);
    setEditDraft({
      label: link.label,
      url: link.url,
      description: link.description ?? "",
      category: link.category,
      isActive: link.isActive,
    });
  };

  const handleSaveEdit = async () => {
    if (!editingId) return;
    if (!editDraft.label.trim()) {
      toast.error("Label is required.");
      return;
    }
    if (!isValidHttpUrl(editDraft.url)) {
      toast.error("Enter a valid URL starting with http:// or https://");
      return;
    }
    try {
      await updateLink.mutateAsync({
        id: editingId,
        data: {
          label: editDraft.label.trim(),
          url: editDraft.url.trim(),
          description: editDraft.description.trim() || null,
          category: editDraft.category,
          isActive: editDraft.isActive,
        },
      });
      setEditingId(null);
      toast.success("Professional link updated.");
    } catch (err) {
      toast.error(err instanceof ApiClientError ? err.message : "Failed to update link.");
    }
  };

  const handleToggleActive = async (link: ProfessionalLinkDTO) => {
    try {
      await updateLink.mutateAsync({
        id: link.id,
        data: { isActive: !link.isActive },
      });
      toast.success(link.isActive ? "Link marked inactive." : "Link activated.");
    } catch (err) {
      toast.error(err instanceof ApiClientError ? err.message : "Failed to update link status.");
    }
  };

  const handleMove = async (index: number, direction: -1 | 1) => {
    const targetIndex = index + direction;
    if (targetIndex < 0 || targetIndex >= links.length) return;
    const ids = links.map((l) => l.id);
    const [moved] = ids.splice(index, 1);
    if (!moved) return;
    ids.splice(targetIndex, 0, moved);
    try {
      await reorderLinks.mutateAsync(ids);
    } catch (err) {
      toast.error(err instanceof ApiClientError ? err.message : "Failed to reorder links.");
    }
  };

  return (
    <Card>
      <CardHeader className="flex flex-row items-start justify-between gap-4">
        <div className="space-y-1">
          <CardTitle className="flex items-center gap-2">
            <Link2 className="h-4 w-4 text-primary" />
            Professional Links
          </CardTitle>
          <CardDescription>
            Resume, portfolio, GitHub, coding profiles, video links, and custom links used when
            generating personalized emails.
          </CardDescription>
        </div>
        {!isAdding && (
          <Button type="button" variant="outline" size="sm" onClick={() => setIsAdding(true)}>
            <Plus className="h-3.5 w-3.5" />
            Add Link
          </Button>
        )}
      </CardHeader>
      <CardContent className="space-y-4">
        {isAdding && (
          <div className="rounded-lg border border-primary/30 bg-[#111114] p-4 space-y-3">
            <div className="grid gap-3 sm:grid-cols-2">
              <div className="space-y-1.5">
                <Label>Category</Label>
                <Select
                  value={addDraft.category}
                  onValueChange={(value) => {
                    const cat = value as ProfessionalLinkCategory;
                    setAddDraft((prev) => ({
                      ...prev,
                      category: cat,
                      label: prev.label.trim() ? prev.label : CATEGORY_LABELS[cat].replace(/ URL$/, ""),
                    }));
                  }}
                >
                  <SelectTrigger>
                    <SelectValue />
                  </SelectTrigger>
                  <SelectContent>
                    {PROFESSIONAL_LINK_CATEGORIES.map((cat) => (
                      <SelectItem key={cat} value={cat}>
                        {CATEGORY_LABELS[cat]}
                      </SelectItem>
                    ))}
                  </SelectContent>
                </Select>
              </div>
              <div className="space-y-1.5">
                <Label htmlFor="new-link-label">Label</Label>
                <Input
                  id="new-link-label"
                  value={addDraft.label}
                  onChange={(e) => setAddDraft((p) => ({ ...p, label: e.target.value }))}
                  placeholder="e.g., Resume & Work"
                />
              </div>
            </div>
            <div className="space-y-1.5">
              <Label htmlFor="new-link-url">URL *</Label>
              <Input
                id="new-link-url"
                value={addDraft.url}
                onChange={(e) => setAddDraft((p) => ({ ...p, url: e.target.value }))}
                placeholder="https://..."
              />
            </div>
            <div className="space-y-1.5">
              <Label htmlFor="new-link-desc">Description (optional)</Label>
              <Input
                id="new-link-desc"
                value={addDraft.description}
                onChange={(e) => setAddDraft((p) => ({ ...p, description: e.target.value }))}
                placeholder="Brief context for when this link is useful"
              />
            </div>
            <div className="flex justify-end gap-2">
              <Button
                type="button"
                variant="outline"
                size="sm"
                onClick={() => {
                  setAddDraft(EMPTY_DRAFT);
                  setIsAdding(false);
                }}
              >
                Cancel
              </Button>
              <Button
                type="button"
                size="sm"
                onClick={() => void handleCreate()}
                disabled={createLink.isPending || !addDraft.url.trim()}
              >
                {createLink.isPending ? (
                  <Loader2 className="h-3.5 w-3.5 animate-spin" />
                ) : (
                  <Save className="h-3.5 w-3.5" />
                )}
                Save Link
              </Button>
            </div>
          </div>
        )}

        {links.length === 0 && !isAdding ? (
          <p className="text-xs text-muted-foreground">No professional links added yet.</p>
        ) : (
          links.map((link, index) => {
            const safeUrl = getSafeExternalUrl(link.url);
            if (editingId === link.id) {
              return (
                <div
                  key={link.id}
                  className="rounded-lg border border-primary/30 bg-[#111114] p-4 space-y-3"
                >
                  <div className="grid gap-3 sm:grid-cols-2">
                    <div className="space-y-1.5">
                      <Label>Category</Label>
                      <Select
                        value={editDraft.category}
                        onValueChange={(value) =>
                          setEditDraft((p) => ({ ...p, category: value as ProfessionalLinkCategory }))
                        }
                      >
                        <SelectTrigger>
                          <SelectValue />
                        </SelectTrigger>
                        <SelectContent>
                          {PROFESSIONAL_LINK_CATEGORIES.map((cat) => (
                            <SelectItem key={cat} value={cat}>
                              {CATEGORY_LABELS[cat]}
                            </SelectItem>
                          ))}
                        </SelectContent>
                      </Select>
                    </div>
                    <div className="space-y-1.5">
                      <Label>Label</Label>
                      <Input
                        value={editDraft.label}
                        onChange={(e) => setEditDraft((p) => ({ ...p, label: e.target.value }))}
                      />
                    </div>
                  </div>
                  <div className="space-y-1.5">
                    <Label>URL *</Label>
                    <Input
                      value={editDraft.url}
                      onChange={(e) => setEditDraft((p) => ({ ...p, url: e.target.value }))}
                    />
                  </div>
                  <div className="space-y-1.5">
                    <Label>Description (optional)</Label>
                    <Input
                      value={editDraft.description}
                      onChange={(e) => setEditDraft((p) => ({ ...p, description: e.target.value }))}
                    />
                  </div>
                  <div className="flex items-center justify-between gap-2">
                    <Button
                      type="button"
                      variant="ghost"
                      size="sm"
                      onClick={() => setEditDraft((p) => ({ ...p, isActive: !p.isActive }))}
                    >
                      Status: {editDraft.isActive ? "Active" : "Inactive"}
                    </Button>
                    <div className="flex gap-2">
                      <Button
                        type="button"
                        variant="outline"
                        size="sm"
                        onClick={() => setEditingId(null)}
                      >
                        Cancel
                      </Button>
                      <Button
                        type="button"
                        size="sm"
                        disabled={!isEditDirty || updateLink.isPending}
                        onClick={() => void handleSaveEdit()}
                      >
                        {updateLink.isPending ? (
                          <Loader2 className="h-3.5 w-3.5 animate-spin" />
                        ) : (
                          <Save className="h-3.5 w-3.5" />
                        )}
                        Save Changes
                      </Button>
                    </div>
                  </div>
                </div>
              );
            }

            return (
              <div
                key={link.id}
                className="flex flex-col gap-3 rounded-lg border border-border bg-[#111114] p-3.5 sm:flex-row sm:items-center sm:justify-between"
              >
                <div className="min-w-0 space-y-1">
                  <div className="flex flex-wrap items-center gap-2">
                    <p className="text-sm font-medium text-foreground">{link.label}</p>
                    <Badge variant="outline" className="text-[10px] py-0">
                      {CATEGORY_LABELS[link.category].replace(/ URL$/, "")}
                    </Badge>
                    <Badge
                      variant={link.isActive ? "success" : "secondary"}
                      className="text-[10px] py-0 cursor-pointer"
                      onClick={() => void handleToggleActive(link)}
                    >
                      {link.isActive ? "Active" : "Inactive"}
                    </Badge>
                  </div>
                  {safeUrl ? (
                    <a
                      href={safeUrl}
                      target="_blank"
                      rel="noopener noreferrer"
                      className="inline-flex max-w-full items-center gap-1 truncate text-xs text-primary hover:underline"
                    >
                      <span className="truncate">{safeUrl}</span>
                      <ExternalLink className="h-3 w-3 shrink-0" />
                    </a>
                  ) : (
                    <p className="truncate text-xs text-muted-foreground">{link.url}</p>
                  )}
                  {link.description && (
                    <p className="text-xs text-muted-foreground">{link.description}</p>
                  )}
                </div>

                <div className="flex items-center gap-1 shrink-0">
                  <Button
                    type="button"
                    variant="ghost"
                    size="icon"
                    className="h-8 w-8"
                    disabled={index === 0 || reorderLinks.isPending}
                    onClick={() => void handleMove(index, -1)}
                    aria-label={`Move ${link.label} up`}
                  >
                    <ArrowUp className="h-3.5 w-3.5" />
                  </Button>
                  <Button
                    type="button"
                    variant="ghost"
                    size="icon"
                    className="h-8 w-8"
                    disabled={index === links.length - 1 || reorderLinks.isPending}
                    onClick={() => void handleMove(index, 1)}
                    aria-label={`Move ${link.label} down`}
                  >
                    <ArrowDown className="h-3.5 w-3.5" />
                  </Button>
                  <Button
                    type="button"
                    variant="outline"
                    size="sm"
                    className="h-8 px-2.5 text-xs"
                    onClick={() => handleStartEdit(link)}
                  >
                    <Pencil className="h-3.5 w-3.5" />
                    Edit
                  </Button>
                  <Button
                    type="button"
                    variant="ghost"
                    size="icon"
                    className="h-8 w-8 text-zinc-400 hover:text-red-400"
                    disabled={deleteLink.isPending}
                    onClick={() =>
                      deleteLink.mutate(link.id, {
                        onSuccess: () => toast.success("Professional link removed."),
                        onError: (err) =>
                          toast.error(
                            err instanceof ApiClientError ? err.message : "Failed to remove link.",
                          ),
                      })
                    }
                    aria-label={`Delete ${link.label}`}
                  >
                    <Trash2 className="h-3.5 w-3.5" />
                  </Button>
                </div>
              </div>
            );
          })
        )}
      </CardContent>
    </Card>
  );
}
