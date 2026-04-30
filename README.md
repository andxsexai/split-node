# SPLIT NODE

Telegram Mini App MVP for travel знакомства:

- `CO-OP`: миссии вроде “делим такси”
- `ECHO`: люди рядом на карте и радаре
- `SYNC`: чат-комната по рейсу, поезду или станции

## Stack

- Next.js 16 App Router
- Tailwind CSS v4
- Route Handlers as lightweight API
- Mock in-memory data source for instant local demo
- Optional Supabase via REST when env vars are set
- Telegram bot worker in [`bot/`](bot/)

## Local Run

1. Install packages:

```bash
npm install
```

2. Start the app:

```bash
npm run dev
```

3. Open [http://localhost:3000](http://localhost:3000)

If you open it outside Telegram, the app falls back to a demo profile so you can test locally without a bot.
Each browser/device gets its own persisted demo profile. You can also force demo identities:

```bash
http://localhost:3000?demoTgId=910001&demoName=Alice
http://localhost:3000?demoTgId=910002&demoName=Bob
```

## Production

- Mini App production URL: [https://split-node.vercel.app](https://split-node.vercel.app)
- Deploy the Mini App with Vercel.
- Run the Telegram bot as a persistent worker from [`bot/`](bot/). A Render
  blueprint is included in [`render.yaml`](render.yaml).
- Keep all secrets in hosting provider environment variables, never in Git.
- GitHub Actions CI checks the Mini App and bot worker on every push.
- Manual redeploy workflows (optional): Actions → **Redeploy Vercel production**
  (`VERCEL_DEPLOY_HOOK` secret; create the hook under Vercel → Project Settings → Git → Deploy Hooks)
  or **Redeploy Render bot worker** (`RENDER_DEPLOY_HOOK`; create under Render worker → Deploy Hook).

### Vercel + GitHub integration

Easiest path: link this repository in the Vercel dashboard (Git integration) so
each push builds production from the repo root (`next`). Alternatively, keep deploying
via the Vercel CLI and paste the Deploy Hook URL into the `VERCEL_DEPLOY_HOOK`
repository secret.

### Permanent storage (Supabase)

1. Create a Supabase project.
2. In the SQL Editor, run [`supabase/schema.sql`](supabase/schema.sql). If you use
   the Supabase CLI, [`supabase/migrations/20250430120000_init.sql`](supabase/migrations/20250430120000_init.sql)
   is the same DDL for `supabase db push`.
3. In Vercel → Project → Settings → Environment Variables (**Production**), set:
   - `NEXT_PUBLIC_SUPABASE_URL`
   - `NEXT_PUBLIC_SUPABASE_ANON_KEY`
4. Redeploy (push to `main`, or run the Deploy Hook workflow). Until these are set,
   [`GET /api/health`](https://split-node.vercel.app/api/health) reports `"provider":"mock"` and `/api/feed` uses `"source":"mock"`; after redeploy they should show **`supabase`**.

### Bot Worker Hosting

Render setup:

1. Create a new Render Blueprint from this repository.
2. Set `TELEGRAM_BOT_TOKEN` as a secret env var.
3. Keep `WEBAPP_URL=https://split-node.vercel.app`.
4. Deploy the `split-node-bot` worker.

After Render is answering `/start`:

1. Turn off macOS persistence (adjust `501` → your `id -u` if needed):

```bash
launchctl bootout gui/$(id -u)/com.wokzal.split-bot
```

Optional: remove `~/Library/LaunchAgents/com.wokzal.split-bot.plist` once you no longer run the bot locally.

Only keep one active bot polling Telegram (hosted **or** local), never both with the same token.

## Two-device Telegram test

Telegram Mini Apps require HTTPS. Use production or a temporary tunnel for local testing:

```bash
# Terminal 1: Mini App
npm install
npm run dev -- --hostname 0.0.0.0

# Terminal 2: public HTTPS tunnel to the Mini App
ngrok http 3000

# Terminal 3: bot
cd bot
python -m venv .venv
source .venv/bin/activate
pip install -r requirements.txt
cp .env.example .env
# Fill TELEGRAM_BOT_TOKEN with a fresh rotated token.
# Fill WEBAPP_URL with the ngrok HTTPS URL.
python bot.py
```

Then open `@wokzalru_bot` from two Telegram accounts, send `/start`, tap `Открыть SPLIT`, allow location, enter the same route code, and press `Стать видимым`.

## Supabase Mode (local)

Use the same steps as **[Permanent storage (Supabase)](#permanent-storage-supabase)** to create tables, then copy `.env.example` to `.env.local`, set `NEXT_PUBLIC_SUPABASE_*`, and restart `npm run dev`.

## Bot Pairing

The bot worker lives in [`bot/`](bot/). It should open this app as a WebApp button.

Because a bot token was previously pasted into chat, rotate it in `@BotFather` before using production credentials.
