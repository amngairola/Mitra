import type {
  CareerProfileResponse,
  CreateEducationRequest,
  CreateExperienceRequest,
  CreateProfessionalLinkRequest,
  CreateProfileMediaRequest,
  CreateProjectRequest,
  EducationDTO,
  ExperienceDTO,
  ProfessionalLinkDTO,
  ProfileMediaDTO,
  ProjectDTO,
  ResumeDTO,
  SkillDTO,
  UpdateEducationRequest,
  UpdateExperienceRequest,
  UpdateProfessionalLinkRequest,
  UpdateProfileRequest,
  UpdateProjectRequest,
} from "@applyflow/shared";
import { apiClient } from "@/lib/api-client";

export interface ResumeUploadResponse {
  resume: ResumeDTO;
  parsed: {
    personal?: {
      fullName: string | null;
      email: string | null;
      phone: string | null;
      location: string | null;
    };
    summary: string;
    skills: string[];
    education: Array<unknown>;
    projects: Array<unknown>;
    experience: Array<unknown>;
  };
}

export const profileService = {
  get(signal?: AbortSignal): Promise<CareerProfileResponse> {
    return apiClient.get<CareerProfileResponse>("/api/profile", { signal });
  },

  update(input: UpdateProfileRequest) {
    return apiClient.put<{
      user: CareerProfileResponse["user"];
      profile: NonNullable<CareerProfileResponse["profile"]>;
    }>("/api/profile", input);
  },

  uploadResume(file: File): Promise<ResumeUploadResponse> {
    const formData = new FormData();
    formData.append("resume", file);
    return apiClient.post<ResumeUploadResponse>("/api/profile/resume", formData);
  },

  // Skills
  async createSkill(name: string): Promise<SkillDTO> {
    const res = await apiClient.post<{ skill: SkillDTO }>("/api/profile/skills", { name });
    return res.skill;
  },
  deleteSkill(id: string): Promise<void> {
    return apiClient.delete<void>(`/api/profile/skills/${encodeURIComponent(id)}`);
  },

  // Education
  async createEducation(input: CreateEducationRequest): Promise<EducationDTO> {
    const res = await apiClient.post<{ education: EducationDTO }>("/api/profile/education", input);
    return res.education;
  },
  async updateEducation(id: string, input: UpdateEducationRequest): Promise<EducationDTO> {
    const res = await apiClient.put<{ education: EducationDTO }>(
      `/api/profile/education/${encodeURIComponent(id)}`,
      input,
    );
    return res.education;
  },
  deleteEducation(id: string): Promise<void> {
    return apiClient.delete<void>(`/api/profile/education/${encodeURIComponent(id)}`);
  },

  // Projects
  async createProject(input: CreateProjectRequest): Promise<ProjectDTO> {
    const res = await apiClient.post<{ project: ProjectDTO }>("/api/profile/projects", input);
    return res.project;
  },
  async updateProject(id: string, input: UpdateProjectRequest): Promise<ProjectDTO> {
    const res = await apiClient.put<{ project: ProjectDTO }>(
      `/api/profile/projects/${encodeURIComponent(id)}`,
      input,
    );
    return res.project;
  },
  deleteProject(id: string): Promise<void> {
    return apiClient.delete<void>(`/api/profile/projects/${encodeURIComponent(id)}`);
  },

  // Experience & internships
  async createExperience(input: CreateExperienceRequest): Promise<ExperienceDTO> {
    const res = await apiClient.post<{ experience: ExperienceDTO }>(
      "/api/profile/experience",
      input,
    );
    return res.experience;
  },
  async updateExperience(id: string, input: UpdateExperienceRequest): Promise<ExperienceDTO> {
    const res = await apiClient.put<{ experience: ExperienceDTO }>(
      `/api/profile/experience/${encodeURIComponent(id)}`,
      input,
    );
    return res.experience;
  },
  deleteExperience(id: string): Promise<void> {
    return apiClient.delete<void>(`/api/profile/experience/${encodeURIComponent(id)}`);
  },

  // Media links
  async createMedia(input: CreateProfileMediaRequest): Promise<ProfileMediaDTO> {
    const res = await apiClient.post<{ media: ProfileMediaDTO }>("/api/profile/media", input);
    return res.media;
  },
  deleteMedia(id: string): Promise<void> {
    return apiClient.delete<void>(`/api/profile/media/${encodeURIComponent(id)}`);
  },

  // Professional links
  async createLink(input: CreateProfessionalLinkRequest): Promise<ProfessionalLinkDTO> {
    const res = await apiClient.post<{ link: ProfessionalLinkDTO }>("/api/profile/links", input);
    return res.link;
  },
  async updateLink(
    id: string,
    input: UpdateProfessionalLinkRequest,
  ): Promise<ProfessionalLinkDTO> {
    const res = await apiClient.put<{ link: ProfessionalLinkDTO }>(
      `/api/profile/links/${encodeURIComponent(id)}`,
      input,
    );
    return res.link;
  },
  async reorderLinks(orderedIds: string[]): Promise<ProfessionalLinkDTO[]> {
    const res = await apiClient.patch<{ links: ProfessionalLinkDTO[] }>(
      "/api/profile/links/reorder",
      { orderedIds },
    );
    return res.links;
  },
  deleteLink(id: string): Promise<void> {
    return apiClient.delete<void>(`/api/profile/links/${encodeURIComponent(id)}`);
  },
};
