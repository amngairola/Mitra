"use client";

import { useEffect, useState } from "react";

export const DEFAULT_SEARCH_DEBOUNCE_MS = 350;

/**
 * Reusable debounce hook for search and filter inputs.
 * Avoids firing API requests on every keystroke while keeping controlled input state immediate.
 */
export function useDebouncedValue<T>(value: T, delayMs: number = DEFAULT_SEARCH_DEBOUNCE_MS): T {
  const [debouncedValue, setDebouncedValue] = useState<T>(value);

  useEffect(() => {
    const timer = setTimeout(() => {
      setDebouncedValue(value);
    }, delayMs);

    return () => {
      clearTimeout(timer);
    };
  }, [value, delayMs]);

  return debouncedValue;
}
