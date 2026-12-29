# Deploying TradeEdge

You need a Supabase project (database and sign-in), a host that runs Next.js
(these steps use Vercel), and three environment variables.

## 1. Database

1. Create a project at [supabase.com](https://supabase.com).
2. Open **SQL Editor → New query**, paste all of `supabase/schema.sql`, and run it.
   This creates the tables, the privacy rules and the screenshots bucket.

The dated files in `supabase/` only upgrade an older database. Skip them on a
new project. To connect to an existing TradeEdge database, ask its owner which
of them have already been run.

## 2. Host

1. Put this folder in a private GitHub repository and import it in Vercel. The
   default Next.js settings are right.
2. Add these environment variables before the first deploy. All three are in
   Supabase under **Settings → API**.

| Name | Value | Secret |
|---|---|---|
| `NEXT_PUBLIC_SUPABASE_URL` | Project URL | No |
| `NEXT_PUBLIC_SUPABASE_ANON_KEY` | anon public key | No |
| `SUPABASE_SERVICE_ROLE_KEY` | service_role key | **Yes** |

3. Deploy. Redeploy whenever you change a variable.

`SUPABASE_SERVICE_ROLE_KEY` can read and change every user's data. Keep it only
in the host's settings, never in the code, and never add `NEXT_PUBLIC_` to its
name. MetaTrader sync, AI access and mentor links need it.

## 3. Sign-in

In Supabase, under **Authentication**:

1. **URL Configuration:** set **Site URL** to the deployed address and add
   `https://YOUR-ADDRESS/**` to **Redirect URLs**.
2. **Emails → SMTP Settings:** connect an email sender. Without one,
   confirmation and "forgot password" emails only reach the project's own team.
3. Until a sender is connected, turn off **Confirm email** in the email provider
   settings, or new people can't finish signing up.

## 4. Check it

- `/signup`: create an account. It opens an empty journal.
- Log a trade and reload. The trade is still there.
- `/api/mt5`: lists which server settings are present.
- MetaTrader 5: follow [MT5-SYNC.md](MT5-SYNC.md).
