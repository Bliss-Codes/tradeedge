"use client";

import { useEffect } from "react";
import { useRouter } from "next/navigation";
import { Skeleton } from "@/components/ui/primitives";

/**
 * Page body for /login, /signup and /forgot-password. Signed-out visitors never
 * see it (AppShell draws the sign-in screen instead); anyone signed in moves on.
 */
export function GoHome() {
  const router = useRouter();
  useEffect(() => router.replace("/"), [router]);
  return <Skeleton className="h-[320px] rounded-[20px]" />;
}
