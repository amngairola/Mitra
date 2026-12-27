"use client";

import { useCallback, useState } from "react";
import { toast } from "sonner";

export function useCopyToClipboard(resetDelayMs = 2000) {
  const [copiedKey, setCopiedKey] = useState<string | null>(null);

  const copy = useCallback(
    async (text: string, key = "default", successLabel = "Copied to clipboard") => {
      if (!text.trim()) {
        toast.error("Nothing to copy yet.");
        return false;
      }

      try {
        if (navigator.clipboard && window.isSecureContext) {
          await navigator.clipboard.writeText(text);
        } else {
          const textarea = document.createElement("textarea");
          textarea.value = text;
          textarea.style.position = "fixed";
          textarea.style.opacity = "0";
          document.body.appendChild(textarea);
          textarea.focus();
          textarea.select();
          const ok = document.execCommand("copy");
          document.body.removeChild(textarea);
          if (!ok) throw new Error("Copy command failed");
        }

        setCopiedKey(key);
        toast.success(successLabel);
        window.setTimeout(() => {
          setCopiedKey((current) => (current === key ? null : current));
        }, resetDelayMs);
        return true;
      } catch {
        toast.error("Could not access clipboard. Please copy the text manually.");
        return false;
      }
    },
    [resetDelayMs],
  );

  return { copiedKey, copy };
}
