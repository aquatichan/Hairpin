import Link from "next/link";
import { REPORT_LABEL } from "@/lib/bug-report";
import { BugIcon } from "./ui/icons";

/** Opens the bug report page. The touch target is 44px around a smaller circle; `bar` is the size for top bars. */
export function BugButton({ bar = false, className = "" }: { bar?: boolean; className?: string }) {
  return (
    <Link href="/report" aria-label={REPORT_LABEL} title={REPORT_LABEL} className={`group grid size-11 shrink-0 place-items-center rounded-full focus-visible:outline-2 focus-visible:outline-champagne-light ${className}`}>
      <span
        className={`grid place-items-center rounded-full border border-hairline bg-onyx/60 text-stone backdrop-blur-sm transition-colors group-hover:border-champagne/40 group-hover:text-ivory ${bar ? "size-8" : "size-9"}`}
      >
        <BugIcon />
      </span>
    </Link>
  );
}
