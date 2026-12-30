"use client";

import type { StrategyExecutionSnapshot } from "@applyflow/shared";
import {
  ChevronsDownUp,
  ChevronsUpDown,
  GitFork,
  RefreshCw,
} from "lucide-react";
import { useMemo, useState } from "react";
import { StrategyTreeNode } from "@/components/features/emails/strategy-tree-node";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card";
import type { StrategyConnectionState } from "@/hooks/use-strategy";
import { buildStrategyTreeNodes } from "@/lib/strategy-tree";

interface StrategyExecutionTreeProps {
  execution: StrategyExecutionSnapshot | null;
  connectionState: StrategyConnectionState;
  streamError: string | null;
  hasLinkedJob: boolean;
  onReconnect?: () => void;
}

export function StrategyExecutionTree({
  execution,
  connectionState,
  streamError,
  hasLinkedJob,
  onReconnect,
}: StrategyExecutionTreeProps) {
  const [expandedIds, setExpandedIds] = useState<Record<string, boolean>>({});

  const treeNodes = useMemo(() => buildStrategyTreeNodes(execution), [execution]);

  const expandableIds = useMemo(() => {
    const ids: string[] = [];
    for (const node of treeNodes) {
      if (node.expandable) ids.push(node.id);
      for (const child of node.children ?? []) {
        if (child.expandable) ids.push(child.id);
      }
    }
    return ids;
  }, [treeNodes]);

  const allExpanded =
    expandableIds.length > 0 && expandableIds.every((id) => Boolean(expandedIds[id]));

  const handleToggleExpand = (nodeId: string) => {
    setExpandedIds((prev) => ({ ...prev, [nodeId]: !prev[nodeId] }));
  };

  const handleToggleAll = () => {
    if (allExpanded) {
      setExpandedIds({});
      return;
    }
    const next: Record<string, boolean> = {};
    for (const id of expandableIds) next[id] = true;
    setExpandedIds(next);
  };

  const statusBadge = (() => {
    if (connectionState === "connecting" || connectionState === "reconnecting") {
      return { label: "Connecting", variant: "outline" as const };
    }
    if (connectionState === "disconnected" && execution?.status === "running") {
      return { label: "Reconnecting", variant: "warning" as const };
    }
    if (!execution) {
      return {
        label: hasLinkedJob ? "Waiting" : "Job optional",
        variant: "outline" as const,
      };
    }
    switch (execution.status) {
      case "running":
        return { label: "Running", variant: "default" as const };
      case "waiting_approval":
        return { label: "Waiting for approval", variant: "warning" as const };
      case "completed":
        return { label: "Completed", variant: "success" as const };
      case "rejected":
        return { label: "Revision requested", variant: "secondary" as const };
      case "failed":
        return { label: "Failed", variant: "destructive" as const };
      default:
        return { label: execution.status, variant: "outline" as const };
    }
  })();

  return (
    <Card className="flex flex-col">
      <CardHeader className="pb-3 space-y-1.5">
        <div className="flex items-center justify-between gap-2">
          <div className="flex items-center gap-2 min-w-0">
            <GitFork className="h-4 w-4 shrink-0 text-primary" />
            <CardTitle className="text-sm font-semibold truncate">AI Workflow</CardTitle>
          </div>
          <div className="flex items-center gap-1.5 shrink-0">
            {expandableIds.length > 0 && (
              <Button
                type="button"
                variant="ghost"
                size="sm"
                className="h-6 px-1.5 text-xs"
                onClick={handleToggleAll}
                title={allExpanded ? "Collapse all node details" : "Expand all node details"}
                aria-label={allExpanded ? "Collapse all node details" : "Expand all node details"}
              >
                {allExpanded ? (
                  <ChevronsDownUp className="h-3.5 w-3.5" />
                ) : (
                  <ChevronsUpDown className="h-3.5 w-3.5" />
                )}
              </Button>
            )}
            <Badge variant={statusBadge.variant} className="text-[10px]">
              {statusBadge.label}
            </Badge>
          </div>
        </div>

        <CardDescription className="text-xs leading-snug">
          See how your application email is being prepared.
        </CardDescription>
      </CardHeader>

      <CardContent className="pt-0 space-y-2.5">
        {streamError && (
          <div className="flex items-center justify-between gap-2 rounded-md border border-destructive/35 bg-destructive/10 px-2.5 py-2 text-[11px] text-destructive">
            <span className="min-w-0 truncate">{streamError}</span>
            {onReconnect && (
              <Button
                type="button"
                variant="outline"
                size="sm"
                className="h-6 shrink-0 px-2 text-[10px]"
                onClick={onReconnect}
              >
                <RefreshCw className="h-3 w-3" />
                Reconnect
              </Button>
            )}
          </div>
        )}

        <div
          className="lg:max-h-[calc(100vh-13.5rem)] lg:overflow-y-auto pr-1"
          role="tree"
          aria-label="AI Workflow steps"
          aria-live="polite"
        >
          {treeNodes.map((node, index) => {
            const isLast = index === treeNodes.length - 1;
            if (node.kind === "parallel_group" && node.children) {
              return (
                <div key={node.id} className="mb-1">
                  <StrategyTreeNode
                    node={node}
                    execution={execution}
                    isExpanded={false}
                    onToggleExpand={handleToggleExpand}
                    isLast={isLast}
                  />
                  <div className="ml-4 border-l border-dashed border-primary/35 pl-1.5">
                    {node.children.map((child, childIdx) => (
                      <StrategyTreeNode
                        key={child.id}
                        node={child}
                        execution={execution}
                        isExpanded={Boolean(expandedIds[child.id])}
                        onToggleExpand={handleToggleExpand}
                        isLast={childIdx === node.children!.length - 1}
                        nested
                      />
                    ))}
                  </div>
                </div>
              );
            }

            return (
              <StrategyTreeNode
                key={node.id}
                node={node}
                execution={execution}
                isExpanded={Boolean(expandedIds[node.id])}
                onToggleExpand={handleToggleExpand}
                isLast={isLast}
              />
            );
          })}
        </div>
      </CardContent>
    </Card>
  );
}
