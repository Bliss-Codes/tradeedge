import { redirect } from "next/navigation";

/** Decisions now lives as a tab inside Reviews. */
export default function DecisionsRedirect() {
  redirect("/reviews?tab=Decisions");
}
