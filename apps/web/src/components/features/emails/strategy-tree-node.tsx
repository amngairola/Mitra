"use client";

import type { StrategyExecutionSnapshot } from "@applyflow/shared";
import {
  AlertCircle,
  CheckCircle2,
  ChevronDown,
  ChevronRight,
  Circle,
  GitBranch,
  Loader2,
  PauseCircle,
  RefreshCw,
} from "lucide-react";
import { StrategyNodeDetails } from "@/components/features/emails/strategy-node-details";
import { Badge } from "@/components/ui/badge";
import type { StrategyTreeNodeModel } from "@/lib/strategy-tree";
import { cn } from "@/lib/utils";

interface StrategyTreeNodeProps {
  node: StrategyTreeNodeModel;
  execution: StrategyExecutionSnapshot | null;
  isExpanded: boolean;
  onToggleExpand: (nodeId: string) => void;
  isLast: boolean;
  nested?: boolean;
}

function formatDuration(ms: number | null): string | null {
  if (ms === null) return null;
  if (ms < 1000) return `${ms}ms`;
  return `${(ms / 1000).toFixed(1)}s`;
}

function NodeStatusIcon({ node }: { node: StrategyTreeNodeModel }) {
  const titleText = `${node.statusLabel} — ${node.statusDescription}`;

  if (node.kind === "parallel_group") {
    return (
      <span title={titleText} aria-label={node.statusLabel} className="inline-flex items-center">
        <GitBranch
          className={cn(
            "h-3.5 w-3.5",
            node.status === "running"
              ? "text-primary"
              : node.status === "completed"
                ? "text-emerald-500"
                : node.status === "failed"
                  ? "text-destructive"
                  : "text-muted-foreground",
          )}
        />
      </span>
    );
  }

  switch (node.status) {
    case "completed":
      return (
        <span title={titleText} aria-label={node.statusLabel} className="inline-flex items-center">
          <CheckCircle2 className="h-3.5 w-3.5 text-emerald-500" />
        </span>
      );
    case "running":
      return (
        <span title={titleText} aria-label={node.statusLabel} className="inline-flex items-center">
          <Loader2 className="h-3.5 w-3.5 text-primary motion-safe:animate-spin" />
        </span>
      );
    case "waiting_approval":
      return (
        <span title={titleText} aria-label={node.statusLabel} className="inline-flex items-center">
          <PauseCircle className="h-3.5 w-3.5 text-amber-500" />
        </span>
      );
    case "failed":
      return (
        <span title={titleText} aria-label={node.statusLabel} className="inline-flex items-center">
          <AlertCircle className="h-3.5 w-3.5 text-destructive" />
        </span>
      );
    case "pending":
    default:
      return (
        <span title={titleText} aria-label={node.statusLabel} className="inline-flex items-center">
          <Circle className="h-3.5 w-3.5 text-muted-foreground/50" />
        </span>
      );
  }
}

export function StrategyTreeNode({
  node,
  execution,
  isExpanded,
  onToggleExpand,
  isLast,
  nested = false,
}: StrategyTreeNodeProps) {
  const isActive = node.status === "running" || node.status === "waiting_approval";
  const durationLabel = formatDuration(node.durationMs);
  const canExpand = node.expandable && Boolean(node.step) && Boolean(execution);
  const detailId = `strategy-node-detail-${node.id}`;

  return (
    <div className={cn("relative pl-5", nested && "pl-4")}>
      {!isLast && (
        <span
          aria-hidden="true"
          className="absolute left-[7px] top-4 bottom-0 w-px bg-border"
        />
      )}
      <span
        aria-hidden="true"
        className={cn(
          "absolute left-[7px] top-[15px] h-px w-3 bg-border",
          isActive && "bg-primary/60",
        )}
      />
      <span
        aria-hidden="true"
        className="absolute left-[7px] top-0 h-[15px] w-px bg-border"
      />

      <div
        className={cn(
          "mb-1.5 rounded-lg border transition-colors",
          isActive
            ? "border-primary/40 bg-primary/[0.06]"
            : node.status === "failed"
              ? "border-destructive/40 bg-destructive/[0.06]"
              : node.status === "completed"
                ? "border-border/80 bg-muted/30"
                : "border-border/50 bg-transparent opacity-75",
        )}
      >
        <div className="flex items-start justify-between gap-2 px-2.5 py-2">
          <button
            type="button"
            disabled={!canExpand}
            aria-expanded={canExpand ? isExpanded : undefined}
            aria-controls={canExpand ? detailId : undefined}
            onClick={() => canExpand && onToggleExpand(node.id)}
            className={cn(
              "flex min-w-0 flex-1 items-start gap-2 text-left rounded-sm focus-visible:outline-none focus-visible:ring-1 focus-visible:ring-ring",
              canExpand ? "cursor-pointer" : "cursor-default",
            )}
          >
            <div className="mt-0.5 shrink-0">
              <NodeStatusIcon node={node} />
            </div>
            <div className="min-w-0 flex-1 space-y-0.5">
              <div className="flex flex-wrap items-center gap-1.5">
                <span
                  className={cn(
                    "truncate text-xs font-medium",
                    isActive
                      ? "text-foreground"
                      : node.status === "completed"
                        ? "text-foreground/90"
                        : "text-muted-foreground",
                  )}
                >
                  {node.shortLabel}
                </span>
                {node.retryCount > 0 && (
                  <Badge variant="warning" className="gap-0.5 px-1 py-0 text-[9px]">
                    <RefreshCw className="h-2.5 w-2.5" />
                    {node.retryCount}
                  </Badge>
                )}
              </div>

              {node.summary && (
                <p className="text-[11px] text-muted-foreground leading-snug truncate">
                  {node.summary}
                </p>
              )}

              {node.status === "running" && node.message && (
                <p className="text-[11px] text-primary/90 leading-snug truncate">
                  {node.message}
                </p>
              )}
            </div>
          </button>

          <div className="flex shrink-0 items-center gap-1.5 pt-0.5">
            {durationLabel && (
              <span className="font-mono text-[10px] text-muted-foreground tabular-nums">
                {durationLabel}
              </span>
            )}
            <Badge
              variant={
                node.status === "completed"
                  ? "success"
                  : node.status === "running"
                    ? "default"
                    : node.status === "waiting_approval"
                      ? "warning"
                      : node.status === "failed"
                        ? "destructive"
                        : "outline"
              }
              className="px-1.5 py-0 text-[10px]"
              title={node.statusDescription}
            >
              {node.statusLabel}
            </Badge>
            {canExpand && (
              <button
                type="button"
                aria-label={isExpanded ? `Collapse ${node.shortLabel}` : `Expand ${node.shortLabel}`}
                title={isExpanded ? "Hide details" : "Inspect details"}
                onClick={() => onToggleExpand(node.id)}
                className="inline-flex h-5 w-5 items-center justify-center rounded text-muted-foreground hover:bg-accent hover:text-foreground cursor-pointer focus-visible:outline-none focus-visible:ring-1 focus-visible:ring-ring"
              >
                {isExpanded ? (
                  <ChevronDown className="h-3.5 w-3.5" />
                ) : (
                  <ChevronRight className="h-3.5 w-3.5" />
                )}
              </button>
            )}
          </div>
        </div>

        {canExpand && isExpanded && node.step && execution && (
          <div
            id={detailId}
            className="border-t border-border/60 bg-background/50 px-3 py-2.5 rounded-b-lg"
          >
            <StrategyNodeDetails
              step={node.step}
              execution={execution}
              error={node.error}
            />
          </div>
        )}
      </div>
    </div>
  );
}
