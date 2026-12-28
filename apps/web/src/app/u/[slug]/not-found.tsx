import { ArrowLeft, Globe2 } from "lucide-react";
import Link from "next/link";
import { Button } from "@/components/ui/button";

export default function PublicPortfolioNotFound() {
  return (
    <div className="min-h-screen bg-[#0a0a0c] text-zinc-100 flex flex-col items-center justify-center px-6 py-24 text-center">
      <div className="mb-5 flex h-12 w-12 items-center justify-center rounded-2xl border border-white/10 bg-white/[0.03] text-zinc-400">
        <Globe2 className="h-5 w-5" />
      </div>
      <h1 className="text-2xl font-semibold tracking-tight text-white">Portfolio unavailable</h1>
      <p className="mt-2 max-w-md text-sm leading-relaxed text-zinc-400">
        This public portfolio doesn&apos;t exist or hasn&apos;t been published yet.
      </p>
      <div className="mt-8">
        <Button asChild variant="outline" className="border-white/15 bg-white/[0.03] text-zinc-100 hover:bg-white/[0.08]">
          <Link href="/">
            <ArrowLeft className="h-4 w-4" />
            Go to Mitraa
          </Link>
        </Button>
      </div>
    </div>
  );
}
