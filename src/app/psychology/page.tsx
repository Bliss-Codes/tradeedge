import { redirect } from "next/navigation";

/** Psychology now lives under Analytics → Behavior. */
export default function PsychologyRedirect() {
  redirect("/analytics?tab=Psychology");
}
