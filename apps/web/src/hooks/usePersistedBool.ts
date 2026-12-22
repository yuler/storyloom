import { useCallback, useState } from "react";

/** Boolean state mirrored to localStorage ("1" / "0"). */
export function usePersistedBool(
  key: string,
  initial: boolean
): [boolean, (next: boolean | ((prev: boolean) => boolean)) => void] {
  const [value, setValue] = useState(() => {
    try {
      const raw = localStorage.getItem(key);
      return raw === null ? initial : raw === "1";
    } catch {
      return initial;
    }
  });

  const set = useCallback(
    (next: boolean | ((prev: boolean) => boolean)) => {
      setValue((prev) => {
        const resolved = typeof next === "function" ? next(prev) : next;
        try {
          localStorage.setItem(key, resolved ? "1" : "0");
        } catch {
          /* ignore quota / private mode */
        }
        return resolved;
      });
    },
    [key]
  );

  return [value, set];
}
