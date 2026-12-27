"use client";

import type { CareerProfileResponse } from "@applyflow/shared";
import { ExternalLink, FileText, Github, GraduationCap, Link2, Video } from "lucide-react";
import { Avatar, AvatarFallback, AvatarImage } from "@/components/ui/avatar";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import { Separator } from "@/components/ui/separator";
import { formatShortDate, getInitials } from "@/lib/format";
import { getSafeExternalUrl } from "@/lib/utils";
import { useAuth } from "@/providers/auth-provider";

function formatDateRange(start: string | null, end: string | null): string {
  if (!start && !end) return "Dates not specified";
  const startLabel = start ? formatShortDate(start) : "Unknown";
  const endLabel = end ? formatShortDate(end) : "Present";
  return `${startLabel} – ${endLabel}`;
}

export function ProfileReview({ data }: { data: CareerProfileResponse }) {
  const { user: authUser } = useAuth();
  const { user, profile, skills, experience, education, projects, resume, media, links } = data;
  const activeLinks = links.filter((l) => l.isActive);
  const introVideos = media.filter((m) => m.type === "INTRO_VIDEO");
  const projectVideos = media.filter((m) => m.type === "PROJECT_VIDEO");

  return (
    <div className="space-y-6">
      <Card>
        <CardContent className="p-6 space-y-5">
          <div className="flex flex-col gap-4 sm:flex-row sm:items-center">
            <Avatar className="h-16 w-16">
              {authUser?.avatarUrl && (
                <AvatarImage
                  src={authUser.avatarUrl}
                  alt={user.name}
                  referrerPolicy="no-referrer"
                />
              )}
              <AvatarFallback className="text-lg">{getInitials(user.name)}</AvatarFallback>
            </Avatar>
            <div className="space-y-1">
              <div className="flex flex-wrap items-center gap-2">
                <h2 className="text-2xl font-semibold text-foreground">{user.name}</h2>
                <Badge variant="outline" className="text-[10px]">
                  {user.authProvider === "GOOGLE" ? "Google Account" : "Email Account"}
                </Badge>
              </div>
              <p className="text-xs text-muted-foreground">{user.email}</p>
              {(profile?.location || profile?.availability || (profile?.preferredRoles?.length ?? 0) > 0) && (
                <div className="flex flex-wrap gap-2 pt-1 text-[11px] text-zinc-400">
                  {profile?.location && <span>Location: {profile.location}</span>}
                  {profile?.availability && <span>· Availability: {profile.availability}</span>}
                  {profile?.preferredRoles && profile.preferredRoles.length > 0 && (
                    <span>· Target roles: {profile.preferredRoles.join(", ")}</span>
                  )}
                </div>
              )}
            </div>
          </div>

          <Separator />

          <div className="space-y-2">
            <h3 className="text-xs font-semibold uppercase tracking-wider text-zinc-400">
              Professional Summary
            </h3>
            <p className="text-sm text-zinc-200 leading-relaxed whitespace-pre-line">
              {profile?.summary?.trim() || "No summary added yet."}
            </p>
          </div>

          <div className="space-y-2">
            <h3 className="text-xs font-semibold uppercase tracking-wider text-zinc-400">Skills</h3>
            {skills.length === 0 ? (
              <p className="text-xs text-muted-foreground">No skills added yet.</p>
            ) : (
              <div className="flex flex-wrap gap-2">
                {skills.map((skill) => (
                  <Badge key={skill.id} variant="secondary">
                    {skill.name}
                  </Badge>
                ))}
              </div>
            )}
          </div>
        </CardContent>
      </Card>

      <Card>
        <CardHeader>
          <CardTitle className="flex items-center gap-2">
            <Link2 className="h-4 w-4 text-primary" />
            Professional Links
          </CardTitle>
        </CardHeader>
        <CardContent>
          {activeLinks.length === 0 ? (
            <p className="text-xs text-muted-foreground">No active professional links added yet.</p>
          ) : (
            <div className="grid gap-3 sm:grid-cols-2">
              {activeLinks.map((link) => {
                const safeUrl = getSafeExternalUrl(link.url);
                return (
                  <div
                    key={link.id}
                    className="rounded-lg border border-border bg-[#111114] p-3.5 space-y-1"
                  >
                    <div className="flex items-center justify-between gap-2">
                      <p className="text-xs font-medium text-foreground">{link.label}</p>
                      <Badge variant="outline" className="text-[10px] py-0">
                        {link.category}
                      </Badge>
                    </div>
                    {safeUrl && (
                      <a
                        href={safeUrl}
                        target="_blank"
                        rel="noopener noreferrer"
                        className="inline-flex max-w-full items-center gap-1 truncate text-xs text-primary hover:underline"
                      >
                        <span className="truncate">{safeUrl}</span>
                        <ExternalLink className="h-3 w-3 shrink-0" />
                      </a>
                    )}
                    {link.description && (
                      <p className="text-[11px] text-muted-foreground">{link.description}</p>
                    )}
                  </div>
                );
              })}
            </div>
          )}
        </CardContent>
      </Card>

      <div className="grid gap-6 lg:grid-cols-2">
        <Card>
          <CardHeader>
            <CardTitle>Work Experience</CardTitle>
          </CardHeader>
          <CardContent className="space-y-4">
            {experience.length === 0 ? (
              <p className="text-xs text-muted-foreground">No work experience added yet.</p>
            ) : (
              experience.map((item) => (
                <div
                  key={item.id}
                  className="rounded-lg border border-border bg-[#111114] p-4 space-y-1.5"
                >
                  <p className="text-sm font-semibold text-foreground">{item.designation}</p>
                  <p className="text-xs text-orange-300">
                    {item.company} · {formatDateRange(item.startDate, item.endDate)}
                  </p>
                  <p className="text-xs text-muted-foreground leading-relaxed whitespace-pre-line">
                    {item.description}
                  </p>
                </div>
              ))
            )}
          </CardContent>
        </Card>

        <Card>
          <CardHeader>
            <CardTitle className="flex items-center gap-2">
              <GraduationCap className="h-4 w-4 text-primary" />
              Education
            </CardTitle>
          </CardHeader>
          <CardContent className="space-y-4">
            {education.length === 0 ? (
              <p className="text-xs text-muted-foreground">No education records added yet.</p>
            ) : (
              education.map((edu) => (
                <div
                  key={edu.id}
                  className="rounded-lg border border-border bg-[#111114] p-4 space-y-1"
                >
                  <p className="text-sm font-semibold text-foreground">{edu.institution}</p>
                  <p className="text-xs text-orange-300">
                    {edu.degree} in {edu.fieldOfStudy}
                  </p>
                  <p className="text-xs text-zinc-400">
                    {formatDateRange(edu.startDate, edu.endDate)}
                  </p>
                  {edu.description && (
                    <p className="text-xs text-muted-foreground pt-1">{edu.description}</p>
                  )}
                </div>
              ))
            )}
          </CardContent>
        </Card>
      </div>

      <Card>
        <CardHeader>
          <CardTitle>Projects</CardTitle>
        </CardHeader>
        <CardContent className="grid gap-4 md:grid-cols-2">
          {projects.length === 0 ? (
            <p className="text-xs text-muted-foreground">No projects added yet.</p>
          ) : (
            projects.map((project) => {
            const safeGithubUrl = getSafeExternalUrl(project.githubUrl);
            const safeProjectUrl = getSafeExternalUrl(project.projectUrl);
            return (
              <div
                key={project.id}
                className="rounded-lg border border-border bg-[#111114] p-4 space-y-2"
              >
                <div className="flex items-start justify-between gap-2">
                  <p className="text-sm font-semibold text-foreground">{project.name}</p>
                  <div className="flex items-center gap-2">
                    {safeProjectUrl && (
                      <a
                        href={safeProjectUrl}
                        target="_blank"
                        rel="noopener noreferrer"
                        className="text-zinc-400 hover:text-primary"
                        aria-label={`Open ${project.name}`}
                      >
                        <ExternalLink className="h-4 w-4" />
                      </a>
                    )}
                    {safeGithubUrl && (
                      <a
                        href={safeGithubUrl}
                        target="_blank"
                        rel="noopener noreferrer"
                        className="text-[11px] text-primary hover:underline"
                      >
                        GitHub
                      </a>
                    )}
                  </div>
                </div>
                {project.technologies.length > 0 && (
                  <p className="text-[11px] font-mono text-zinc-400">
                    {project.technologies.join(", ")}
                  </p>
                )}
                <p className="text-xs text-muted-foreground leading-relaxed whitespace-pre-line">
                  {project.description}
                </p>
                {(safeGithubUrl || safeProjectUrl) && (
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
                )}
              </div>
            );
          })
          )}
        </CardContent>
      </Card>

      <Card>
        <CardHeader>
          <CardTitle className="flex items-center gap-2">
            <Link2 className="h-4 w-4 text-primary" />
            Professional Links
          </CardTitle>
        </CardHeader>
        <CardContent>
          {activeLinks.length === 0 ? (
            <p className="text-xs text-muted-foreground">No active professional links added yet.</p>
          ) : (
            <div className="grid gap-3 sm:grid-cols-2">
              {activeLinks.map((link) => {
                const safeUrl = getSafeExternalUrl(link.url);
                return (
                  <div
                    key={link.id}
                    className="rounded-lg border border-border bg-[#111114] p-3.5 space-y-1"
                  >
                    <div className="flex items-center justify-between gap-2">
                      <p className="text-xs font-medium text-foreground">{link.label}</p>
                      <Badge variant="outline" className="text-[10px] py-0">
                        {link.category}
                      </Badge>
                    </div>
                    {safeUrl && (
                      <a
                        href={safeUrl}
                        target="_blank"
                        rel="noopener noreferrer"
                        className="inline-flex max-w-full items-center gap-1 truncate text-xs text-primary hover:underline"
                      >
                        <span className="truncate">{safeUrl}</span>
                        <ExternalLink className="h-3 w-3 shrink-0" />
                      </a>
                    )}
                    {link.description && (
                      <p className="text-[11px] text-muted-foreground">{link.description}</p>
                    )}
                  </div>
                );
              })}
            </div>
          )}
        </CardContent>
      </Card>

      <div className="grid gap-6 lg:grid-cols-2">
        <Card>
          <CardHeader>
            <CardTitle className="flex items-center gap-2">
              <FileText className="h-4 w-4 text-primary" />
              Uploaded Resume
            </CardTitle>
          </CardHeader>
          <CardContent>
            {resume ? (
              <div className="rounded-lg border border-border bg-[#111114] p-4 space-y-2">
                <p className="text-sm font-medium text-foreground">PDF resume stored securely</p>
                <p className="text-xs text-muted-foreground">
                  Uploaded {formatShortDate(resume.uploadedAt)}
                </p>
              </div>
            ) : (
              <p className="text-sm text-muted-foreground">No resume uploaded yet.</p>
            )}
          </CardContent>
        </Card>

        <Card>
          <CardHeader>
            <CardTitle className="flex items-center gap-2">
              <Video className="h-4 w-4 text-primary" />
              Video Links
            </CardTitle>
          </CardHeader>
          <CardContent className="space-y-3">
            {introVideos.length === 0 && projectVideos.length === 0 ? (
              <p className="text-xs text-muted-foreground">No video links added yet.</p>
            ) : (
              media.map((video) => {
                const safeMediaUrl = getSafeExternalUrl(video.mediaUrl);
                return (
                  <div key={video.id} className="rounded-lg border border-border bg-[#111114] p-3.5">
                    <p className="text-[11px] uppercase tracking-wider text-zinc-500">
                      {video.type === "INTRO_VIDEO" ? "Introduction Video" : "Project Demo"}
                    </p>
                    <p className="text-xs font-medium text-foreground mt-0.5">{video.title}</p>
                    {safeMediaUrl && (
                      <a
                        href={safeMediaUrl}
                        target="_blank"
                        rel="noopener noreferrer"
                        className="mt-0.5 inline-flex items-center gap-1.5 text-xs text-primary hover:underline break-all"
                      >
                        {safeMediaUrl}
                        <ExternalLink className="h-3 w-3 shrink-0" />
                      </a>
                    )}
                  </div>
                );
              })
            )}
          </CardContent>
        </Card>
      </div>
    </div>
  );
}
