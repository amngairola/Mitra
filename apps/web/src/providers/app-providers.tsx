"use client";

import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { useState, type ReactNode } from "react";
import { Toaster } from "sonner";
import { AuthProvider } from "@/providers/auth-provider";

interface AppProvidersProps {
  children: ReactNode;
}

export function AppProviders({ children }: AppProvidersProps) {
  const [queryClient] = useState(
    () =>
      new QueryClient({
        defaultOptions: {
          queries: {
            staleTime: 60_000,
            refetchOnWindowFocus: false,
            retry: 1,
          },
        },
      }),
  );

  return (
    <QueryClientProvider client={queryClient}>
      <AuthProvider>
        {children}
        <Toaster
          theme="dark"
          position="bottom-right"
          richColors
          toastOptions={{
            classNames: {
              toast: "border shadow-lg",
              success:
                "!bg-emerald-950/95 !border-emerald-500/40 !text-emerald-100 [&_[data-icon]]:!text-emerald-400",
              error:
                "!bg-red-950/95 !border-red-500/40 !text-red-100 [&_[data-icon]]:!text-red-400",
              info: "!bg-zinc-900/95 !border-zinc-700 !text-zinc-100 [&_[data-icon]]:!text-zinc-300",
              warning:
                "!bg-amber-950/95 !border-amber-500/40 !text-amber-100 [&_[data-icon]]:!text-amber-400",
            },
          }}
        />
      </AuthProvider>
    </QueryClientProvider>
  );
}
