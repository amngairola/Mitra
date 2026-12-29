"use client";

import { GUEST_UPGRADE_PROMPT_MESSAGE } from "@applyflow/shared";
import { Sparkles } from "lucide-react";
import { signIn } from "next-auth/react";
import {
  createContext,
  useCallback,
  useContext,
  useMemo,
  useState,
  type ReactNode,
} from "react";
import { GoogleAuthButton } from "@/components/features/auth/google-auth-button";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from "@/components/ui/dialog";
import { useAuth } from "@/providers/auth-provider";

interface GuestUpgradeContextValue {
  isGuest: boolean;
  promptGuestUpgrade: (featureLabel?: string) => void;
  guardGuestAction: (featureLabel?: string) => boolean;
}

const GuestUpgradeContext = createContext<GuestUpgradeContextValue | null>(null);

export function GuestUpgradeProvider({ children }: { children: ReactNode }) {
  const { user } = useAuth();
  const isGuest = Boolean(user?.isGuest || user?.isDemo);
  const [open, setOpen] = useState(false);
  const [featureLabel, setFeatureLabel] = useState<string | undefined>(undefined);
  const [isConnecting, setIsConnecting] = useState(false);

  const promptGuestUpgrade = useCallback((label?: string) => {
    setFeatureLabel(label);
    setOpen(true);
  }, []);

  const guardGuestAction = useCallback(
    (label?: string) => {
      if (!isGuest) return false;
      setFeatureLabel(label);
      setOpen(true);
      return true;
    },
    [isGuest],
  );

  const handleContinueWithGoogle = async () => {
    setIsConnecting(true);
    try {
      await signIn("google", { callbackUrl: "/auth/google/complete" });
    } catch {
      setIsConnecting(false);
    }
  };

  const value = useMemo<GuestUpgradeContextValue>(
    () => ({
      isGuest,
      promptGuestUpgrade,
      guardGuestAction,
    }),
    [isGuest, promptGuestUpgrade, guardGuestAction],
  );

  return (
    <GuestUpgradeContext.Provider value={value}>
      {children}
      <Dialog
        open={open}
        onOpenChange={(next) => {
          if (!isConnecting) setOpen(next);
        }}
      >
        <DialogContent className="sm:max-w-md">
          <DialogHeader className="space-y-2">
            <div className="flex items-center gap-2">
              <Badge variant="warning" className="gap-1">
                <Sparkles className="h-3 w-3" />
                Guest Demo Mode
              </Badge>
              {featureLabel && (
                <span className="text-[11px] text-zinc-400 truncate">{featureLabel}</span>
              )}
            </div>
            <DialogTitle>Save your progress with Google</DialogTitle>
            <DialogDescription className="leading-relaxed">
              {GUEST_UPGRADE_PROMPT_MESSAGE}
            </DialogDescription>
          </DialogHeader>

          <div className="rounded-lg border border-border bg-[#111114] p-3.5 text-xs text-muted-foreground space-y-1">
            <p className="font-medium text-zinc-200">With a free Google account you can:</p>
            <ul className="list-disc pl-4 space-y-0.5">
              <li>Save and organize your own job applications and referral contacts</li>
              <li>Upload your resume and generate personalized AI outreach</li>
              <li>Publish your personal portfolio and connect workspace integrations</li>
            </ul>
          </div>

          <DialogFooter className="flex-col gap-2 sm:flex-col">
            <GoogleAuthButton
              label={isConnecting ? "Connecting to Google…" : "Continue with Google"}
              isLoading={isConnecting}
              onClick={() => void handleContinueWithGoogle()}
            />
            <Button
              type="button"
              variant="ghost"
              size="sm"
              className="w-full"
              disabled={isConnecting}
              onClick={() => setOpen(false)}
            >
              Keep exploring demo
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>
    </GuestUpgradeContext.Provider>
  );
}

export function useGuestGuard(): GuestUpgradeContextValue {
  const ctx = useContext(GuestUpgradeContext);
  if (!ctx) {
    return {
      isGuest: false,
      promptGuestUpgrade: () => {},
      guardGuestAction: () => false,
    };
  }
  return ctx;
}
