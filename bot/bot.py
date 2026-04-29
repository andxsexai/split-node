from __future__ import annotations

import asyncio
import json
import logging
import os
import random
from dataclasses import dataclass
from datetime import datetime, timedelta
from pathlib import Path
from typing import Final
from urllib.parse import urlencode, urlparse
from zoneinfo import ZoneInfo

from dotenv import load_dotenv
from telegram import InlineKeyboardButton, InlineKeyboardMarkup, Update, WebAppInfo
from telegram.constants import ParseMode
from telegram.ext import Application, CommandHandler, ContextTypes, MessageHandler, filters

load_dotenv()

BOT_TOKEN: Final[str | None] = os.getenv("TELEGRAM_BOT_TOKEN")
WEBAPP_URL: Final[str] = os.getenv("WEBAPP_URL", "").strip()
BOT_USERNAME: Final[str] = os.getenv("BOT_USERNAME", "wokzalru_bot")

if not BOT_TOKEN:
    raise SystemExit("TELEGRAM_BOT_TOKEN is not set.")

parsed_webapp_url = urlparse(WEBAPP_URL)
if parsed_webapp_url.scheme != "https" or not parsed_webapp_url.netloc:
    raise SystemExit("WEBAPP_URL must be a full HTTPS URL.")

logging.basicConfig(
    format="%(asctime)s | %(levelname)s | %(name)s | %(message)s",
    level=logging.INFO,
)
logging.getLogger("httpx").setLevel(logging.WARNING)
log = logging.getLogger("split-bot")

MOSCOW_TZ: Final = ZoneInfo("Europe/Moscow")
BROADCAST_TIMES: Final[tuple[tuple[int, int], ...]] = (
    (9, 30),
    (11, 0),
    (14, 0),
    (16, 0),
    (18, 0),
    (20, 0),
)
SUBSCRIBERS_PATH: Final = Path(__file__).with_name("subscribers.json")


@dataclass(frozen=True)
class StationRoom:
    title: str
    room: str
    thread: str


POPULAR_STATION_ROOMS: Final[tuple[StationRoom, ...]] = (
    StationRoom("Казанский", "москва-казанский", "Куда едем и зачем нужен попутчик?"),
    StationRoom("Ленинградский", "москва-ленинградский", "Поезд/Сапсан, время и кого ищешь?"),
    StationRoom("Ярославский", "москва-ярославский", "Куда дальше после вокзала?"),
    StationRoom("Курский", "москва-курский", "Делим такси или ищем компанию до метро?"),
    StationRoom("Киевский", "москва-киевский", "Аэропорт/центр/домой - кто по пути?"),
    StationRoom("Павелецкий", "москва-павелецкий", "Аэроэкспресс/такси: кому нужен попутчик?"),
    StationRoom("Белорусский", "москва-белорусский", "Шереметьево или центр - кто рядом?"),
    StationRoom("Савёловский", "москва-савеловский", "Куда едем и какой вайб поездки?"),
    StationRoom("Рижский", "москва-рижский", "Кто рядом и готов скооперироваться?"),
    StationRoom("Восточный", "москва-восточный", "Трансфер/метро/такси - что делим?"),
)


def load_subscribers() -> dict[str, dict[str, str | int | None]]:
    if not SUBSCRIBERS_PATH.exists():
        return {}
    try:
        return json.loads(SUBSCRIBERS_PATH.read_text())
    except (json.JSONDecodeError, OSError):
        log.warning("Cannot read subscribers file; starting with empty list")
        return {}


def save_subscribers(subscribers: dict[str, dict[str, str | int | None]]) -> None:
    SUBSCRIBERS_PATH.write_text(
        json.dumps(subscribers, ensure_ascii=False, indent=2) + "\n"
    )


def remember_subscriber(update: Update) -> None:
    user = update.effective_user
    if not user:
        return
    subscribers = load_subscribers()
    subscribers[str(user.id)] = {
        "id": user.id,
        "first_name": user.first_name,
        "username": user.username,
        "last_seen_at": datetime.now(MOSCOW_TZ).isoformat(),
    }
    save_subscribers(subscribers)


def station_webapp_url(station: StationRoom) -> str:
    query = urlencode(
        {
            "routeCode": station.room,
            "destination": station.title,
            "status": station.thread,
            "tab": "room",
        }
    )
    return f"{WEBAPP_URL}?{query}"


def webapp_keyboard() -> InlineKeyboardMarkup:
    return InlineKeyboardMarkup(
        [[InlineKeyboardButton("Открыть SPLIT", web_app=WebAppInfo(url=WEBAPP_URL))]]
    )


def station_keyboard() -> InlineKeyboardMarkup:
    rows: list[list[InlineKeyboardButton]] = []
    for left, right in zip(POPULAR_STATION_ROOMS[0::2], POPULAR_STATION_ROOMS[1::2]):
        rows.append(
            [
                InlineKeyboardButton(
                    left.title, web_app=WebAppInfo(url=station_webapp_url(left))
                ),
                InlineKeyboardButton(
                    right.title, web_app=WebAppInfo(url=station_webapp_url(right))
                ),
            ]
        )
    return InlineKeyboardMarkup(rows)


def next_broadcast_delay(now: datetime | None = None) -> float:
    now = now or datetime.now(MOSCOW_TZ)
    candidates: list[datetime] = []
    for days in (0, 1):
        day = now.date() + timedelta(days=days)
        for hour, minute in BROADCAST_TIMES:
            candidates.append(
                datetime(day.year, day.month, day.day, hour, minute, tzinfo=MOSCOW_TZ)
            )
    next_run = min(candidate for candidate in candidates if candidate > now)
    return max(1.0, (next_run - now).total_seconds())


async def send_station_digest(app: Application, reason: str = "scheduled") -> None:
    subscribers = load_subscribers()
    if not subscribers:
        log.info("station digest skipped: no subscribers")
        return

    now_label = datetime.now(MOSCOW_TZ).strftime("%H:%M")
    text = (
        f"*SPLIT Москва · {now_label}*\n\n"
        "Открыты комнаты популярных вокзалов. Геолокация не обязательна: выбери вокзал, "
        "напиши первый вопрос и зачем тебе попутчик.\n\n"
        "Лучший старт: `куда едешь + во сколько + делим такси/ищу компанию`."
    )

    sent = 0
    for chat_id in subscribers:
        try:
            await app.bot.send_message(
                int(chat_id),
                text,
                parse_mode=ParseMode.MARKDOWN,
                reply_markup=station_keyboard(),
            )
            sent += 1
        except Exception as exc:
            log.warning("station digest failed chat_id=%s: %s", chat_id, exc)
    log.info("station digest sent=%s reason=%s", sent, reason)


async def station_digest_scheduler(app: Application) -> None:
    while True:
        delay = next_broadcast_delay()
        log.info("next station digest in %.0f seconds", delay)
        await asyncio.sleep(delay)
        await send_station_digest(app)
        await asyncio.sleep(60)


async def start(update: Update, _: ContextTypes.DEFAULT_TYPE) -> None:
    remember_subscriber(update)
    user = update.effective_user
    name = user.first_name if user else "путник"
    await update.message.reply_text(
        f"Привет, {name}!\n\n"
        "SPLIT помогает найти попутчика на вокзале, рейсе или станции. "
        "Можно выбрать готовую комнату Москвы без геолокации.",
        reply_markup=webapp_keyboard(),
    )


async def help_cmd(update: Update, _: ContextTypes.DEFAULT_TYPE) -> None:
    remember_subscriber(update)
    await update.message.reply_text(
        "*SPLIT — как это работает*\n\n"
        "1. Открой Mini App.\n"
        "2. Введи маршрут или выбери вокзал через /rooms.\n"
        "3. Напиши первый вопрос: куда едешь, когда и зачем нужен попутчик.\n"
        "4. Рассылки вокзальных комнат идут в 09:30, 11:00, 14:00, 16:00, 18:00 и 20:00 МСК.",
        parse_mode=ParseMode.MARKDOWN,
        reply_markup=webapp_keyboard(),
    )


async def rooms_cmd(update: Update, _: ContextTypes.DEFAULT_TYPE) -> None:
    remember_subscriber(update)
    await update.message.reply_text(
        "Выбери вокзал — открою готовую SYNC-комнату:",
        reply_markup=station_keyboard(),
    )


async def broadcast_now_cmd(update: Update, ctx: ContextTypes.DEFAULT_TYPE) -> None:
    remember_subscriber(update)
    await send_station_digest(ctx.application, reason=f"manual:{update.effective_user.id}")
    await update.message.reply_text("Рассылка вокзальных комнат отправлена подписчикам.")


async def on_text(update: Update, _: ContextTypes.DEFAULT_TYPE) -> None:
    remember_subscriber(update)
    await update.message.reply_text(
        "Открой Mini App или выбери вокзальную комнату:",
        reply_markup=station_keyboard(),
    )


async def on_startup(app: Application) -> None:
    asyncio.create_task(station_digest_scheduler(app))


def build_app() -> Application:
    app = Application.builder().token(BOT_TOKEN).post_init(on_startup).build()
    app.add_handler(CommandHandler("start", start))
    app.add_handler(CommandHandler("help", help_cmd))
    app.add_handler(CommandHandler("rooms", rooms_cmd))
    app.add_handler(CommandHandler("broadcast_now", broadcast_now_cmd))
    app.add_handler(MessageHandler(filters.TEXT & ~filters.COMMAND, on_text))
    return app


def ensure_event_loop() -> None:
    try:
        asyncio.get_event_loop()
    except RuntimeError:
        asyncio.set_event_loop(asyncio.new_event_loop())


def main() -> None:
    ensure_event_loop()
    app = build_app()
    log.info("SPLIT bot starting | webapp=%s | bot=@%s", WEBAPP_URL, BOT_USERNAME)
    app.run_polling(drop_pending_updates=True, allowed_updates=Update.ALL_TYPES)


if __name__ == "__main__":
    main()
