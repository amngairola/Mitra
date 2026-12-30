"use client";

import type { StrategyExecutionSnapshot, StrategyStepName } from "@applyflow/shared";
import { Check, Copy, ExternalLink } from "lucide-react";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { useCopyToClipboard } from "@/hooks/use-copy-to-clipboard";

interface StrategyNodeDetailsProps {
  step: StrategyStepName;
  execution: StrategyExecutionSnapshot;
  error?: string | null;
}

export function StrategyNodeDetails({ step, execution, error }: StrategyNodeDetailsProps) {
  const { copy, copiedKey } = useCopyToClipboard();

  if (error) {
    return (
      <div className="rounded-md border border-destructive/35 bg-destructive/10 px-2.5 py-2 text-[11px] text-destructive">
        {error}
      </div>
    );
  }

  switch (step) {
    case "jd_analysis": {
      const jd = execution.jdAnalysis;
      if (!jd) return null;
      return (
        <div className="space-y-2 text-[11px] text-foreground/90">
          <p className="text-muted-foreground leading-relaxed">{jd.summary}</p>
          {jd.requiredSkills.length > 0 && (
            <div className="space-y-1">
              <p className="text-[10px] font-medium uppercase tracking-wider text-muted-foreground">
                Requirements identified
              </p>
              <div className="flex flex-wrap gap-1">
                {jd.requiredSkills.slice(0, 10).map((skill) => (
                  <Badge key={skill} variant="secondary" className="px-1.5 py-0 text-[10px]">
                    {skill}
                  </Badge>
                ))}
              </div>
            </div>
          )}
          {jd.responsibilities.length > 0 && (
            <div className="space-y-1">
              <p className="text-[10px] font-medium uppercase tracking-wider text-muted-foreground">
                Key responsibilities
              </p>
              <ul className="list-disc space-y-0.5 pl-4 text-muted-foreground">
                {jd.responsibilities.slice(0, 3).map((item, idx) => (
                  <li key={`${idx}_${item.slice(0, 12)}`}>{item}</li>
                ))}
              </ul>
            </div>
          )}
        </div>
      );
    }

    case "candidate_evidence": {
      const ev = execution.candidateEvidence;
      if (!ev) return null;
      return (
        <div className="space-y-2 text-[11px] text-foreground/90">
          <div className="flex flex-wrap gap-2 text-muted-foreground">
            <span>{ev.skills.length} skills</span>
            <span>·</span>
            <span>{ev.projects.length} projects</span>
            <span>·</span>
            <span>{ev.experiences.length} experience roles</span>
          </div>
          {ev.experiences.length > 0 && (
            <div className="space-y-1">
              {ev.experiences.slice(0, 2).map((exp) => (
                <div key={exp.id} className="rounded bg-muted/60 px-2 py-1 text-foreground">
                  <span className="font-medium">{exp.role}</span> ·{" "}
                  <span className="text-muted-foreground">{exp.company}</span>
                </div>
              ))}
            </div>
          )}
          {ev.quantifiedAchievements.length > 0 && (
            <ul className="list-disc space-y-0.5 pl-4 text-muted-foreground">
              {ev.quantifiedAchievements.slice(0, 2).map((ach, idx) => (
                <li key={`${idx}_${ach.slice(0, 12)}`}>{ach}</li>
              ))}
            </ul>
          )}
        </div>
      );
    }

    case "skill_gap_analysis": {
      const gap = execution.skillGap;
      if (!gap) return null;
      return (
        <div className="space-y-2 text-[11px]">
          <p className="text-muted-foreground">{gap.readinessSummary}</p>
          {gap.strongMatches.length > 0 && (
            <div className="space-y-1">
              <p className="text-[10px] font-medium uppercase tracking-wider text-emerald-600 dark:text-emerald-400">
                Skills matched ({gap.strongMatches.length})
              </p>
              <div className="flex flex-wrap gap-1">
                {gap.strongMatches.slice(0, 8).map((m) => (
                  <Badge
                    key={m.skill}
                    variant="success"
                    className="px-1.5 py-0 text-[10px]"
                    title={m.evidence}
                  >
                    {m.skill}
                  </Badge>
                ))}
              </div>
            </div>
          )}
          {gap.partialMatches.length > 0 && (
            <div className="space-y-1">
              <p className="text-[10px] font-medium uppercase tracking-wider text-amber-600 dark:text-amber-400">
                Partial evidence ({gap.partialMatches.length})
              </p>
              <div className="flex flex-wrap gap-1">
                {gap.partialMatches.map((m) => (
                  <Badge key={m.skill} variant="warning" className="px-1.5 py-0 text-[10px]">
                    {m.skill}
                  </Badge>
                ))}
              </div>
            </div>
          )}
          {gap.missingRequirements.length > 0 && (
            <div className="space-y-1">
              <p className="text-[10px] font-medium uppercase tracking-wider text-muted-foreground">
                Missing skill evidence ({gap.missingRequirements.length})
              </p>
              <div className="flex flex-wrap gap-1">
                {gap.missingRequirements.slice(0, 6).map((m) => (
                  <Badge key={m.requirement} variant="outline" className="px-1.5 py-0 text-[10px]">
                    {m.requirement}
                  </Badge>
                ))}
              </div>
            </div>
          )}
        </div>
      );
    }

    case "project_selection": {
      const projects = execution.projectSelection;
      if (projects.length === 0) return null;
      return (
        <div className="space-y-1.5 text-[11px]">
          {projects.map((proj) => (
            <div
              key={proj.projectId}
              className="rounded border border-border/70 bg-muted/40 px-2.5 py-1.5 space-y-0.5"
            >
              <div className="flex items-center justify-between gap-2">
                <span className="font-medium text-foreground">{proj.title}</span>
                {proj.liveUrl && (
                  <a
                    href={proj.liveUrl}
                    target="_blank"
                    rel="noopener noreferrer"
                    className="inline-flex items-center gap-0.5 text-[10px] text-primary hover:underline"
                  >
                    Live <ExternalLink className="h-2.5 w-2.5" />
                  </a>
                )}
              </div>
              <p className="text-muted-foreground">{proj.reason}</p>
            </div>
          ))}
        </div>
      );
    }

    case "email_generation": {
      const draft = execution.emailDraft;
      if (!draft) return null;
      return (
        <div className="space-y-1.5 text-[11px] text-muted-foreground">
          <p>
            Prepared using{" "}
            <span className="font-medium text-foreground">
              {draft.provider === "qwen"
                ? "Qwen3-14B"
                : draft.provider === "gemini"
                  ? "Gemini fallback"
                  : "Grounded template"}
            </span>
            .
          </p>
          {draft.keyPointsUsed.length > 0 && (
            <div className="flex flex-wrap gap-1">
              {draft.keyPointsUsed.map((pt) => (
                <Badge key={pt} variant="secondary" className="px-1.5 py-0 text-[10px]">
                  {pt}
                </Badge>
              ))}
            </div>
          )}
        </div>
      );
    }

    case "referral_discovery": {
      const contacts = execution.referrals;
      if (contacts.length === 0) {
        return (
          <p className="text-[11px] text-muted-foreground">
            No matching referral contacts found in saved contacts for {execution.company}.
          </p>
        );
      }
      return (
        <div className="space-y-1 text-[11px]">
          <p className="text-muted-foreground">
            Found {contacts.length} matching contact{contacts.length === 1 ? "" : "s"} for{" "}
            {execution.company}:
          </p>
          <ul className="space-y-1">
            {contacts.slice(0, 4).map((c) => (
              <li
                key={c.id}
                className="flex items-center justify-between gap-2 rounded bg-muted/50 px-2 py-1 text-foreground"
              >
                <span className="truncate">
                  {c.name}
                  {c.designation ? ` · ${c.designation}` : ""}
                </span>
                <Badge variant="outline" className="shrink-0 px-1 py-0 text-[9px]">
                  {c.matchPriority === "exact_company" ? "Exact" : "Match"}
                </Badge>
              </li>
            ))}
          </ul>
        </div>
      );
    }

    case "follow_up_planning": {
      const plan = execution.followUpPlan;
      if (!plan) return null;
      return (
        <div className="space-y-1.5 text-[11px]">
          <div className="flex items-center justify-between gap-2">
            <span className="font-medium text-foreground">
              {plan.recommendedDateLabel} (+{plan.recommendedDaysAfter} days)
            </span>
            <Button
              type="button"
              variant="ghost"
              size="sm"
              className="h-6 px-2 text-[10px]"
              onClick={() =>
                void copy(plan.message, "tree-followup", "Follow-up message copied")
              }
            >
              {copiedKey === "tree-followup" ? (
                <>
                  <Check className="h-3 w-3 text-emerald-500" />
                  Copied
                </>
              ) : (
                <>
                  <Copy className="h-3 w-3" />
                  Copy follow-up
                </>
              )}
            </Button>
          </div>
          <p className="text-muted-foreground">{plan.triggerCondition}</p>
        </div>
      );
    }

    case "final_review":
    case "human_approval": {
      const review = execution.finalReview;
      if (!review) return null;
      return (
        <div className="space-y-1 text-[11px] text-muted-foreground">
          <p>
            Status:{" "}
            <span className="font-medium capitalize text-foreground">
              {review.approvalStatus.replace(/_/g, " ")}
            </span>
          </p>
          {review.factualityWarnings.length > 0 && (
            <ul className="list-disc pl-4 text-amber-600 dark:text-amber-300">
              {review.factualityWarnings.slice(0, 2).map((w) => (
                <li key={w}>{w}</li>
              ))}
            </ul>
          )}
        </div>
      );
    }

    default:
      return null;
  }
}
