import { cn } from "@/lib/utils";

/**
 * Original minimal handshake-inspired emblem representing connection,
 * collaboration, and professional trust. Designed to stay crisp from 16px to 64px.
 */
export function MitraaIcon({ className }: { className?: string }) {
  return (
    <svg
      viewBox="0 0 32 32"
      fill="none"
      xmlns="http://www.w3.org/2000/svg"
      className={cn("h-5 w-5", className)}
      aria-hidden="true"
    >
      <path
        d="M5.5 14.5L11 9.5C12.1 8.5 13.8 8.5 14.9 9.5L18.2 12.6C19 13.3 19 14.6 18.2 15.4L16.3 17.2"
        stroke="currentColor"
        strokeWidth="2.4"
        strokeLinecap="round"
        strokeLinejoin="round"
      />
      <path
        d="M26.5 14.5L21 9.5C19.9 8.5 18.2 8.5 17.1 9.5L12.6 13.8C11.8 14.6 11.8 15.9 12.6 16.7L17.4 21.1C18.5 22.1 20.2 22.1 21.2 21L26.5 14.5Z"
        stroke="currentColor"
        strokeWidth="2.4"
        strokeLinecap="round"
        strokeLinejoin="round"
      />
      <path
        d="M5.5 14.5L10.8 20.8C11.8 22 13.6 22.1 14.7 21L16.3 19.5"
        stroke="currentColor"
        strokeWidth="2.4"
        strokeLinecap="round"
        strokeLinejoin="round"
      />
      <circle cx="16" cy="24.2" r="1.4" fill="currentColor" />
    </svg>
  );
}
