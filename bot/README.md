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

### macOS LaunchAgent migration

Example LaunchAgent plist paths should point **here**:

- `WorkingDirectory`: `.../split-node/bot`
- `Python`: `.../split-node/bot/.venv/bin/python`
- Script: `.../split-node/bot/bot.py`

After editing `~/Library/LaunchAgents/com.wokzal.split-bot.plist`, reload:

```bash
launchctl bootout gui/$(id -u)/com.wokzal.split-bot
launchctl bootstrap gui/$(id -u) "$HOME/Library/LaunchAgents/com.wokzal.split-bot.plist"
launchctl kickstart -k gui/$(id -u)/com.wokzal.split-bot
```

When the Render worker from [`render.yaml`](../render.yaml) is live, unload the LaunchAgent entirely (see Production section in repo [`README.md`](../README.md)) so Telegram is not polled twice.
