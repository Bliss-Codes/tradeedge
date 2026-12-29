/** Plain-language rules and messages for the sign-in screens. No Supabase calls here. */

export type AuthField = "name" | "email" | "password";
export interface AuthProblem {
  message: string;
  /** The input the message belongs to; none means it is about the whole form. */
  field?: AuthField;
  /** What the person can do next, when it is more than "try again". */
  next?: "signin" | "resend";
}

export const MIN_PASSWORD = 8;

const MESSAGES: Record<string, AuthProblem> = {
  invalid_credentials: { message: "That email and password don't match. Check both and try again." },
  email_not_confirmed: { message: "Confirm your email first. Open the link we sent you, then sign in.", next: "resend" },
  user_already_exists: { message: "There's already an account with this email.", field: "email", next: "signin" },
  email_exists: { message: "There's already an account with this email.", field: "email", next: "signin" },
  email_address_invalid: { message: "This email address can't be used. Check the spelling.", field: "email" },
  email_address_not_authorized: { message: "TradeEdge can't send email to this address yet. Ask whoever runs this journal for help." },
  weak_password: { message: "That password is too easy to guess. Try a longer one, or a few unrelated words.", field: "password" },
  same_password: { message: "That's your current password. Choose a different one.", field: "password" },
  signup_disabled: { message: "New accounts are closed right now." },
  email_provider_disabled: { message: "Signing in with email is turned off right now." },
  over_request_rate_limit: { message: "Too many tries. Wait a minute, then try again." },
  over_email_send_rate_limit: { message: "Too many emails sent. Wait a while, then try again." },
  user_banned: { message: "This account is blocked." },
  session_not_found: { message: "This link has run out. Ask for a new one." },
  session_expired: { message: "This link has run out. Ask for a new one." },
};

/** Turns whatever Supabase returned into something a person can act on. */
export function explainAuthError(error: unknown): AuthProblem {
  const e = (error ?? {}) as { code?: string; status?: number; name?: string; message?: string };
  if (e.code && MESSAGES[e.code]) return MESSAGES[e.code];
  if (e.status === 429) return MESSAGES.over_request_rate_limit;
  if (e.name === "AuthSessionMissingError") return MESSAGES.session_expired;
  if (!e.status && (e.name === "AuthRetryableFetchError" || /fetch/i.test(e.message ?? ""))) {
    return { message: "Can't reach TradeEdge. Check your connection and try again." };
  }
  return { message: "Something went wrong on our side. Try again in a moment." };
}

export const looksLikeEmail = (v: string) => /^[^\s@]+@[^\s@]+\.[^\s@.]{2,}$/.test(v.trim());

const COMMON = ["gmail.com", "yahoo.com", "outlook.com", "hotmail.com", "icloud.com", "proton.me", "protonmail.com"];
/** Real providers that sit one letter away from a common one. */
const REAL = new Set([...COMMON, "mail.com", "ymail.com", "email.com", "gmx.com", "me.com", "live.com", "aol.com", "yahoo.co.uk", "hotmail.co.uk"]);

/** Letter changes needed to turn a into b, counting two swapped letters as one. */
function distance(a: string, b: string): number {
  const d = Array.from({ length: a.length + 1 }, (_, i) => [i, ...Array<number>(b.length).fill(0)]);
  for (let j = 1; j <= b.length; j++) d[0][j] = j;
  for (let i = 1; i <= a.length; i++) {
    for (let j = 1; j <= b.length; j++) {
      const cost = a[i - 1] === b[j - 1] ? 0 : 1;
      d[i][j] = Math.min(d[i - 1][j] + 1, d[i][j - 1] + 1, d[i - 1][j - 1] + cost);
      if (i > 1 && j > 1 && a[i - 1] === b[j - 2] && a[i - 2] === b[j - 1]) d[i][j] = Math.min(d[i][j], d[i - 2][j - 2] + 1);
    }
  }
  return d[a.length][b.length];
}

/** "sam@gmial.com" → "sam@gmail.com"; null when the address looks fine. */
export function suggestEmail(email: string): string | null {
  const [name, domain] = email.trim().toLowerCase().split("@");
  if (!name || !domain || domain.length < 5 || REAL.has(domain)) return null;
  const best = COMMON.map((c) => ({ c, n: distance(domain, c) })).sort((a, b) => a.n - b.n)[0];
  return best.n <= 2 ? `${email.trim().split("@")[0]}@${best.c}` : null;
}

const OBVIOUS = /^(password|passw0rd|qwerty|letmein|welcome|tradeedge|trading|iloveyou|admin|abc123|123456|111111)/i;

/** 0 = too short or obvious, 1 = weak, 2 = good, 3 = strong. */
export function passwordStrength(password: string, email = ""): { score: 0 | 1 | 2 | 3; label: string } {
  const user = email.split("@")[0].toLowerCase();
  if (password.length < MIN_PASSWORD) return { score: 0, label: `${MIN_PASSWORD} characters or more` };
  if (OBVIOUS.test(password) || new Set(password).size < 4 || (user.length > 3 && password.toLowerCase().includes(user))) {
    return { score: 1, label: "Easy to guess" };
  }
  const kinds = [/[a-z]/, /[A-Z]/, /\d/, /[^A-Za-z0-9]/].filter((r) => r.test(password)).length;
  if (password.length >= 14 || (password.length >= 11 && kinds >= 3)) return { score: 3, label: "Strong" };
  return kinds >= 2 || password.length >= 11 ? { score: 2, label: "Good" } : { score: 1, label: "Weak: add length or numbers" };
}
