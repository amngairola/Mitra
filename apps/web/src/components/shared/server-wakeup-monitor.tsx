"use client";

import { useEffect, useRef } from "react";
import { toast } from "sonner";
import {
  ensureBackendReady,
  retryBackendWakeup,
  subscribeServerStatus,
} from "@/lib/server-status";
import { useAuth } from "@/providers/auth-provider";

const SERVER_TOAST_ID = "mitraa-server-status";

/**
 * Automatically checks backend availability on app load so Render Free cold starts
 * show a single non-intrusive status toast without blocking static/public pages.
 * Never retries non-idempotent actions (e.g. email sending).
 */
export function ServerWakeupMonitor() {
  const { status: authStatus, retrySessionRestore } = useAuth();
  const authStatusRef = useRef(authStatus);
  const lastShownStateRef = useRef<string | null>(null);
  const wakingToastShownRef = useRef(false);

  useEffect(() => {
    authStatusRef.current = authStatus;
  }, [authStatus]);

  useEffect(() => {
    const unsubscribe = subscribeServerStatus((snapshot) => {
      if (snapshot.state === lastShownStateRef.current) return;
      lastShownStateRef.current = snapshot.state;

      if (snapshot.state === "connecting") {
        // Delay slightly so warm instant responses never flash a noisy toast.
        return;
      }

      if (snapshot.state === "waking") {
        wakingToastShownRef.current = true;
        toast.loading("Our server is waking up. This may take a few seconds...", {
          id: SERVER_TOAST_ID,
          description: "Connecting to Mitraa...",
        });
        return;
      }

      if (snapshot.state === "ready") {
        if (wakingToastShownRef.current) {
          toast.success("You're all set! Mitraa is ready.", {
            id: SERVER_TOAST_ID,
            duration: 3000,
          });
          wakingToastShownRef.current = false;
        }
        // Safely retry read-only session restore if it failed while backend was sleeping.
        if (authStatusRef.current === "error") {
          void retrySessionRestore();
        }
        return;
      }

      if (snapshot.state === "error") {
        wakingToastShownRef.current = true;
        toast.error("Unable to connect. Please try again.", {
          id: SERVER_TOAST_ID,
          duration: 15_000,
          action: {
            label: "Retry",
            onClick: () => {
              void retryBackendWakeup();
            },
          },
        });
      }
    });

    void ensureBackendReady();

    return () => {
      unsubscribe();
    };
  }, [retrySessionRestore]);

  return null;
}
