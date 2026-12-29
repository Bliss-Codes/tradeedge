"use client";

import { createClient, SupabaseClient } from "@supabase/supabase-js";

const url = process.env.NEXT_PUBLIC_SUPABASE_URL;
const anonKey = process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY;

/** True only when both env vars are present, i.e. the app should run on Supabase. */
export const isSupabaseEnabled = Boolean(url && anonKey);

/**
 * What an emailed link brought with it. Read before the client starts, because
 * the client clears the address bar as it signs the person in.
 */
export const authLink = (() => {
  if (typeof window === "undefined") return { recovery: false, failed: false };
  const p = new URLSearchParams(window.location.hash.slice(1));
  return {
    recovery: p.get("type") === "recovery" && p.has("access_token"),
    failed: p.has("error") && p.has("error_code"),
  };
})();

/**
 * The Supabase client, or null when the app is running in local mode.
 * Everything that touches `supabase` must null-check or be gated behind
 * `isSupabaseEnabled`, so a missing config never crashes the local build.
 */
export const supabase: SupabaseClient | null = isSupabaseEnabled
  ? createClient(url as string, anonKey as string, {
      auth: { persistSession: true, autoRefreshToken: true },
    })
  : null;

export const SCREENSHOT_BUCKET = "screenshots";
