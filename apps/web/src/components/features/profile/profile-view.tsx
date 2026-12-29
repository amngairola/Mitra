"use client";

import type {
  CareerProfileResponse,
  EducationDTO,
  ExperienceDTO,
  ProfileMediaType,
  ProjectDTO,
} from "@applyflow/shared";
import { useQueryClient } from "@tanstack/react-query";
import {
  Briefcase,
  CheckCircle2,
  ExternalLink,
  Eye,
  FileText,
  Github,
  GraduationCap,
  Loader2,
  Pencil,
  Plus,
  Save,
  Trash2,
  Video,
  X,
} from "lucide-react";
import { useEffect, useState } from "react";
import { toast } from "sonner";
import { useGuestGuard } from "@/components/auth/guest-upgrade-dialog";
import { ProfessionalLinksCard } from "@/components/features/profile/professional-links-card";
import { ProfileReview } from "@/components/features/profile/profile-review";
import { PublicPortfolioCard } from "@/components/features/profile/public-portfolio-card";
import { ErrorState } from "@/components/shared/error-state";
import { FileDropzone } from "@/components/shared/file-dropzone";
import { ListSkeleton } from "@/components/shared/loading-state";
import { PageHeader } from "@/components/shared/page-header";
import { Alert, AlertDescription, AlertTitle } from "@/components/ui/alert";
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
import { Tabs, TabsContent, TabsList, TabsTrigger } from "@/components/ui/tabs";
import { Textarea } from "@/components/ui/textarea";
import {
  useCreateEducation,
  useCreateExperience,
  useCreateProfileMedia,
  useCreateProject,
  useDeleteEducation,
  useDeleteExperience,
  useDeleteProfileMedia,
  useDeleteProject,
  useProfile,
  useUpdateEducation,
  useUpdateExperience,
  useUpdateProfile,
  useUpdateProject,
  useUploadResume,
} from "@/hooks/use-profile";
import { ApiClientError } from "@/lib/api-client";
import { formatShortDate } from "@/lib/format";
import { queryKeys } from "@/lib/query-keys";
import { getSafeExternalUrl } from "@/lib/utils";
import { profileService } from "@/services/profile.service";

function toIsoOrNull(dateValue: string): string | null {
  if (!dateValue.trim()) return null;
  const parsed = Date.parse(dateValue);
  if (Number.isNaN(parsed)) return null;
  return new Date(parsed).toISOString();
}

function toDateInputValue(iso: string | null): string {
  if (!iso) return "";
  return iso.slice(0, 10);
}

function isValidHttpUrl(value: string): boolean {
  if (!value.trim()) return true;
  try {
    const parsed = new URL(value.trim());
    return parsed.protocol === "http:" || parsed.protocol === "https:";
  } catch {
    return false;
  }
}

function normalizeTechList(value: string): string {
  return value
    .split(",")
    .map((item) => item.trim())
    .filter(Boolean)
    .join(", ");
}

export function ProfileView() {
  const { guardGuestAction } = useGuestGuard();
  const queryClient = useQueryClient();
  const profileQuery = useProfile();
  const updateProfile = useUpdateProfile();
  const uploadResume = useUploadResume();
  const createEducation = useCreateEducation();
  const updateEducation = useUpdateEducation();
  const deleteEducation = useDeleteEducation();
  const createProject = useCreateProject();
  const updateProject = useUpdateProject();
  const deleteProject = useDeleteProject();
  const createExperience = useCreateExperience();
  const updateExperience = useUpdateExperience();
  const deleteExperience = useDeleteExperience();
  const createMedia = useCreateProfileMedia();
  const deleteMedia = useDeleteProfileMedia();

  const [activeTab, setActiveTab] = useState<"edit" | "review">("edit");
  const [selectedResumeFile, setSelectedResumeFile] = useState<File | null>(null);
  const [lastParsedSummary, setLastParsedSummary] = useState<string | null>(null);

  // Personal Information Edit Mode
  const [isEditingPersonal, setIsEditingPersonal] = useState(false);
  const [nameDraft, setNameDraft] = useState("");
  const [preferredRolesDraft, setPreferredRolesDraft] = useState("");
  const [locationDraft, setLocationDraft] = useState("");
  const [availabilityDraft, setAvailabilityDraft] = useState("");

  // Professional Summary Edit Mode
  const [isEditingSummary, setIsEditingSummary] = useState(false);
  const [summaryDraft, setSummaryDraft] = useState("");

  // Skills Edit Mode
  const [isEditingSkills, setIsEditingSkills] = useState(false);
  const [skillInput, setSkillInput] = useState("");
  const [skillsDraft, setSkillsDraft] = useState<string[]>([]);
  const [isSavingSkills, setIsSavingSkills] = useState(false);

  // Work Experience Edit / Add Mode
  const [isAddingExp, setIsAddingExp] = useState(false);
  const [expDraft, setExpDraft] = useState({
    company: "",
    designation: "",
    startDate: "",
    endDate: "",
    description: "",
  });
  const [editingExpId, setEditingExpId] = useState<string | null>(null);
  const [editingExpDraft, setEditingExpDraft] = useState({
    company: "",
    designation: "",
    startDate: "",
    endDate: "",
    description: "",
  });

  // Education Edit / Add Mode
  const [isAddingEdu, setIsAddingEdu] = useState(false);
  const [eduDraft, setEduDraft] = useState({
    institution: "",
    degree: "",
    fieldOfStudy: "",
    startDate: "",
    endDate: "",
    description: "",
  });
  const [editingEduId, setEditingEduId] = useState<string | null>(null);
  const [editingEduDraft, setEditingEduDraft] = useState({
    institution: "",
    degree: "",
    fieldOfStudy: "",
    startDate: "",
    endDate: "",
    description: "",
  });

  // Projects Edit / Add Mode
  const [isAddingProj, setIsAddingProj] = useState(false);
  const [projDraft, setProjDraft] = useState({
    name: "",
    technologies: "",
    projectUrl: "",
    githubUrl: "",
    description: "",
  });
  const [editingProjId, setEditingProjId] = useState<string | null>(null);
  const [editingProjDraft, setEditingProjDraft] = useState({
    name: "",
    technologies: "",
    projectUrl: "",
    githubUrl: "",
    description: "",
  });

  // Media Add Mode
  const [isAddingMedia, setIsAddingMedia] = useState(false);
  const [mediaDraft, setMediaDraft] = useState<{
    type: ProfileMediaType;
    title: string;
    mediaUrl: string;
  }>({
    type: "INTRO_VIDEO",
    title: "",
    mediaUrl: "",
  });

  // Keep non-editing drafts aligned with server state, never overwriting active edits
  useEffect(() => {
    if (!profileQuery.data) return;
    if (!isEditingPersonal) {
      setNameDraft(profileQuery.data.user.name);
      setPreferredRolesDraft((profileQuery.data.profile?.preferredRoles ?? []).join(", "));
      setLocationDraft(profileQuery.data.profile?.location ?? "");
      setAvailabilityDraft(profileQuery.data.profile?.availability ?? "");
    }
    if (!isEditingSummary) {
      setSummaryDraft(profileQuery.data.profile?.summary ?? "");
    }
    if (!isEditingSkills) {
      setSkillsDraft(profileQuery.data.skills.map((s) => s.name));
    }
  }, [profileQuery.data, isEditingPersonal, isEditingSummary, isEditingSkills]);

  const data = profileQuery.data;

  const parsePreferredRoles = (raw: string) =>
    raw
      .split(",")
      .map((s) => s.trim())
      .filter(Boolean)
      .slice(0, 10);

  const isPersonalDirty = Boolean(
    data &&
      isEditingPersonal &&
      (nameDraft.trim() !== data.user.name.trim() ||
        parsePreferredRoles(preferredRolesDraft).join(",") !==
          (data.profile?.preferredRoles ?? []).join(",") ||
        locationDraft.trim() !== (data.profile?.location ?? "") ||
        availabilityDraft.trim() !== (data.profile?.availability ?? "")),
  );
  const isSummaryDirty = Boolean(
    data && isEditingSummary && summaryDraft !== (data.profile?.summary ?? ""),
  );
  const isSkillsDirty = Boolean(
    data &&
      isEditingSkills &&
      JSON.stringify(skillsDraft.map((s) => s.trim().toLowerCase()).sort()) !==
        JSON.stringify(data.skills.map((s) => s.name.trim().toLowerCase()).sort()),
  );

  const editingExpOriginal = data?.experience.find((e) => e.id === editingExpId);
  const isEditingExpDirty = Boolean(
    editingExpOriginal &&
      (editingExpDraft.company.trim() !== editingExpOriginal.company ||
        editingExpDraft.designation.trim() !== editingExpOriginal.designation ||
        editingExpDraft.description.trim() !== editingExpOriginal.description ||
        editingExpDraft.startDate !== toDateInputValue(editingExpOriginal.startDate) ||
        editingExpDraft.endDate !== toDateInputValue(editingExpOriginal.endDate)),
  );

  const editingEduOriginal = data?.education.find((e) => e.id === editingEduId);
  const isEditingEduDirty = Boolean(
    editingEduOriginal &&
      (editingEduDraft.institution.trim() !== editingEduOriginal.institution ||
        editingEduDraft.degree.trim() !== editingEduOriginal.degree ||
        editingEduDraft.fieldOfStudy.trim() !== editingEduOriginal.fieldOfStudy ||
        editingEduDraft.startDate !== toDateInputValue(editingEduOriginal.startDate) ||
        editingEduDraft.endDate !== toDateInputValue(editingEduOriginal.endDate) ||
        editingEduDraft.description.trim() !== (editingEduOriginal.description ?? "")),
  );

  const editingProjOriginal = data?.projects.find((p) => p.id === editingProjId);
  const isEditingProjDirty = Boolean(
    editingProjOriginal &&
      (editingProjDraft.name.trim() !== editingProjOriginal.name ||
        editingProjDraft.description.trim() !== editingProjOriginal.description ||
        normalizeTechList(editingProjDraft.technologies) !==
          editingProjOriginal.technologies.join(", ") ||
        editingProjDraft.githubUrl.trim() !== (editingProjOriginal.githubUrl ?? "") ||
        editingProjDraft.projectUrl.trim() !== (editingProjOriginal.projectUrl ?? "")),
  );

  const isAddingExpDirty = Boolean(
    isAddingExp &&
      (expDraft.company.trim() ||
        expDraft.designation.trim() ||
        expDraft.description.trim() ||
        expDraft.startDate ||
        expDraft.endDate),
  );
  const isAddingEduDirty = Boolean(
    isAddingEdu &&
      (eduDraft.institution.trim() ||
        eduDraft.degree.trim() ||
        eduDraft.fieldOfStudy.trim() ||
        eduDraft.description.trim() ||
        eduDraft.startDate ||
        eduDraft.endDate),
  );
  const isAddingProjDirty = Boolean(
    isAddingProj &&
      (projDraft.name.trim() ||
        projDraft.description.trim() ||
        projDraft.technologies.trim() ||
        projDraft.githubUrl.trim() ||
        projDraft.projectUrl.trim()),
  );

  const hasUnsavedChanges =
    isPersonalDirty ||
    isSummaryDirty ||
    isSkillsDirty ||
    isEditingExpDirty ||
    isEditingEduDirty ||
    isEditingProjDirty ||
    isAddingExpDirty ||
    isAddingEduDirty ||
    isAddingProjDirty;

  useEffect(() => {
    if (!hasUnsavedChanges) return;
    const onBeforeUnload = (event: BeforeUnloadEvent) => {
      event.preventDefault();
      event.returnValue = "";
    };
    window.addEventListener("beforeunload", onBeforeUnload);
    return () => window.removeEventListener("beforeunload", onBeforeUnload);
  }, [hasUnsavedChanges]);

  if (profileQuery.isLoading) return <ListSkeleton rows={4} />;
  if (profileQuery.isError || !data) {
    return (
      <ErrorState
        description={
          profileQuery.error instanceof ApiClientError
            ? profileQuery.error.message
            : "Could not load your career profile from the server."
        }
        onRetry={() => void profileQuery.refetch()}
      />
    );
  }

  const handleTabChange = (nextTab: string) => {
    if (nextTab === "review" && hasUnsavedChanges) {
      const proceed = window.confirm(
        "You have unsaved profile changes. Switch to Review Profile anyway?",
      );
      if (!proceed) return;
    }
    setActiveTab(nextTab as "edit" | "review");
  };

  const handleResumeSelected = async (file: File | null) => {
    if (file && guardGuestAction("Uploading and parsing your resume")) return;
    setSelectedResumeFile(file);
    if (!file) return;

    try {
      const result = await uploadResume.mutateAsync(file);
      const summaryParts = [
        result.parsed.summary ? "summary" : null,
        result.parsed.skills.length > 0 ? `${result.parsed.skills.length} skill(s)` : null,
        result.parsed.experience.length > 0
          ? `${result.parsed.experience.length} work experience item(s)`
          : null,
        result.parsed.education.length > 0
          ? `${result.parsed.education.length} education item(s)`
          : null,
        result.parsed.projects.length > 0 ? `${result.parsed.projects.length} project(s)` : null,
      ].filter(Boolean);

      const mainMsg = summaryParts.length
        ? `Extracted and updated: ${summaryParts.join(", ")}.`
        : "Resume saved. No structured sections matched automatically.";

      setLastParsedSummary(mainMsg);
      toast.success("Resume uploaded and processed.");
      setSelectedResumeFile(null);
    } catch (error) {
      const hasExistingResume = Boolean(data.resume);
      if (error instanceof ApiClientError && error.status < 500) {
        toast.error(
          hasExistingResume
            ? `${error.message} Your previous resume is still available.`
            : error.message,
        );
      } else {
        toast.error(
          hasExistingResume
            ? "Resume upload failed. Your previous resume is still available."
            : "Resume upload failed. Please try again.",
        );
      }
    }
  };

  // Personal Information Save
  const handleSavePersonal = async () => {
    if (guardGuestAction("Saving personal career information")) return;
    if (nameDraft.trim().length < 2) {
      toast.error("Full name must be at least 2 characters.");
      return;
    }
    try {
      await updateProfile.mutateAsync({
        name: nameDraft.trim(),
        summary: data.profile?.summary ?? "",
        preferredRoles: parsePreferredRoles(preferredRolesDraft),
        location: locationDraft.trim() || null,
        availability: availabilityDraft.trim() || null,
      });
      setIsEditingPersonal(false);
      toast.success("Personal information updated.");
    } catch (error) {
      toast.error(
        error instanceof ApiClientError ? error.message : "Failed to update personal information.",
      );
    }
  };

  // Professional Summary Save
  const handleSaveSummary = async () => {
    if (guardGuestAction("Saving personal career information")) return;
    try {
      await updateProfile.mutateAsync({
        name: data.user.name,
        summary: summaryDraft,
      });
      setIsEditingSummary(false);
      toast.success("Professional summary updated.");
    } catch (error) {
      toast.error(
        error instanceof ApiClientError ? error.message : "Failed to update professional summary.",
      );
    }
  };

  // Skills Edit / Save
  const handleAddDraftSkill = () => {
    const trimmed = skillInput.trim();
    if (!trimmed) return;
    if (skillsDraft.some((s) => s.toLowerCase() === trimmed.toLowerCase())) {
      setSkillInput("");
      return;
    }
    setSkillsDraft((prev) => [...prev, trimmed]);
    setSkillInput("");
  };

  const handleSaveSkills = async () => {
    if (guardGuestAction("Saving personal career information")) return;
    setIsSavingSkills(true);
    try {
      const existingByLower = new Map(
        data.skills.map((skill) => [skill.name.trim().toLowerCase(), skill]),
      );
      const desiredByLower = new Map(
        skillsDraft.map((name) => [name.trim().toLowerCase(), name.trim()]),
      );

      const toDelete = data.skills.filter(
        (skill) => !desiredByLower.has(skill.name.trim().toLowerCase()),
      );
      const toCreate = Array.from(desiredByLower.entries())
        .filter(([lower]) => !existingByLower.has(lower))
        .map(([, original]) => original);

      for (const skill of toDelete) {
        await profileService.deleteSkill(skill.id);
      }
      for (const name of toCreate) {
        await profileService.createSkill(name);
      }

      const freshProfile = await profileService.get();
      queryClient.setQueryData<CareerProfileResponse>(queryKeys.profile.current, freshProfile);
      setSkillsDraft(freshProfile.skills.map((s) => s.name));
      setIsEditingSkills(false);
      setSkillInput("");
      toast.success("Skills updated.");
    } catch (error) {
      toast.error(error instanceof ApiClientError ? error.message : "Failed to update skills.");
    } finally {
      setIsSavingSkills(false);
    }
  };

  // Experience Add / Edit
  const handleAddExperience = async () => {
    if (guardGuestAction("Saving personal career information")) return;
    if (!expDraft.company.trim() || !expDraft.designation.trim() || !expDraft.description.trim()) {
      toast.error("Role, company, and description are required.");
      return;
    }
    try {
      await createExperience.mutateAsync({
        company: expDraft.company.trim(),
        designation: expDraft.designation.trim(),
        description: expDraft.description.trim(),
        startDate: toIsoOrNull(expDraft.startDate),
        endDate: toIsoOrNull(expDraft.endDate),
      });
      setExpDraft({ company: "", designation: "", startDate: "", endDate: "", description: "" });
      setIsAddingExp(false);
      toast.success("Work experience added.");
    } catch (error) {
      toast.error(error instanceof ApiClientError ? error.message : "Failed to save experience.");
    }
  };

  const startEditExperience = (item: ExperienceDTO) => {
    setEditingExpId(item.id);
    setEditingExpDraft({
      company: item.company,
      designation: item.designation,
      startDate: toDateInputValue(item.startDate),
      endDate: toDateInputValue(item.endDate),
      description: item.description,
    });
  };

  const handleSaveEditExperience = async () => {
    if (!editingExpId) return;
    if (
      !editingExpDraft.company.trim() ||
      !editingExpDraft.designation.trim() ||
      !editingExpDraft.description.trim()
    ) {
      toast.error("Role, company, and description are required.");
      return;
    }
    try {
      await updateExperience.mutateAsync({
        id: editingExpId,
        data: {
          company: editingExpDraft.company.trim(),
          designation: editingExpDraft.designation.trim(),
          description: editingExpDraft.description.trim(),
          startDate: toIsoOrNull(editingExpDraft.startDate),
          endDate: toIsoOrNull(editingExpDraft.endDate),
        },
      });
      setEditingExpId(null);
      toast.success("Work experience updated.");
    } catch (error) {
      toast.error(error instanceof ApiClientError ? error.message : "Failed to update experience.");
    }
  };

  // Education Add / Edit
  const handleAddEducation = async () => {
    if (!eduDraft.institution.trim() || !eduDraft.degree.trim() || !eduDraft.fieldOfStudy.trim()) {
      toast.error("Institution, degree, and field of study are required.");
      return;
    }
    try {
      await createEducation.mutateAsync({
        institution: eduDraft.institution.trim(),
        degree: eduDraft.degree.trim(),
        fieldOfStudy: eduDraft.fieldOfStudy.trim(),
        startDate: toIsoOrNull(eduDraft.startDate),
        endDate: toIsoOrNull(eduDraft.endDate),
        description: eduDraft.description.trim() || null,
      });
      setEduDraft({
        institution: "",
        degree: "",
        fieldOfStudy: "",
        startDate: "",
        endDate: "",
        description: "",
      });
      setIsAddingEdu(false);
      toast.success("Education added.");
    } catch (error) {
      toast.error(error instanceof ApiClientError ? error.message : "Failed to save education.");
    }
  };

  const startEditEducation = (edu: EducationDTO) => {
    setEditingEduId(edu.id);
    setEditingEduDraft({
      institution: edu.institution,
      degree: edu.degree,
      fieldOfStudy: edu.fieldOfStudy,
      startDate: toDateInputValue(edu.startDate),
      endDate: toDateInputValue(edu.endDate),
      description: edu.description ?? "",
    });
  };

  const handleSaveEditEducation = async () => {
    if (!editingEduId) return;
    if (
      !editingEduDraft.institution.trim() ||
      !editingEduDraft.degree.trim() ||
      !editingEduDraft.fieldOfStudy.trim()
    ) {
      toast.error("Institution, degree, and field of study are required.");
      return;
    }
    try {
      await updateEducation.mutateAsync({
        id: editingEduId,
        data: {
          institution: editingEduDraft.institution.trim(),
          degree: editingEduDraft.degree.trim(),
          fieldOfStudy: editingEduDraft.fieldOfStudy.trim(),
          startDate: toIsoOrNull(editingEduDraft.startDate),
          endDate: toIsoOrNull(editingEduDraft.endDate),
          description: editingEduDraft.description.trim() || null,
        },
      });
      setEditingEduId(null);
      toast.success("Education updated.");
    } catch (error) {
      toast.error(error instanceof ApiClientError ? error.message : "Failed to update education.");
    }
  };

  // Projects Add / Edit
  const handleAddProject = async () => {
    if (!projDraft.name.trim() || !projDraft.description.trim()) {
      toast.error("Project name and description are required.");
      return;
    }
    if (!isValidHttpUrl(projDraft.projectUrl) || !isValidHttpUrl(projDraft.githubUrl)) {
      toast.error("Enter valid http:// or https:// URLs.");
      return;
    }
    const technologies = projDraft.technologies
      .split(",")
      .map((item) => item.trim())
      .filter(Boolean);
    try {
      await createProject.mutateAsync({
        name: projDraft.name.trim(),
        description: projDraft.description.trim(),
        technologies,
        projectUrl: projDraft.projectUrl.trim() || null,
        githubUrl: projDraft.githubUrl.trim() || null,
      });
      setProjDraft({ name: "", technologies: "", projectUrl: "", githubUrl: "", description: "" });
      setIsAddingProj(false);
      toast.success("Project added.");
    } catch (error) {
      toast.error(error instanceof ApiClientError ? error.message : "Failed to save project.");
    }
  };

  const startEditProject = (project: ProjectDTO) => {
    setEditingProjId(project.id);
    setEditingProjDraft({
      name: project.name,
      technologies: project.technologies.join(", "),
      projectUrl: project.projectUrl ?? "",
      githubUrl: project.githubUrl ?? "",
      description: project.description,
    });
  };

  const handleSaveEditProject = async () => {
    if (!editingProjId) return;
    if (!editingProjDraft.name.trim() || !editingProjDraft.description.trim()) {
      toast.error("Project name and description are required.");
      return;
    }
    if (!isValidHttpUrl(editingProjDraft.projectUrl) || !isValidHttpUrl(editingProjDraft.githubUrl)) {
      toast.error("Enter valid http:// or https:// URLs.");
      return;
    }
    const technologies = editingProjDraft.technologies
      .split(",")
      .map((item) => item.trim())
      .filter(Boolean);
    try {
      await updateProject.mutateAsync({
        id: editingProjId,
        data: {
          name: editingProjDraft.name.trim(),
          description: editingProjDraft.description.trim(),
          technologies,
          projectUrl: editingProjDraft.projectUrl.trim() || null,
          githubUrl: editingProjDraft.githubUrl.trim() || null,
        },
      });
      setEditingProjId(null);
      toast.success("Project updated.");
    } catch (error) {
      toast.error(error instanceof ApiClientError ? error.message : "Failed to update project.");
    }
  };

  const handleAddMedia = async () => {
    if (!mediaDraft.title.trim() || !mediaDraft.mediaUrl.trim()) {
      toast.error("Title and media URL are required.");
      return;
    }
    if (!isValidHttpUrl(mediaDraft.mediaUrl)) {
      toast.error("Enter a valid http:// or https:// video URL.");
      return;
    }
    try {
      await createMedia.mutateAsync({
        type: mediaDraft.type,
        title: mediaDraft.title.trim(),
        mediaUrl: mediaDraft.mediaUrl.trim(),
      });
      setMediaDraft({ type: "INTRO_VIDEO", title: "", mediaUrl: "" });
      setIsAddingMedia(false);
      toast.success("Video link saved.");
    } catch (error) {
      toast.error(error instanceof ApiClientError ? error.message : "Failed to save video link.");
    }
  };

  return (
    <div className="space-y-6">
      <PageHeader
        title="Career Profile"
        description="Manage your resume, background, skills, and projects in one place."
      />

      {/* Resume Upload */}
      <Card className="border-primary/30">
        <CardHeader>
          <div className="flex flex-wrap items-center justify-between gap-2">
            <div className="space-y-1">
              <CardTitle className="flex items-center gap-2">
                <FileText className="h-4 w-4 text-primary" />
                Resume
              </CardTitle>
              <CardDescription>
                Upload a PDF resume to extract and update your career details.
              </CardDescription>
            </div>
            {data.resume && (
              <Badge variant="success">
                <CheckCircle2 className="h-3 w-3" />
                Uploaded {formatShortDate(data.resume.uploadedAt)}
              </Badge>
            )}
          </div>
        </CardHeader>
        <CardContent className="space-y-4">
          <FileDropzone
            accept="application/pdf,.pdf"
            label={
              uploadResume.isPending
                ? "Processing resume…"
                : data.resume
                  ? "Replace PDF resume"
                  : "Upload PDF resume"
            }
            helperText="PDF up to 5 MB."
            selectedFileName={selectedResumeFile?.name}
            onFileSelected={(file) => void handleResumeSelected(file)}
          />

          {uploadResume.isPending && (
            <div className="flex items-center gap-2 text-xs text-muted-foreground">
              <Loader2 className="h-3.5 w-3.5 animate-spin text-primary" />
              Extracting profile sections…
            </div>
          )}

          {lastParsedSummary && (
            <Alert className="border-emerald-500/40 bg-emerald-500/10 text-emerald-100">
              <CheckCircle2 className="h-4 w-4 shrink-0 text-emerald-400 mt-0.5" />
              <div className="space-y-0.5">
                <AlertTitle>Resume processed</AlertTitle>
                <AlertDescription>{lastParsedSummary}</AlertDescription>
              </div>
            </Alert>
          )}

          {data.resume?.extractedText && (
            <details className="rounded-lg border border-border bg-[#101013] px-3.5 py-2.5 text-xs">
              <summary className="cursor-pointer font-medium text-zinc-300">
                View extracted text
              </summary>
              <pre className="mt-2 max-h-40 overflow-y-auto whitespace-pre-wrap font-mono text-[11px] text-muted-foreground">
                {data.resume.extractedText}
              </pre>
            </details>
          )}
        </CardContent>
      </Card>

      {/* Public Portfolio */}
      <PublicPortfolioCard profile={data} />

      <Tabs value={activeTab} onValueChange={handleTabChange}>
        <TabsList>
          <TabsTrigger value="edit">
            <Pencil className="h-3.5 w-3.5" />
            Edit Profile
          </TabsTrigger>
          <TabsTrigger value="review">
            <Eye className="h-3.5 w-3.5" />
            Review Profile
          </TabsTrigger>
        </TabsList>

        <TabsContent value="edit" className="space-y-6">
          {/* Personal Information */}
          <Card>
            <CardHeader className="flex flex-row items-start justify-between gap-4">
              <div className="space-y-1">
                <CardTitle>Personal Information</CardTitle>
                <CardDescription>Your name and primary account email.</CardDescription>
              </div>
              {!isEditingPersonal && (
                <Button
                  type="button"
                  variant="outline"
                  size="sm"
                  onClick={() => {
                    setNameDraft(data.user.name);
                    setPreferredRolesDraft((data.profile?.preferredRoles ?? []).join(", "));
                    setLocationDraft(data.profile?.location ?? "");
                    setAvailabilityDraft(data.profile?.availability ?? "");
                    setIsEditingPersonal(true);
                  }}
                >
                  <Pencil className="h-3.5 w-3.5" />
                  Edit
                </Button>
              )}
            </CardHeader>
            <CardContent className="space-y-4">
              {isEditingPersonal ? (
                <>
                  <div className="grid gap-4 sm:grid-cols-2">
                    <div className="space-y-1.5">
                      <Label htmlFor="prof-name">Full name</Label>
                      <Input
                        id="prof-name"
                        value={nameDraft}
                        onChange={(e) => setNameDraft(e.target.value)}
                      />
                    </div>
                    <div className="space-y-1.5">
                      <Label htmlFor="prof-email">Email</Label>
                      <Input id="prof-email" value={data.user.email} readOnly disabled />
                    </div>
                    <div className="space-y-1.5">
                      <Label htmlFor="prof-location">Location / relocation preference</Label>
                      <Input
                        id="prof-location"
                        value={locationDraft}
                        onChange={(e) => setLocationDraft(e.target.value)}
                        placeholder="e.g., Bengaluru / Remote"
                      />
                    </div>
                    <div className="space-y-1.5">
                      <Label htmlFor="prof-availability">Availability / joining timeline</Label>
                      <Input
                        id="prof-availability"
                        value={availabilityDraft}
                        onChange={(e) => setAvailabilityDraft(e.target.value)}
                        placeholder="e.g., Immediate / 2 weeks notice"
                      />
                    </div>
                    <div className="space-y-1.5 sm:col-span-2">
                      <Label htmlFor="prof-roles">Preferred roles (comma-separated)</Label>
                      <Input
                        id="prof-roles"
                        value={preferredRolesDraft}
                        onChange={(e) => setPreferredRolesDraft(e.target.value)}
                        placeholder="e.g., Full-Stack Engineer, Backend Engineer, SDE"
                      />
                    </div>
                  </div>
                  <div className="flex justify-end gap-2">
                    <Button
                      type="button"
                      variant="outline"
                      size="sm"
                      disabled={updateProfile.isPending}
                      onClick={() => {
                        setNameDraft(data.user.name);
                        setPreferredRolesDraft((data.profile?.preferredRoles ?? []).join(", "));
                        setLocationDraft(data.profile?.location ?? "");
                        setAvailabilityDraft(data.profile?.availability ?? "");
                        setIsEditingPersonal(false);
                      }}
                    >
                      Cancel
                    </Button>
                    <Button
                      type="button"
                      size="sm"
                      onClick={() => void handleSavePersonal()}
                      disabled={!isPersonalDirty || updateProfile.isPending}
                    >
                      {updateProfile.isPending ? (
                        <Loader2 className="h-3.5 w-3.5 animate-spin" />
                      ) : (
                        <Save className="h-3.5 w-3.5" />
                      )}
                      Save Changes
                    </Button>
                  </div>
                </>
              ) : (
                <div className="grid gap-4 sm:grid-cols-2">
                  <div>
                    <p className="text-xs text-muted-foreground">Full name</p>
                    <p className="mt-0.5 text-sm font-medium text-foreground">{data.user.name}</p>
                  </div>
                  <div>
                    <p className="text-xs text-muted-foreground">Email</p>
                    <p className="mt-0.5 text-sm font-medium text-foreground">{data.user.email}</p>
                  </div>
                  <div>
                    <p className="text-xs text-muted-foreground">Location</p>
                    <p className="mt-0.5 text-sm text-foreground">
                      {data.profile?.location || "Not specified"}
                    </p>
                  </div>
                  <div>
                    <p className="text-xs text-muted-foreground">Availability</p>
                    <p className="mt-0.5 text-sm text-foreground">
                      {data.profile?.availability || "Not specified"}
                    </p>
                  </div>
                  <div className="sm:col-span-2">
                    <p className="text-xs text-muted-foreground">Preferred roles</p>
                    <p className="mt-0.5 text-sm text-foreground">
                      {data.profile?.preferredRoles && data.profile.preferredRoles.length > 0
                        ? data.profile.preferredRoles.join(", ")
                        : "Not specified"}
                    </p>
                  </div>
                </div>
              )}
            </CardContent>
          </Card>

          {/* Professional Summary */}
          <Card>
            <CardHeader className="flex flex-row items-start justify-between gap-4">
              <div className="space-y-1">
                <CardTitle>Professional Summary</CardTitle>
                <CardDescription>A concise overview of your background and focus.</CardDescription>
              </div>
              {!isEditingSummary && (
                <Button
                  type="button"
                  variant="outline"
                  size="sm"
                  onClick={() => {
                    setSummaryDraft(data.profile?.summary ?? "");
                    setIsEditingSummary(true);
                  }}
                >
                  <Pencil className="h-3.5 w-3.5" />
                  Edit
                </Button>
              )}
            </CardHeader>
            <CardContent className="space-y-4">
              {isEditingSummary ? (
                <>
                  <div className="space-y-1.5">
                    <Label htmlFor="prof-summary">Summary</Label>
                    <Textarea
                      id="prof-summary"
                      rows={4}
                      value={summaryDraft}
                      onChange={(e) => setSummaryDraft(e.target.value)}
                      placeholder="Write a concise summary of your experience and goals…"
                    />
                  </div>
                  <div className="flex justify-end gap-2">
                    <Button
                      type="button"
                      variant="outline"
                      size="sm"
                      disabled={updateProfile.isPending}
                      onClick={() => {
                        setSummaryDraft(data.profile?.summary ?? "");
                        setIsEditingSummary(false);
                      }}
                    >
                      Cancel
                    </Button>
                    <Button
                      type="button"
                      size="sm"
                      onClick={() => void handleSaveSummary()}
                      disabled={!isSummaryDirty || updateProfile.isPending}
                    >
                      {updateProfile.isPending ? (
                        <Loader2 className="h-3.5 w-3.5 animate-spin" />
                      ) : (
                        <Save className="h-3.5 w-3.5" />
                      )}
                      Save Changes
                    </Button>
                  </div>
                </>
              ) : (
                <p className="text-sm text-zinc-200 leading-relaxed whitespace-pre-line">
                  {data.profile?.summary?.trim() || "No professional summary added yet."}
                </p>
              )}
            </CardContent>
          </Card>

          {/* Skills */}
          <Card>
            <CardHeader className="flex flex-row items-start justify-between gap-4">
              <div className="space-y-1">
                <CardTitle>Skills</CardTitle>
                <CardDescription>Technical and domain skills.</CardDescription>
              </div>
              {!isEditingSkills && (
                <Button
                  type="button"
                  variant="outline"
                  size="sm"
                  onClick={() => {
                    setSkillsDraft(data.skills.map((s) => s.name));
                    setSkillInput("");
                    setIsEditingSkills(true);
                  }}
                >
                  <Pencil className="h-3.5 w-3.5" />
                  Edit
                </Button>
              )}
            </CardHeader>
            <CardContent className="space-y-4">
              {isEditingSkills ? (
                <>
                  <div className="flex gap-2">
                    <Input
                      value={skillInput}
                      onChange={(e) => setSkillInput(e.target.value)}
                      placeholder="Add a skill (e.g., GraphQL, Docker)"
                      onKeyDown={(e) => {
                        if (e.key === "Enter") {
                          e.preventDefault();
                          handleAddDraftSkill();
                        }
                      }}
                    />
                    <Button type="button" variant="outline" onClick={handleAddDraftSkill}>
                      <Plus className="h-4 w-4" />
                      Add
                    </Button>
                  </div>

                  {skillsDraft.length === 0 ? (
                    <p className="text-xs text-muted-foreground">No skills selected.</p>
                  ) : (
                    <div className="flex flex-wrap gap-2">
                      {skillsDraft.map((skill) => (
                        <Badge key={skill} variant="secondary" className="gap-1.5 py-1 pl-3 pr-1.5">
                          <span>{skill}</span>
                          <button
                            type="button"
                            onClick={() =>
                              setSkillsDraft((prev) => prev.filter((item) => item !== skill))
                            }
                            className="rounded-full p-0.5 text-zinc-400 hover:bg-zinc-700 hover:text-white cursor-pointer"
                            aria-label={`Remove skill ${skill}`}
                          >
                            <X className="h-3 w-3" />
                          </button>
                        </Badge>
                      ))}
                    </div>
                  )}

                  <div className="flex justify-end gap-2">
                    <Button
                      type="button"
                      variant="outline"
                      size="sm"
                      disabled={isSavingSkills}
                      onClick={() => {
                        setSkillsDraft(data.skills.map((s) => s.name));
                        setSkillInput("");
                        setIsEditingSkills(false);
                      }}
                    >
                      Cancel
                    </Button>
                    <Button
                      type="button"
                      size="sm"
                      onClick={() => void handleSaveSkills()}
                      disabled={!isSkillsDirty || isSavingSkills}
                    >
                      {isSavingSkills ? (
                        <Loader2 className="h-3.5 w-3.5 animate-spin" />
                      ) : (
                        <Save className="h-3.5 w-3.5" />
                      )}
                      Save Changes
                    </Button>
                  </div>
                </>
              ) : data.skills.length === 0 ? (
                <p className="text-xs text-muted-foreground">No skills added yet.</p>
              ) : (
                <div className="flex flex-wrap gap-2">
                  {data.skills.map((skill) => (
                    <Badge key={skill.id} variant="secondary" className="py-1 px-3">
                      {skill.name}
                    </Badge>
                  ))}
                </div>
              )}
            </CardContent>
          </Card>

          {/* Work Experience */}
          <Card>
            <CardHeader className="flex flex-row items-start justify-between gap-4">
              <div className="space-y-1">
                <CardTitle className="flex items-center gap-2">
                  <Briefcase className="h-4 w-4 text-primary" />
                  Work Experience
                </CardTitle>
                <CardDescription>Employment history and internships.</CardDescription>
              </div>
              {!isAddingExp && (
                <Button
                  type="button"
                  variant="outline"
                  size="sm"
                  onClick={() => setIsAddingExp(true)}
                >
                  <Plus className="h-3.5 w-3.5" />
                  Add
                </Button>
              )}
            </CardHeader>
            <CardContent className="space-y-4">
              {data.experience.length === 0 && !isAddingExp && (
                <p className="text-xs text-muted-foreground">No work experience added yet.</p>
              )}

              {data.experience.map((item) =>
                editingExpId === item.id ? (
                  <div
                    key={item.id}
                    className="rounded-lg border border-primary/40 bg-[#111114] p-4 space-y-3"
                  >
                    <div className="grid gap-3 sm:grid-cols-2">
                      <Input
                        placeholder="Role / Title *"
                        value={editingExpDraft.designation}
                        onChange={(e) =>
                          setEditingExpDraft({ ...editingExpDraft, designation: e.target.value })
                        }
                      />
                      <Input
                        placeholder="Company *"
                        value={editingExpDraft.company}
                        onChange={(e) =>
                          setEditingExpDraft({ ...editingExpDraft, company: e.target.value })
                        }
                      />
                      <Input
                        type="date"
                        value={editingExpDraft.startDate}
                        onChange={(e) =>
                          setEditingExpDraft({ ...editingExpDraft, startDate: e.target.value })
                        }
                        aria-label="Edit experience start date"
                      />
                      <Input
                        type="date"
                        value={editingExpDraft.endDate}
                        onChange={(e) =>
                          setEditingExpDraft({ ...editingExpDraft, endDate: e.target.value })
                        }
                        aria-label="Edit experience end date"
                      />
                    </div>
                    <Textarea
                      rows={3}
                      value={editingExpDraft.description}
                      onChange={(e) =>
                        setEditingExpDraft({ ...editingExpDraft, description: e.target.value })
                      }
                    />
                    <div className="flex justify-end gap-2">
                      <Button
                        type="button"
                        variant="outline"
                        size="sm"
                        disabled={updateExperience.isPending}
                        onClick={() => setEditingExpId(null)}
                      >
                        Cancel
                      </Button>
                      <Button
                        type="button"
                        size="sm"
                        onClick={() => void handleSaveEditExperience()}
                        disabled={!isEditingExpDirty || updateExperience.isPending}
                      >
                        {updateExperience.isPending ? (
                          <Loader2 className="h-3.5 w-3.5 animate-spin" />
                        ) : (
                          <Save className="h-3.5 w-3.5" />
                        )}
                        Save Changes
                      </Button>
                    </div>
                  </div>
                ) : (
                  <div
                    key={item.id}
                    className="flex items-start justify-between gap-3 rounded-lg border border-border bg-[#111114] p-4"
                  >
                    <div className="space-y-1 min-w-0">
                      <p className="text-sm font-semibold text-foreground">{item.designation}</p>
                      <p className="text-xs text-orange-300">
                        {item.company}
                        {(item.startDate || item.endDate) &&
                          ` · ${item.startDate ? formatShortDate(item.startDate) : "Unknown"} – ${
                            item.endDate ? formatShortDate(item.endDate) : "Present"
                          }`}
                      </p>
                      <p className="text-xs text-muted-foreground leading-relaxed whitespace-pre-line">
                        {item.description}
                      </p>
                    </div>
                    <div className="flex items-center gap-1 shrink-0">
                      <Button
                        type="button"
                        variant="outline"
                        size="sm"
                        className="h-8 px-2.5 text-xs"
                        onClick={() => startEditExperience(item)}
                        aria-label={`Edit ${item.designation}`}
                      >
                        <Pencil className="h-3.5 w-3.5" />
                        Edit
                      </Button>
                      <Button
                        type="button"
                        variant="ghost"
                        size="icon"
                        className="h-8 w-8 text-zinc-400 hover:text-red-400"
                        onClick={() =>
                          deleteExperience.mutate(item.id, {
                            onSuccess: () => toast.success("Work experience removed."),
                            onError: (err) =>
                              toast.error(
                                err instanceof ApiClientError
                                  ? err.message
                                  : "Failed to remove experience.",
                              ),
                          })
                        }
                        aria-label={`Remove ${item.designation}`}
                      >
                        <Trash2 className="h-3.5 w-3.5" />
                      </Button>
                    </div>
                  </div>
                ),
              )}

              {isAddingExp && (
                <div className="rounded-lg border border-primary/40 bg-[#111114] p-4 space-y-3">
                  <p className="text-xs font-medium text-zinc-200">New work experience</p>
                  <div className="grid gap-3 sm:grid-cols-2">
                    <Input
                      placeholder="Role / Title *"
                      value={expDraft.designation}
                      onChange={(e) => setExpDraft({ ...expDraft, designation: e.target.value })}
                    />
                    <Input
                      placeholder="Company *"
                      value={expDraft.company}
                      onChange={(e) => setExpDraft({ ...expDraft, company: e.target.value })}
                    />
                    <Input
                      type="date"
                      value={expDraft.startDate}
                      onChange={(e) => setExpDraft({ ...expDraft, startDate: e.target.value })}
                      aria-label="Experience start date"
                    />
                    <Input
                      type="date"
                      value={expDraft.endDate}
                      onChange={(e) => setExpDraft({ ...expDraft, endDate: e.target.value })}
                      aria-label="Experience end date"
                    />
                  </div>
                  <Textarea
                    rows={3}
                    placeholder="Responsibilities and key achievements *"
                    value={expDraft.description}
                    onChange={(e) => setExpDraft({ ...expDraft, description: e.target.value })}
                  />
                  <div className="flex justify-end gap-2">
                    <Button
                      type="button"
                      variant="outline"
                      size="sm"
                      disabled={createExperience.isPending}
                      onClick={() => {
                        setIsAddingExp(false);
                        setExpDraft({
                          company: "",
                          designation: "",
                          startDate: "",
                          endDate: "",
                          description: "",
                        });
                      }}
                    >
                      Cancel
                    </Button>
                    <Button
                      type="button"
                      size="sm"
                      onClick={() => void handleAddExperience()}
                      disabled={!isAddingExpDirty || createExperience.isPending}
                    >
                      {createExperience.isPending ? (
                        <Loader2 className="h-3.5 w-3.5 animate-spin" />
                      ) : (
                        <Save className="h-3.5 w-3.5" />
                      )}
                      Save Experience
                    </Button>
                  </div>
                </div>
              )}
            </CardContent>
          </Card>

          {/* Education */}
          <Card>
            <CardHeader className="flex flex-row items-start justify-between gap-4">
              <div className="space-y-1">
                <CardTitle className="flex items-center gap-2">
                  <GraduationCap className="h-4 w-4 text-primary" />
                  Education
                </CardTitle>
                <CardDescription>Academic degrees and institutions.</CardDescription>
              </div>
              {!isAddingEdu && (
                <Button
                  type="button"
                  variant="outline"
                  size="sm"
                  onClick={() => setIsAddingEdu(true)}
                >
                  <Plus className="h-3.5 w-3.5" />
                  Add
                </Button>
              )}
            </CardHeader>
            <CardContent className="space-y-4">
              {data.education.length === 0 && !isAddingEdu && (
                <p className="text-xs text-muted-foreground">No education added yet.</p>
              )}

              {data.education.map((edu) =>
                editingEduId === edu.id ? (
                  <div
                    key={edu.id}
                    className="rounded-lg border border-primary/40 bg-[#111114] p-4 space-y-3"
                  >
                    <div className="grid gap-3 sm:grid-cols-3">
                      <Input
                        placeholder="Institution *"
                        value={editingEduDraft.institution}
                        onChange={(e) =>
                          setEditingEduDraft({ ...editingEduDraft, institution: e.target.value })
                        }
                      />
                      <Input
                        placeholder="Degree *"
                        value={editingEduDraft.degree}
                        onChange={(e) =>
                          setEditingEduDraft({ ...editingEduDraft, degree: e.target.value })
                        }
                      />
                      <Input
                        placeholder="Field of study *"
                        value={editingEduDraft.fieldOfStudy}
                        onChange={(e) =>
                          setEditingEduDraft({ ...editingEduDraft, fieldOfStudy: e.target.value })
                        }
                      />
                    </div>
                    <div className="grid gap-3 sm:grid-cols-2">
                      <Input
                        type="date"
                        value={editingEduDraft.startDate}
                        onChange={(e) =>
                          setEditingEduDraft({ ...editingEduDraft, startDate: e.target.value })
                        }
                      />
                      <Input
                        type="date"
                        value={editingEduDraft.endDate}
                        onChange={(e) =>
                          setEditingEduDraft({ ...editingEduDraft, endDate: e.target.value })
                        }
                      />
                    </div>
                    <Input
                      placeholder="GPA / highlights (optional)"
                      value={editingEduDraft.description}
                      onChange={(e) =>
                        setEditingEduDraft({ ...editingEduDraft, description: e.target.value })
                      }
                    />
                    <div className="flex justify-end gap-2">
                      <Button
                        type="button"
                        variant="outline"
                        size="sm"
                        disabled={updateEducation.isPending}
                        onClick={() => setEditingEduId(null)}
                      >
                        Cancel
                      </Button>
                      <Button
                        type="button"
                        size="sm"
                        onClick={() => void handleSaveEditEducation()}
                        disabled={!isEditingEduDirty || updateEducation.isPending}
                      >
                        {updateEducation.isPending ? (
                          <Loader2 className="h-3.5 w-3.5 animate-spin" />
                        ) : (
                          <Save className="h-3.5 w-3.5" />
                        )}
                        Save Changes
                      </Button>
                    </div>
                  </div>
                ) : (
                  <div
                    key={edu.id}
                    className="flex items-start justify-between gap-3 rounded-lg border border-border bg-[#111114] p-4"
                  >
                    <div className="space-y-1 min-w-0">
                      <p className="text-sm font-semibold text-foreground">{edu.institution}</p>
                      <p className="text-xs text-orange-300">
                        {edu.degree} in {edu.fieldOfStudy}
                      </p>
                      {(edu.startDate || edu.endDate) && (
                        <p className="text-xs text-zinc-400">
                          {edu.startDate ? formatShortDate(edu.startDate) : "Unknown"} –{" "}
                          {edu.endDate ? formatShortDate(edu.endDate) : "Present"}
                        </p>
                      )}
                      {edu.description && (
                        <p className="text-xs text-muted-foreground">{edu.description}</p>
                      )}
                    </div>
                    <div className="flex items-center gap-1 shrink-0">
                      <Button
                        type="button"
                        variant="outline"
                        size="sm"
                        className="h-8 px-2.5 text-xs"
                        onClick={() => startEditEducation(edu)}
                        aria-label={`Edit ${edu.institution}`}
                      >
                        <Pencil className="h-3.5 w-3.5" />
                        Edit
                      </Button>
                      <Button
                        type="button"
                        variant="ghost"
                        size="icon"
                        className="h-8 w-8 text-zinc-400 hover:text-red-400"
                        onClick={() =>
                          deleteEducation.mutate(edu.id, {
                            onSuccess: () => toast.success("Education removed."),
                            onError: (err) =>
                              toast.error(
                                err instanceof ApiClientError
                                  ? err.message
                                  : "Failed to remove education.",
                              ),
                          })
                        }
                        aria-label={`Remove ${edu.institution}`}
                      >
                        <Trash2 className="h-3.5 w-3.5" />
                      </Button>
                    </div>
                  </div>
                ),
              )}

              {isAddingEdu && (
                <div className="rounded-lg border border-primary/40 bg-[#111114] p-4 space-y-3">
                  <p className="text-xs font-medium text-zinc-200">New education</p>
                  <div className="grid gap-3 sm:grid-cols-3">
                    <Input
                      placeholder="Institution *"
                      value={eduDraft.institution}
                      onChange={(e) => setEduDraft({ ...eduDraft, institution: e.target.value })}
                    />
                    <Input
                      placeholder="Degree *"
                      value={eduDraft.degree}
                      onChange={(e) => setEduDraft({ ...eduDraft, degree: e.target.value })}
                    />
                    <Input
                      placeholder="Field of study *"
                      value={eduDraft.fieldOfStudy}
                      onChange={(e) => setEduDraft({ ...eduDraft, fieldOfStudy: e.target.value })}
                    />
                  </div>
                  <div className="grid gap-3 sm:grid-cols-2">
                    <Input
                      type="date"
                      value={eduDraft.startDate}
                      onChange={(e) => setEduDraft({ ...eduDraft, startDate: e.target.value })}
                      aria-label="Education start date"
                    />
                    <Input
                      type="date"
                      value={eduDraft.endDate}
                      onChange={(e) => setEduDraft({ ...eduDraft, endDate: e.target.value })}
                      aria-label="Education end date"
                    />
                  </div>
                  <Input
                    placeholder="GPA / highlights (optional)"
                    value={eduDraft.description}
                    onChange={(e) => setEduDraft({ ...eduDraft, description: e.target.value })}
                  />
                  <div className="flex justify-end gap-2">
                    <Button
                      type="button"
                      variant="outline"
                      size="sm"
                      disabled={createEducation.isPending}
                      onClick={() => {
                        setIsAddingEdu(false);
                        setEduDraft({
                          institution: "",
                          degree: "",
                          fieldOfStudy: "",
                          startDate: "",
                          endDate: "",
                          description: "",
                        });
                      }}
                    >
                      Cancel
                    </Button>
                    <Button
                      type="button"
                      size="sm"
                      onClick={() => void handleAddEducation()}
                      disabled={!isAddingEduDirty || createEducation.isPending}
                    >
                      {createEducation.isPending ? (
                        <Loader2 className="h-3.5 w-3.5 animate-spin" />
                      ) : (
                        <Save className="h-3.5 w-3.5" />
                      )}
                      Save Education
                    </Button>
                  </div>
                </div>
              )}
            </CardContent>
          </Card>

          {/* Projects */}
          <Card>
            <CardHeader className="flex flex-row items-start justify-between gap-4">
              <div className="space-y-1">
                <CardTitle>Projects</CardTitle>
                <CardDescription>Selected software projects and live links.</CardDescription>
              </div>
              {!isAddingProj && (
                <Button
                  type="button"
                  variant="outline"
                  size="sm"
                  onClick={() => setIsAddingProj(true)}
                >
                  <Plus className="h-3.5 w-3.5" />
                  Add
                </Button>
              )}
            </CardHeader>
            <CardContent className="space-y-4">
              {data.projects.length === 0 && !isAddingProj && (
                <p className="text-xs text-muted-foreground">No projects added yet.</p>
              )}

              {data.projects.map((project) =>
                editingProjId === project.id ? (
                  <div
                    key={project.id}
                    className="rounded-lg border border-primary/40 bg-[#111114] p-4 space-y-3"
                  >
                    <div className="grid gap-3 sm:grid-cols-2">
                      <Input
                        placeholder="Project name *"
                        value={editingProjDraft.name}
                        onChange={(e) =>
                          setEditingProjDraft({ ...editingProjDraft, name: e.target.value })
                        }
                      />
                      <Input
                        placeholder="Technologies (comma-separated)"
                        value={editingProjDraft.technologies}
                        onChange={(e) =>
                          setEditingProjDraft({
                            ...editingProjDraft,
                            technologies: e.target.value,
                          })
                        }
                      />
                      <Input
                        placeholder="GitHub URL (https://github.com/…)"
                        value={editingProjDraft.githubUrl}
                        onChange={(e) =>
                          setEditingProjDraft({ ...editingProjDraft, githubUrl: e.target.value })
                        }
                      />
                      <Input
                        placeholder="Live Demo URL (https://…)"
                        value={editingProjDraft.projectUrl}
                        onChange={(e) =>
                          setEditingProjDraft({ ...editingProjDraft, projectUrl: e.target.value })
                        }
                      />
                    </div>
                    <Textarea
                      rows={3}
                      value={editingProjDraft.description}
                      onChange={(e) =>
                        setEditingProjDraft({ ...editingProjDraft, description: e.target.value })
                      }
                    />
                    <div className="flex justify-end gap-2">
                      <Button
                        type="button"
                        variant="outline"
                        size="sm"
                        disabled={updateProject.isPending}
                        onClick={() => setEditingProjId(null)}
                      >
                        Cancel
                      </Button>
                      <Button
                        type="button"
                        size="sm"
                        onClick={() => void handleSaveEditProject()}
                        disabled={!isEditingProjDirty || updateProject.isPending}
                      >
                        {updateProject.isPending ? (
                          <Loader2 className="h-3.5 w-3.5 animate-spin" />
                        ) : (
                          <Save className="h-3.5 w-3.5" />
                        )}
                        Save Changes
                      </Button>
                    </div>
                  </div>
                ) : (
                  <div
                    key={project.id}
                    className="flex items-start justify-between gap-3 rounded-lg border border-border bg-[#111114] p-4"
                  >
                    <div className="space-y-2 min-w-0">
                      <p className="text-sm font-semibold text-foreground">{project.name}</p>
                      <p className="text-xs text-muted-foreground leading-relaxed whitespace-pre-line">
                        {project.description}
                      </p>
                      {project.technologies.length > 0 && (
                        <p className="text-[11px] font-mono text-zinc-400">
                          {project.technologies.join(", ")}
                        </p>
                      )}
                      {(() => {
                        const safeGithubUrl = getSafeExternalUrl(project.githubUrl);
                        const safeProjectUrl = getSafeExternalUrl(project.projectUrl);
                        if (!safeGithubUrl && !safeProjectUrl) return null;
                        return (
                          <div className="flex flex-wrap gap-2 pt-1">
                            {safeGithubUrl && (
                              <Button variant="outline" size="sm" className="h-7 text-xs" asChild>
                                <a href={safeGithubUrl} target="_blank" rel="noopener noreferrer">
                                  <Github className="h-3.5 w-3.5" />
                                  GitHub
                                </a>
                              </Button>
                            )}
                            {safeProjectUrl && (
                              <Button variant="outline" size="sm" className="h-7 text-xs" asChild>
                                <a href={safeProjectUrl} target="_blank" rel="noopener noreferrer">
                                  <ExternalLink className="h-3.5 w-3.5" />
                                  Live Demo
                                </a>
                              </Button>
                            )}
                          </div>
                        );
                      })()}
                    </div>
                    <div className="flex items-center gap-1 shrink-0">
                      <Button
                        type="button"
                        variant="outline"
                        size="sm"
                        className="h-8 px-2.5 text-xs"
                        onClick={() => startEditProject(project)}
                        aria-label={`Edit ${project.name}`}
                      >
                        <Pencil className="h-3.5 w-3.5" />
                        Edit
                      </Button>
                      <Button
                        type="button"
                        variant="ghost"
                        size="icon"
                        className="h-8 w-8 text-zinc-400 hover:text-red-400"
                        onClick={() =>
                          deleteProject.mutate(project.id, {
                            onSuccess: () => toast.success("Project removed."),
                            onError: (err) =>
                              toast.error(
                                err instanceof ApiClientError
                                  ? err.message
                                  : "Failed to remove project.",
                              ),
                          })
                        }
                        aria-label={`Remove ${project.name}`}
                      >
                        <Trash2 className="h-3.5 w-3.5" />
                      </Button>
                    </div>
                  </div>
                ),
              )}

              {isAddingProj && (
                <div className="rounded-lg border border-primary/40 bg-[#111114] p-4 space-y-3">
                  <p className="text-xs font-medium text-zinc-200">New project</p>
                  <div className="grid gap-3 sm:grid-cols-2">
                    <Input
                      placeholder="Project name *"
                      value={projDraft.name}
                      onChange={(e) => setProjDraft({ ...projDraft, name: e.target.value })}
                    />
                    <Input
                      placeholder="Technologies (comma-separated)"
                      value={projDraft.technologies}
                      onChange={(e) => setProjDraft({ ...projDraft, technologies: e.target.value })}
                    />
                    <Input
                      placeholder="GitHub URL (https://github.com/…)"
                      value={projDraft.githubUrl}
                      onChange={(e) => setProjDraft({ ...projDraft, githubUrl: e.target.value })}
                    />
                    <Input
                      placeholder="Live Demo URL (https://…)"
                      value={projDraft.projectUrl}
                      onChange={(e) => setProjDraft({ ...projDraft, projectUrl: e.target.value })}
                    />
                  </div>
                  <Textarea
                    rows={3}
                    placeholder="Project summary *"
                    value={projDraft.description}
                    onChange={(e) => setProjDraft({ ...projDraft, description: e.target.value })}
                  />
                  <div className="flex justify-end gap-2">
                    <Button
                      type="button"
                      variant="outline"
                      size="sm"
                      disabled={createProject.isPending}
                      onClick={() => {
                        setIsAddingProj(false);
                        setProjDraft({
                          name: "",
                          technologies: "",
                          projectUrl: "",
                          githubUrl: "",
                          description: "",
                        });
                      }}
                    >
                      Cancel
                    </Button>
                    <Button
                      type="button"
                      size="sm"
                      onClick={() => void handleAddProject()}
                      disabled={!isAddingProjDirty || createProject.isPending}
                    >
                      {createProject.isPending ? (
                        <Loader2 className="h-3.5 w-3.5 animate-spin" />
                      ) : (
                        <Save className="h-3.5 w-3.5" />
                      )}
                      Save Project
                    </Button>
                  </div>
                </div>
              )}
            </CardContent>
          </Card>

          {/* Professional Links */}
          <ProfessionalLinksCard links={data.links} />

          {/* Video Links */}
          <Card>
            <CardHeader className="flex flex-row items-start justify-between gap-4">
              <div className="space-y-1">
                <CardTitle className="flex items-center gap-2">
                  <Video className="h-4 w-4 text-primary" />
                  Video Links
                </CardTitle>
                <CardDescription>Introduction and project walkthrough links.</CardDescription>
              </div>
              {!isAddingMedia && (
                <Button
                  type="button"
                  variant="outline"
                  size="sm"
                  onClick={() => setIsAddingMedia(true)}
                >
                  <Plus className="h-3.5 w-3.5" />
                  Add
                </Button>
              )}
            </CardHeader>
            <CardContent className="space-y-4">
              {data.media.length === 0 && !isAddingMedia && (
                <p className="text-xs text-muted-foreground">No video links added yet.</p>
              )}

              {data.media.map((item) => (
                <div
                  key={item.id}
                  className="flex items-center justify-between gap-3 rounded-lg border border-border bg-[#111114] p-3.5"
                >
                  <div className="min-w-0">
                    <p className="text-xs font-medium text-foreground">{item.title}</p>
                    {getSafeExternalUrl(item.mediaUrl) ? (
                      <a
                        href={getSafeExternalUrl(item.mediaUrl)!}
                        target="_blank"
                        rel="noopener noreferrer"
                        className="truncate text-[11px] text-primary hover:underline block"
                      >
                        {item.mediaUrl}
                      </a>
                    ) : (
                      <p className="truncate text-[11px] text-muted-foreground">{item.mediaUrl}</p>
                    )}
                  </div>
                  <Button
                    type="button"
                    variant="ghost"
                    size="icon"
                    className="h-8 w-8 shrink-0 text-zinc-400 hover:text-red-400"
                    onClick={() =>
                      deleteMedia.mutate(item.id, {
                        onSuccess: () => toast.success("Video link removed."),
                        onError: (err) =>
                          toast.error(
                            err instanceof ApiClientError
                              ? err.message
                              : "Failed to remove video link.",
                          ),
                      })
                    }
                    aria-label={`Remove ${item.title}`}
                  >
                    <Trash2 className="h-3.5 w-3.5" />
                  </Button>
                </div>
              ))}

              {isAddingMedia && (
                <div className="rounded-lg border border-primary/40 bg-[#111114] p-4 space-y-3">
                  <div className="grid gap-3 sm:grid-cols-3">
                    <Select
                      value={mediaDraft.type}
                      onValueChange={(v) =>
                        setMediaDraft({ ...mediaDraft, type: v as ProfileMediaType })
                      }
                    >
                      <SelectTrigger>
                        <SelectValue />
                      </SelectTrigger>
                      <SelectContent>
                        <SelectItem value="INTRO_VIDEO">Intro Video</SelectItem>
                        <SelectItem value="PROJECT_VIDEO">Project Demo</SelectItem>
                      </SelectContent>
                    </Select>
                    <Input
                      placeholder="Title *"
                      value={mediaDraft.title}
                      onChange={(e) => setMediaDraft({ ...mediaDraft, title: e.target.value })}
                    />
                    <Input
                      placeholder="https://loom.com/share/…"
                      value={mediaDraft.mediaUrl}
                      onChange={(e) => setMediaDraft({ ...mediaDraft, mediaUrl: e.target.value })}
                    />
                  </div>
                  <div className="flex justify-end gap-2">
                    <Button
                      type="button"
                      variant="outline"
                      size="sm"
                      disabled={createMedia.isPending}
                      onClick={() => {
                        setIsAddingMedia(false);
                        setMediaDraft({ type: "INTRO_VIDEO", title: "", mediaUrl: "" });
                      }}
                    >
                      Cancel
                    </Button>
                    <Button
                      type="button"
                      size="sm"
                      onClick={() => void handleAddMedia()}
                      disabled={
                        (!mediaDraft.title.trim() && !mediaDraft.mediaUrl.trim()) ||
                        createMedia.isPending
                      }
                    >
                      {createMedia.isPending ? (
                        <Loader2 className="h-3.5 w-3.5 animate-spin" />
                      ) : (
                        <Save className="h-3.5 w-3.5" />
                      )}
                      Save Link
                    </Button>
                  </div>
                </div>
              )}
            </CardContent>
          </Card>
        </TabsContent>

        <TabsContent value="review">
          <ProfileReview data={data} />
        </TabsContent>
      </Tabs>
    </div>
  );
}
