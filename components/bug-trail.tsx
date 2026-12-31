"use client";

import { usePathname } from "next/navigation";
import { useEffect } from "react";
import { noteError, notePage } from "@/lib/bug-report";

/** Remembers the last few page names and error messages of this tab, so a bug report can include them. */
export function BugTrail() {
  const pathname = usePathname();
  useEffect(() => {
    if (pathname !== "/report") notePage(pathname);
  }, [pathname]);
  useEffect(() => {
    const onError = (e: ErrorEvent) => noteError(e.error ?? e.message);
    const onRejection = (e: PromiseRejectionEvent) => noteError(e.reason);
    window.addEventListener("error", onError);
    window.addEventListener("unhandledrejection", onRejection);
    return () => {
      window.removeEventListener("error", onError);
      window.removeEventListener("unhandledrejection", onRejection);
    };
  }, []);
  return null;
}
