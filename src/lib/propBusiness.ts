import { Account } from "@/lib/types";
import { isPropAccount } from "@/lib/breach";

/**
 * Prop trading as a business: what the challenges cost against what was
 * actually paid out. Profit inside a challenge isn't money you keep; this is.
 */

export interface PropAccountMoney {
  account: Account;
  fee: number;
  paid: number;
  net: number;
}

export interface PropBusiness {
  /** Prop accounts (challenges, funded, anything with a firm or Challenge Mode). */
  accounts: number;
  /** How many of them have a fee recorded. */
  withFee: number;
  fees: number;
  payouts: number;
  payoutCount: number;
  /** payouts − fees */
  net: number;
  /** Accounts that have paid you at least once. */
  paidAccounts: number;
  breached: number;
  /** Currency of the totals; mixed when accounts use different ones. */
  currency: string;
  mixedCurrency: boolean;
  rows: PropAccountMoney[];
}

export const payoutTotal = (a: Account) => (a.payouts ?? []).reduce((s, p) => s + p.amount, 0);

export function propBusiness(accounts: Account[]): PropBusiness {
  const prop = accounts.filter((a) => isPropAccount(a) || a.challengeFee != null || (a.payouts ?? []).length > 0);
  const rows = prop.map((a) => {
    const fee = a.challengeFee ?? 0;
    const paid = payoutTotal(a);
    return { account: a, fee, paid, net: paid - fee };
  });
  const currencies = Array.from(new Set(prop.map((a) => a.currency || "USD")));
  const fees = rows.reduce((s, r) => s + r.fee, 0);
  const payouts = rows.reduce((s, r) => s + r.paid, 0);
  return {
    accounts: prop.length,
    withFee: prop.filter((a) => a.challengeFee != null).length,
    fees,
    payouts,
    payoutCount: prop.reduce((s, a) => s + (a.payouts ?? []).length, 0),
    net: payouts - fees,
    paidAccounts: rows.filter((r) => r.paid > 0).length,
    breached: prop.filter((a) => a.breach).length,
    currency: currencies[0] ?? "USD",
    mixedCurrency: currencies.length > 1,
    rows,
  };
}
