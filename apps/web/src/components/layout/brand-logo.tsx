import Link from "next/link";
import { cn } from "@/lib/utils";

interface BrandLogoProps {
  href?: string;
  className?: string;
}

export function BrandLogo({ href = "/dashboard", className }: BrandLogoProps) {
  return (
    <Link href={href} className={cn("inline-flex items-center gap-2.5 group", className)}>
      <span className="flex h-8 w-8 items-center justify-center rounded-lg bg-gradient-to-br from-orange-400 to-orange-600 text-sm font-bold text-[#0a0a0b] shadow-sm shadow-orange-500/20">
        A
      </span>
      <span className="flex flex-col leading-none">
        <span className="text-base font-semibold tracking-tight text-foreground group-hover:text-white transition-colors">
          Apply<span className="text-primary">Flow</span>
        </span>
        <span className="text-[10px] font-medium uppercase tracking-[0.14em] text-zinc-500">
          Workspace
        </span>
      </span>
    </Link>
  );
}
