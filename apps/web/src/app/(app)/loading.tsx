import { ListSkeleton } from "@/components/shared/loading-state";

export default function AppRouteLoading() {
  return (
    <div className="space-y-6 py-2">
      <div className="h-8 w-48 animate-pulse rounded-lg bg-secondary/70" />
      <ListSkeleton rows={4} />
    </div>
  );
}
