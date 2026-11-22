import type { SupabaseClient } from "@supabase/supabase-js";
import type { Account, DayReview, Strategy, Trade } from "@/lib/types";

export interface JournalData {
  trades: Trade[];
  accounts: Account[];
  strategies: Strategy[];
  reviews: DayReview[];
  hideMoney: boolean;
}

/** Supabase returns at most 1000 rows per request, so page through the table. */
export async function fetchAllData<T>(supabase: SupabaseClient, table: string, userId: string, cap = 20000): Promise<T[]> {
  const out: T[] = [];
  const page = 1000;
  for (let from = 0; from < cap; from += page) {
    const { data, error } = await supabase.from(table).select("data").eq("user_id", userId).range(from, from + page - 1);
    if (error) throw new Error(`${table}: ${error.message}`);
    const rows = (data ?? []).map((r) => r.data as T);
    out.push(...rows);
    if (rows.length < page) break;
  }
  return out;
}

export async function loadJournal(supabase: SupabaseClient, userId: string, hideMoney: boolean): Promise<JournalData> {
  const [trades, accounts, strategies, reviews] = await Promise.all([
    fetchAllData<Trade>(supabase, "trades", userId),
    fetchAllData<Account>(supabase, "accounts", userId),
    fetchAllData<Strategy>(supabase, "strategies", userId),
    fetchAllData<DayReview>(supabase, "day_reviews", userId, 5000),
  ]);
  return { trades, accounts, strategies, reviews, hideMoney };
}
