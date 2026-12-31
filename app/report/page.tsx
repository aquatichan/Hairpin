import type { Metadata } from "next";
import { ReportForm } from "@/components/report-form";

export const metadata: Metadata = {
  title: "Report a Bug | Hairpin",
  description: "Tell the people who build Hairpin what went wrong.",
};

/** Outside app/(app) on purpose: people who can't sign in need it too. */
export default function ReportPage() {
  return <ReportForm />;
}
