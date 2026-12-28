"use client";

import {
  Activity,
  Briefcase,
  LayoutDashboard,
  LogOut,
  Mail,
  MessageSquareQuote,
  RotateCcw,
  Settings,
  UserRound,
  Users,
  X,
} from "lucide-react";
import Link from "next/link";
import { usePathname, useRouter } from "next/navigation";
import { useState } from "react";
import { toast } from "sonner";
import { BrandLogo } from "@/components/layout/brand-logo";
import { Avatar, AvatarFallback, AvatarImage } from "@/components/ui/avatar";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Separator } from "@/components/ui/separator";
import { useQueryClient } from "@tanstack/react-query";
import { ApiClientError } from "@/lib/api-client";
import { getInitials } from "@/lib/format";
import { cn } from "@/lib/utils";
import { useAuth } from "@/providers/auth-provider";
import { demoService } from "@/services/demo.service";

const PRIMARY_NAV = [
  { href: "/dashboard", label: "Dashboard", icon: LayoutDashboard },
  { href: "/jobs", label: "Jobs", icon: Briefcase },
  { href: "/referrals", label: "Referrals", icon: Users },
  { href: "/profile", label: "Career Profile", icon: UserRound },
  { href: "/activity", label: "Recent Activity", icon: Activity },
  { href: "/settings", label: "Settings", icon: Settings },
] as const;

const OUTREACH_NAV = [
  { href: "/emails", label: "Email Composer", icon: Mail },
  { href: "/outreach", label: "Referral Outreach", icon: MessageSquareQuote },
] as const;

interface SidebarProps {
  onNavigate?: () => void;
  showCloseButton?: boolean;
  onClose?: () => void;
}

export function Sidebar({ onNavigate, showCloseButton = false, onClose }: SidebarProps) {
  const pathname = usePathname();
  const router = useRouter();
  const queryClient = useQueryClient();
  const { user, logout } = useAuth();
  const [isResettingDemo, setIsResettingDemo] = useState(false);

  const isActive = (href: string) => pathname === href || pathname.startsWith(`${href}/`);
  const displayName = user?.name ?? "Account";
  const displayEmail = user?.email ?? "";
  const initials = getInitials(displayName) || "MT";

  const handleResetDemo = async () => {
    setIsResettingDemo(true);
    try {
      await demoService.reset();
      await queryClient.invalidateQueries();
      toast.success("Demo workspace reset to sample data.");
    } catch (err) {
      toast.error(err instanceof ApiClientError ? err.message : "Could not reset demo data.");
    } finally {
      setIsResettingDemo(false);
    }
  };

  const handleLogout = async () => {
    onNavigate?.();
    await logout();
    router.replace("/login");
  };

  return (
    <aside className="flex h-full w-64 flex-col border-r border-sidebar-border bg-sidebar">
      <div className="flex h-16 items-center justify-between px-5">
        <BrandLogo />
        {showCloseButton && onClose && (
          <Button variant="ghost" size="icon" onClick={onClose} aria-label="Close navigation menu">
            <X className="h-4 w-4" />
          </Button>
        )}
      </div>

      <nav className="flex-1 overflow-y-auto px-3 py-3 space-y-6" aria-label="Primary navigation">
        <div className="space-y-1">
          <p className="px-3 pb-1 text-[11px] font-medium uppercase tracking-[0.12em] text-zinc-500">
            Workspace
          </p>
          {PRIMARY_NAV.map((item) => {
            const Icon = item.icon;
            const active = isActive(item.href);
            return (
              <Link
                key={item.href}
                href={item.href}
                onClick={onNavigate}
                className={cn(
                  "flex items-center gap-3 rounded-lg px-3 py-2 text-sm font-medium transition-colors",
                  active
                    ? "bg-primary/14 text-orange-300 border border-primary/25"
                    : "text-zinc-400 border border-transparent hover:bg-sidebar-accent hover:text-zinc-100",
                )}
              >
                <Icon className={cn("h-4 w-4 shrink-0", active && "text-primary")} />
                <span>{item.label}</span>
              </Link>
            );
          })}
        </div>

        <div className="space-y-1">
          <p className="px-3 pb-1 text-[11px] font-medium uppercase tracking-[0.12em] text-zinc-500">
            Outreach Tools
          </p>
          {OUTREACH_NAV.map((item) => {
            const Icon = item.icon;
            const active = isActive(item.href);
            return (
              <Link
                key={item.href}
                href={item.href}
                onClick={onNavigate}
                className={cn(
                  "flex items-center gap-3 rounded-lg px-3 py-2 text-sm font-medium transition-colors",
                  active
                    ? "bg-primary/14 text-orange-300 border border-primary/25"
                    : "text-zinc-400 border border-transparent hover:bg-sidebar-accent hover:text-zinc-100",
                )}
              >
                <Icon className={cn("h-4 w-4 shrink-0", active && "text-primary")} />
                <span>{item.label}</span>
              </Link>
            );
          })}
        </div>
      </nav>

      <div className="mt-auto p-3 space-y-3">
        {user?.isDemo && (
          <div className="rounded-lg border border-amber-500/30 bg-amber-500/10 p-2.5 space-y-2">
            <div className="flex items-center justify-between gap-2">
              <Badge variant="warning" className="text-[10px]">
                Demo Mode
              </Badge>
              <span className="text-[10px] text-amber-200/80">Sample data</span>
            </div>
            <Button
              type="button"
              variant="outline"
              size="sm"
              disabled={isResettingDemo}
              onClick={() => void handleResetDemo()}
              className="h-7 w-full text-[11px] border-amber-500/30 text-amber-100 hover:bg-amber-500/20"
            >
              <RotateCcw className={`h-3 w-3 ${isResettingDemo ? "animate-spin" : ""}`} />
              {isResettingDemo ? "Resetting…" : "Reset Demo Data"}
            </Button>
          </div>
        )}
        <Separator className="bg-sidebar-border" />
        <div className="flex items-center gap-3 rounded-lg bg-[#16161a] px-3 py-2.5 border border-border/80">
          <Avatar className="h-8 w-8">
            {user?.avatarUrl && (
              <AvatarImage src={user.avatarUrl} alt={displayName} referrerPolicy="no-referrer" />
            )}
            <AvatarFallback>{initials}</AvatarFallback>
          </Avatar>
          <div className="min-w-0 flex-1">
            <p className="truncate text-xs font-medium text-foreground">{displayName}</p>
            <p className="truncate text-[11px] text-zinc-500">{displayEmail}</p>
          </div>
        </div>
        <Button variant="outline" size="sm" className="w-full text-xs" onClick={handleLogout}>
          <LogOut className="h-3.5 w-3.5" />
          Logout
        </Button>
      </div>
    </aside>
  );
}
