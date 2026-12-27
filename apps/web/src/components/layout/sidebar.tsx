"use client";

import {
  Activity,
  Briefcase,
  LayoutDashboard,
  LogOut,
  Mail,
  MessageSquareQuote,
  Settings,
  UserRound,
  Users,
  X,
} from "lucide-react";
import Link from "next/link";
import { usePathname, useRouter } from "next/navigation";
import { BrandLogo } from "@/components/layout/brand-logo";
import { Avatar, AvatarFallback, AvatarImage } from "@/components/ui/avatar";
import { Button } from "@/components/ui/button";
import { Separator } from "@/components/ui/separator";
import { getInitials } from "@/lib/format";
import { cn } from "@/lib/utils";
import { useAuth } from "@/providers/auth-provider";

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
  const { user, logout } = useAuth();

  const isActive = (href: string) => pathname === href || pathname.startsWith(`${href}/`);
  const displayName = user?.name ?? "Account";
  const displayEmail = user?.email ?? "";
  const initials = getInitials(displayName) || "AF";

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
