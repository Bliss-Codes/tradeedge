import { redirect } from "next/navigation";

/** Missed trades now live as a tab inside the Journal. */
export default function MissedRedirect() {
  redirect("/journal?tab=Missed");
}
