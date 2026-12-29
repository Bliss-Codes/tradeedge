# TradeEdge

A trading journal and analytics app. Log trades, review them, and see from your
own numbers what works and what costs you money.

Built with Next.js 14, TypeScript, Tailwind CSS, Zustand and Supabase.

## Features

- **Dashboard:** profit and loss, win rate, edge score, calendar and plain-language findings
- **Journal:** list and gallery views, screenshots, grades, checklists and rule violations
- **Analytics:** results by pair, session, strategy, execution, risk and behaviour
- **Strategies:** your own fields and checklist for any trading method
- **Challenge:** prop firm rules, limits and progress
- **Backtesting and missed trades:** kept apart from live results
- **Reviews:** daily, weekly and monthly
- **MetaTrader 5 sync:** closed trades arrive on their own, with a chart
- **Sharing:** read-only mentor links and read-only AI access
- **Light and dark themes**, on computer and phone

## Run it locally

Needs Node.js 20 or newer.

```bash
npm install
npm run dev
```

Open http://localhost:3000. With no settings, the app runs without sign-in and
keeps data in your browser. To use Supabase, copy `.env.local.example` to
`.env.local` and fill it in.

| Command | What it does |
|---|---|
| `npm run dev` | Start the development server |
| `npm run build` | Build for production |
| `npm start` | Run the production build |
| `npm run typecheck` | Check types |

## Guides

- [Deploy the app](docs/DEPLOY.md)
- [Connect MetaTrader 5](docs/MT5-SYNC.md)

## Project layout

```
docs/          Guides
public/        Images and the MetaTrader 5 sync file
supabase/      schema.sql for new databases; dated files upgrade older ones
src/
  app/         Pages and API routes
  components/  Interface
  lib/         Statistics, imports, storage and types
  stores/      App state
```

## Data and privacy

- All reads and writes go through one interface, `src/lib/data/backend.ts`, with a
  browser version and a Supabase version.
- Row Level Security limits every table to its owner.
- `SUPABASE_SERVICE_ROLE_KEY` bypasses those rules. Only server routes use it, and
  it must never reach the browser or the repository.
