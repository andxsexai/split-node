# SPLIT Telegram Bot

Production worker for the SPLIT NODE Telegram Mini App.

## Setup

```bash
python -m venv .venv
source .venv/bin/activate
pip install -r requirements.txt
cp .env.example .env
python bot.py
```

Required env:

```bash
TELEGRAM_BOT_TOKEN=
WEBAPP_URL=https://split-node.vercel.app
BOT_USERNAME=wokzalru_bot
```

## Commands

- `/start` registers the user for station digests and opens the Mini App.
- `/rooms` shows popular Moscow station rooms.
- `/broadcast_now` sends the station digest immediately.
- `/help` explains the flow.

## Production

Run this as a persistent worker on Render, Railway, Fly.io, or a VPS. Keep all
secrets in the hosting provider's environment variables, never in Git.
