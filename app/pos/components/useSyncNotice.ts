import { useEffect, useState } from "react";

/** Only explicit confirmations expire. Warnings remain until the next action. */
export function useSyncNotice() {
  const [notice, setNotice] = useState<{ message: string; temporary: boolean }>();
  useEffect(() => {
    if (!notice?.temporary) return;
    const timer = window.setTimeout(() => setNotice(undefined), 5000);
    return () => window.clearTimeout(timer);
  }, [notice]);
  return [notice?.message, (message?: string, temporary = false) => {
    setNotice(message ? { message, temporary } : undefined);
  }] as const;
}