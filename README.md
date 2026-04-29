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
- GitHub Actions CI checks the Next.js app and bot worker on every push.

### Bot Worker Hosting

Render setup:

1. Create a new Render Blueprint from this repository.
2. Set `TELEGRAM_BOT_TOKEN` as a secret env var.
3. Keep `WEBAPP_URL=https://split-node.vercel.app`.
4. Deploy the `split-node-bot` worker.

After the hosted bot is running, stop any local bot process.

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

## Supabase Mode

1. Create a Supabase project.
2. Run [supabase/schema.sql](supabase/schema.sql) in SQL Editor.
3. Copy `.env.example` to `.env.local`
4. Fill:

```bash
NEXT_PUBLIC_SUPABASE_URL=...
NEXT_PUBLIC_SUPABASE_ANON_KEY=...
```

Then restart `npm run dev`.

## Bot Pairing

The bot worker lives in [`bot/`](bot/). It should open this app as a WebApp button.

Because a bot token was previously pasted into chat, rotate it in `@BotFather` before using production credentials.
