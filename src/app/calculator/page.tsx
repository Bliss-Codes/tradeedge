import { redirect } from "next/navigation";

/** Position sizing now lives inside the trade form (set entry, stop and risk). */
export default function CalculatorRedirect() {
  redirect("/journal");
}
