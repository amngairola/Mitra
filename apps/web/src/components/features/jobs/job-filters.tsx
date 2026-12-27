"use client";

import { JOB_STATUS_VALUES, type JobStatus } from "@applyflow/shared";
import { LayoutGrid, List, Loader2, Search, X } from "lucide-react";
import { JOB_STATUS_LABELS } from "@/components/shared/status-badge";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from "@/components/ui/select";

export interface JobsFilterState {
  search: string;
  status: JobStatus | "ALL";
  sort: "newest" | "oldest";
}

interface JobFiltersBarProps {
  filters: JobsFilterState;
  onChange: (next: JobsFilterState) => void;
  viewMode: "cards" | "table";
  onViewModeChange: (mode: "cards" | "table") => void;
  totalMatching: number;
  isSearching?: boolean;
}

export function JobFiltersBar({
  filters,
  onChange,
  viewMode,
  onViewModeChange,
  totalMatching,
  isSearching = false,
}: JobFiltersBarProps) {
  const hasActiveFilters = Boolean(filters.search.trim()) || filters.status !== "ALL";

  return (
    <div className="flex flex-col gap-3 rounded-xl border border-border bg-card p-4 lg:flex-row lg:items-center lg:justify-between">
      <div className="flex flex-1 flex-col gap-3 sm:flex-row sm:items-center">
        <div className="relative flex-1 min-w-[200px]">
          {isSearching ? (
            <Loader2 className="pointer-events-none absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 animate-spin text-primary" />
          ) : (
            <Search className="pointer-events-none absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-zinc-500" />
          )}
          <Input
            value={filters.search}
            onChange={(event) => onChange({ ...filters, search: event.target.value })}
            placeholder="Search by company or role..."
            className="pl-9"
            aria-label="Search jobs"
          />
        </div>

        <Select
          value={filters.status}
          onValueChange={(value) => onChange({ ...filters, status: value as JobStatus | "ALL" })}
        >
          <SelectTrigger className="w-full sm:w-[175px]" aria-label="Filter by status">
            <SelectValue placeholder="All statuses" />
          </SelectTrigger>
          <SelectContent>
            <SelectItem value="ALL">All Statuses</SelectItem>
            {JOB_STATUS_VALUES.map((status) => (
              <SelectItem key={status} value={status}>
                {JOB_STATUS_LABELS[status]}
              </SelectItem>
            ))}
          </SelectContent>
        </Select>

        <Select
          value={filters.sort}
          onValueChange={(value) => onChange({ ...filters, sort: value as "newest" | "oldest" })}
        >
          <SelectTrigger className="w-full sm:w-[150px]" aria-label="Sort jobs">
            <SelectValue />
          </SelectTrigger>
          <SelectContent>
            <SelectItem value="newest">Newest first</SelectItem>
            <SelectItem value="oldest">Oldest first</SelectItem>
          </SelectContent>
        </Select>

        {hasActiveFilters && (
          <Button
            variant="ghost"
            size="sm"
            onClick={() => onChange({ ...filters, search: "", status: "ALL" })}
          >
            <X className="h-3.5 w-3.5" />
            Clear
          </Button>
        )}
      </div>

      <div className="flex items-center justify-between gap-3 lg:justify-end">
        <span className="text-xs text-muted-foreground tabular-nums">
          {totalMatching} {totalMatching === 1 ? "job" : "jobs"}
        </span>
        <div className="inline-flex rounded-lg border border-border bg-[#101013] p-0.5">
          <Button
            type="button"
            variant={viewMode === "cards" ? "secondary" : "ghost"}
            size="icon"
            className="h-7 w-7 border-0"
            onClick={() => onViewModeChange("cards")}
            aria-label="Card view"
          >
            <LayoutGrid className="h-3.5 w-3.5" />
          </Button>
          <Button
            type="button"
            variant={viewMode === "table" ? "secondary" : "ghost"}
            size="icon"
            className="h-7 w-7 border-0"
            onClick={() => onViewModeChange("table")}
            aria-label="Table view"
          >
            <List className="h-3.5 w-3.5" />
          </Button>
        </div>
      </div>
    </div>
  );
}
