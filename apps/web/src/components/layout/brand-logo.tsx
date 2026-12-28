import Link from "next/link";
import { MitraaIcon } from "@/components/layout/mitraa-icon";
import { cn } from "@/lib/utils";

interface BrandLogoProps {
  href?: string;
  className?: string;
  subtitle?: string;
}

export function BrandLogo({ href = "/dashboard", className, subtitle = "Career OS" }: BrandLogoProps) {
  return (
    <Link href={href} className={cn("inline-flex items-center gap-2.5 group", className)}>
      <span className="flex h-8 w-8 items-center justify-center rounded-lg bg-gradient-to-br from-orange-400 to-orange-600 text-[#0b132b] shadow-sm shadow-orange-500/20 transition-transform group-hover:scale-[1.03]">
        <MitraaIcon className="h-5 w-5" />
      </span>
      <span className="flex flex-col leading-none">
        <span className="text-base font-semibold tracking-tight text-foreground group-hover:text-white transition-colors">
          Mit<span className="text-primary">raa</span>
        </span>
        <span className="text-[10px] font-medium uppercase tracking-[0.14em] text-zinc-500">
          {subtitle}
        </span>
      </span>
    </Link>
  );
}
