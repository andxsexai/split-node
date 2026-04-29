"use client";

import {
  startTransition,
  useCallback,
  useDeferredValue,
  useEffect,
  useState,
} from "react";

import { buildMapEmbedUrl, projectToRadar } from "@/lib/geo";
import { DEFAULT_RADIUS_METERS, normalizeRouteCode } from "@/lib/shared";
import type {
  FeedResponse,
  RoomMessage,
  TelegramProfile,
  TravelNode,
} from "@/types/split-node";

const EMPTY_FEED: FeedResponse = {
  source: "mock",
  nodes: [],
  missions: [],
  roomMembers: [],
  roomId: "",
  serverTime: "",
};

const STATUS_PRESETS = [
  "Делю такси и открыт к знакомству",
  "Жду посадку и хочу кофе-компанию",
  "Просто ищу нормального попутчика рядом",
];

const POPULAR_STATION_ROOMS = [
  ["Казанский", "москва-казанский", "Куда едем и зачем нужен попутчик?"],
  ["Ленинградский", "москва-ленинградский", "Поезд/Сапсан, время и кого ищешь?"],
  ["Ярославский", "москва-ярославский", "Куда дальше после вокзала?"],
  ["Курский", "москва-курский", "Делим такси или ищем компанию до метро?"],
  ["Киевский", "москва-киевский", "Аэропорт/центр/домой — кто по пути?"],
  ["Павелецкий", "москва-павелецкий", "Аэроэкспресс/такси: кому нужен попутчик?"],
  ["Белорусский", "москва-белорусский", "Шереметьево или центр — кто рядом?"],
  ["Савёловский", "москва-савеловский", "Куда едем и какой вайб поездки?"],
  ["Рижский", "москва-рижский", "Кто рядом и готов скооперироваться?"],
  ["Восточный", "москва-восточный", "Трансфер/метро/такси — что делим?"],
] as const;

const DEMO_PROFILE_STORAGE_KEY = "split-node-demo-profile";
const DEMO_POSITION = {
  latitude: 55.7723,
  longitude: 37.6792,
  accuracy: 1200,
};

function createDemoProfile(): TelegramProfile {
  const shortId = Math.floor(100_000 + Math.random() * 900_000);
  return {
    tgId: 900_000_000 + shortId,
    firstName: `Demo ${shortId}`,
    username: `split_demo_${shortId}`,
    isDemo: true,
  };
}

function getDemoProfile(): TelegramProfile {
  const params = new URLSearchParams(window.location.search);
  const tgId = Number(params.get("demoTgId"));
  const firstName = params.get("demoName")?.trim();

  if (Number.isFinite(tgId) && firstName) {
    return {
      tgId,
      firstName,
      username: params.get("demoUsername")?.trim() || undefined,
      isDemo: true,
    };
  }

  const saved = window.localStorage.getItem(DEMO_PROFILE_STORAGE_KEY);
  if (saved) {
    try {
      const parsed = JSON.parse(saved) as TelegramProfile;
      if (Number.isFinite(parsed.tgId) && parsed.firstName) {
        return { ...parsed, isDemo: true };
      }
    } catch {
      window.localStorage.removeItem(DEMO_PROFILE_STORAGE_KEY);
    }
  }

  const created = createDemoProfile();
  window.localStorage.setItem(DEMO_PROFILE_STORAGE_KEY, JSON.stringify(created));
  return created;
}

function initials(name: string): string {
  return name
    .split(" ")
    .map((part) => part[0] ?? "")
    .join("")
    .slice(0, 2)
    .toUpperCase();
}

function telegramLink(item: { tgId: number; username?: string }): string {
  return item.username ? `https://t.me/${item.username}` : `tg://user?id=${item.tgId}`;
}

function formatDistance(distance?: number): string {
  if (!distance || distance < 35) {
    return "рядом";
  }
  if (distance < 1000) {
    return `${Math.round(distance / 10) * 10} м`;
  }
  return `${(distance / 1000).toFixed(1)} км`;
}

function formatAge(iso: string): string {
  const diffMinutes = Math.max(
    0,
    Math.round((Date.now() - new Date(iso).getTime()) / 60_000),
  );
  if (diffMinutes < 1) {
    return "только что";
  }
  if (diffMinutes < 60) {
    return `${diffMinutes} мин назад`;
  }
  const hours = Math.floor(diffMinutes / 60);
  return `${hours} ч назад`;
}

function Avatar({
  name,
  photoUrl,
  className,
}: {
  name: string;
  photoUrl?: string;
  className?: string;
}) {
  if (photoUrl) {
    return (
      // Using a plain img keeps Telegram avatar URLs working in demo mode
      // without adding a permissive remote image config.
      // eslint-disable-next-line @next/next/no-img-element
      <img
        src={photoUrl}
        alt={name}
        className={`h-12 w-12 rounded-2xl border border-white/10 object-cover ${className ?? ""}`}
      />
    );
  }

  return (
    <div
      className={`flex h-12 w-12 items-center justify-center rounded-2xl border border-[rgba(0,243,255,0.18)] bg-[rgba(73,255,154,0.08)] font-mono text-sm font-semibold text-[var(--accent-strong)] ${className ?? ""}`}
    >
      {initials(name)}
    </div>
  );
}

export default function SplitNodeApp() {
  const [profile, setProfile] = useState<TelegramProfile | null>(null);
  const [position, setPosition] = useState<{
    latitude: number;
    longitude: number;
    accuracy?: number;
  } | null>(null);
  const [locationState, setLocationState] = useState<
    "idle" | "loading" | "ready" | "error"
  >("idle");
  const [routeCode, setRouteCode] = useState("");
  const [destination, setDestination] = useState("");
  const [status, setStatus] = useState(STATUS_PRESETS[0]);
  const [selectedTab, setSelectedTab] = useState<"split" | "radar" | "room">(
    "split",
  );
  const [feed, setFeed] = useState<FeedResponse>(EMPTY_FEED);
  const [messages, setMessages] = useState<RoomMessage[]>([]);
  const [notice, setNotice] = useState<{
    tone: "success" | "error" | "neutral";
    text: string;
  } | null>(null);
  const [missionTitle, setMissionTitle] = useState("Такси x2");
  const [missionBudget, setMissionBudget] = useState("500");
  const [missionSeats, setMissionSeats] = useState("1");
  const [chatText, setChatText] = useState("");
  const [isRefreshing, setIsRefreshing] = useState(false);
  const [isPublishingNode, setIsPublishingNode] = useState(false);
  const [isPublishingMission, setIsPublishingMission] = useState(false);
  const [isSendingMessage, setIsSendingMessage] = useState(false);
  const [isCompact, setIsCompact] = useState(false);

  const deferredRouteCode = useDeferredValue(routeCode);
  const roomId = normalizeRouteCode(deferredRouteCode);

  const requestLocation = useCallback(() => {
    const applyDemoLocation = () => {
      setPosition(DEMO_POSITION);
      setLocationState("ready");
      setNotice({
        tone: "neutral",
        text: "Геолокация не пришла, включили demo-точку у Бауманской. Для реальной проверки разреши гео в Telegram и настройках телефона.",
      });
    };

    if (!navigator.geolocation) {
      applyDemoLocation();
      return;
    }

    setLocationState("loading");
    navigator.geolocation.getCurrentPosition(
      (geo) => {
        startTransition(() => {
          setPosition({
            latitude: geo.coords.latitude,
            longitude: geo.coords.longitude,
            accuracy: geo.coords.accuracy,
          });
        });
        setLocationState("ready");
        setNotice({
          tone: "success",
          text: "Геолокация обновлена. Теперь можно смотреть людей рядом.",
        });
      },
      () => {
        applyDemoLocation();
      },
      {
        enableHighAccuracy: true,
        maximumAge: 30_000,
        timeout: 12_000,
      },
    );
  }, []);

  useEffect(() => {
    const media = window.matchMedia("(max-width: 640px)");
    const syncCompactState = () => setIsCompact(media.matches);
    syncCompactState();
    media.addEventListener("change", syncCompactState);
    return () => media.removeEventListener("change", syncCompactState);
  }, []);

  const refreshFeedNow = useCallback(async () => {
    const params = new URLSearchParams();
    if (position) {
      params.set("lat", String(position.latitude));
      params.set("lng", String(position.longitude));
      params.set("radiusMeters", String(DEFAULT_RADIUS_METERS));
    }
    if (profile?.tgId) {
      params.set("tgId", String(profile.tgId));
    }
    if (roomId) {
      params.set("routeCode", roomId);
    }

    setIsRefreshing(true);
    try {
      const response = await fetch(`/api/feed?${params.toString()}`, {
        cache: "no-store",
      });
      const data = (await response.json()) as FeedResponse;
      startTransition(() => setFeed(data));
    } catch {
      setNotice({
        tone: "error",
        text: "Не получилось обновить список. Проверь локальный сервер.",
      });
    } finally {
      setIsRefreshing(false);
    }
  }, [position, profile, roomId]);

  const refreshMessagesNow = useCallback(async () => {
    if (!roomId) {
      setMessages([]);
      return;
    }

    try {
      const response = await fetch(`/api/messages?roomId=${roomId}`, {
        cache: "no-store",
      });
      const data = (await response.json()) as {
        messages: RoomMessage[];
      };
      startTransition(() => setMessages(data.messages));
    } catch {
      setNotice({
        tone: "error",
        text: "Комната есть, но сообщения пока не подтянулись.",
      });
    }
  }, [roomId]);

  useEffect(() => {
    const timer = window.setTimeout(() => {
      const params = new URLSearchParams(window.location.search);
      const routeFromLink = params.get("routeCode")?.trim();
      const destinationFromLink = params.get("destination")?.trim();
      const statusFromLink = params.get("status")?.trim();
      const tabFromLink = params.get("tab");
      const draft = window.localStorage.getItem("split-node-draft");
      if (draft) {
        try {
          const parsed = JSON.parse(draft) as {
            routeCode?: string;
            destination?: string;
            status?: string;
            missionTitle?: string;
          };
          startTransition(() => {
            setRouteCode(routeFromLink || parsed.routeCode || "");
            setDestination(destinationFromLink || parsed.destination || "");
            setStatus(statusFromLink || parsed.status || STATUS_PRESETS[0]);
            setMissionTitle(parsed.missionTitle ?? "Такси x2");
            if (tabFromLink === "split" || tabFromLink === "radar" || tabFromLink === "room") {
              setSelectedTab(tabFromLink);
            } else if (routeFromLink) {
              setSelectedTab("room");
            }
          });
        } catch {
          window.localStorage.removeItem("split-node-draft");
        }
      } else if (routeFromLink || destinationFromLink || statusFromLink) {
        startTransition(() => {
          setRouteCode(routeFromLink || "");
          setDestination(destinationFromLink || "");
          setStatus(statusFromLink || STATUS_PRESETS[0]);
          if (tabFromLink === "split" || tabFromLink === "radar" || tabFromLink === "room") {
            setSelectedTab(tabFromLink);
          } else if (routeFromLink) {
            setSelectedTab("room");
          }
        });
      }

      const webApp = window.Telegram?.WebApp;
      webApp?.ready();
      webApp?.expand();
      webApp?.setHeaderColor?.("#050505");
      webApp?.setBackgroundColor?.("#050505");

      const user = webApp?.initDataUnsafe?.user;
      if (user) {
        setProfile({
          tgId: user.id,
          firstName: user.first_name,
          username: user.username,
          photoUrl: user.photo_url,
        });
      } else {
        setProfile(getDemoProfile());
      }

      requestLocation();
    }, 0);

    return () => window.clearTimeout(timer);
  }, [requestLocation]);

  useEffect(() => {
    window.localStorage.setItem(
      "split-node-draft",
      JSON.stringify({ routeCode, destination, status, missionTitle }),
    );
  }, [destination, missionTitle, routeCode, status]);

  useEffect(() => {
    const timer = window.setTimeout(() => {
      void refreshFeedNow();
    }, 0);

    return () => window.clearTimeout(timer);
  }, [position, profile, roomId, refreshFeedNow]);

  useEffect(() => {
    const timer = window.setTimeout(() => {
      void refreshMessagesNow();
    }, 0);

    return () => window.clearTimeout(timer);
  }, [roomId, refreshMessagesNow]);

  useEffect(() => {
    const interval = window.setInterval(() => {
      void refreshFeedNow();
      void refreshMessagesNow();
    }, 15_000);

    return () => window.clearInterval(interval);
  }, [refreshFeedNow, refreshMessagesNow]);

  async function publishNode() {
    if (!profile || !position) {
      setNotice({
        tone: "error",
        text: "Сначала дай доступ к геолокации и дождись инициализации профиля.",
      });
      return;
    }

    if (!routeCode.trim() && !destination.trim()) {
      setNotice({
        tone: "error",
        text: "Нужен хотя бы код рейса/станции или точка назначения.",
      });
      return;
    }

    setIsPublishingNode(true);
    try {
      const response = await fetch("/api/checkin", {
        method: "POST",
        headers: {
          "Content-Type": "application/json",
        },
        body: JSON.stringify({
          tgId: profile.tgId,
          firstName: profile.firstName,
          username: profile.username,
          photoUrl: profile.photoUrl,
          routeCode,
          destination,
          status,
          latitude: position.latitude,
          longitude: position.longitude,
        }),
      });

      const data = (await response.json()) as { error?: string };
      if (!response.ok) {
        throw new Error(data.error ?? "Publish failed");
      }

      setNotice({
        tone: "success",
        text: "Ты стал видимым на 2 часа. Люди рядом уже могут тебя увидеть.",
      });
      setSelectedTab(roomId ? "room" : "radar");
      await refreshFeedNow();
      await refreshMessagesNow();
    } catch (error) {
      setNotice({
        tone: "error",
        text:
          error instanceof Error
            ? error.message
            : "Не получилось опубликовать твою ноду.",
      });
    } finally {
      setIsPublishingNode(false);
    }
  }

  async function publishMission() {
    if (!profile || !position || !destination.trim()) {
      setNotice({
        tone: "error",
        text: "Для миссии нужны профиль, геолокация и направление поездки.",
      });
      return;
    }

    setIsPublishingMission(true);
    try {
      const response = await fetch("/api/missions", {
        method: "POST",
        headers: {
          "Content-Type": "application/json",
        },
        body: JSON.stringify({
          creatorTgId: profile.tgId,
          creatorName: profile.firstName,
          creatorUsername: profile.username,
          creatorPhotoUrl: profile.photoUrl,
          title: missionTitle.trim() || "Такси x2",
          destination: destination.trim(),
          budgetPerSeat: Number(missionBudget) || 0,
          seatsNeeded: Number(missionSeats) || 1,
          routeCode: routeCode.trim(),
          latitude: position.latitude,
          longitude: position.longitude,
        }),
      });

      const data = (await response.json()) as { error?: string };
      if (!response.ok) {
        throw new Error(data.error ?? "Mission failed");
      }

      setNotice({
        tone: "success",
        text: "Миссия опубликована. Теперь рядом будут видеть твой запрос на совместную поездку.",
      });
      setSelectedTab("split");
      await refreshFeedNow();
    } catch (error) {
      setNotice({
        tone: "error",
        text:
          error instanceof Error
            ? error.message
            : "Не получилось создать миссию.",
      });
    } finally {
      setIsPublishingMission(false);
    }
  }

  async function sendMessage() {
    if (!profile || !roomId || !chatText.trim()) {
      setNotice({
        tone: "error",
        text: "Чтобы писать в комнату, нужен код рейса/поезда и текст сообщения.",
      });
      return;
    }

    setIsSendingMessage(true);
    try {
      const response = await fetch("/api/messages", {
        method: "POST",
        headers: {
          "Content-Type": "application/json",
        },
        body: JSON.stringify({
          roomId,
          authorTgId: profile.tgId,
          authorName: profile.firstName,
          authorPhotoUrl: profile.photoUrl,
          text: chatText.trim(),
        }),
      });

      const data = (await response.json()) as { error?: string };
      if (!response.ok) {
        throw new Error(data.error ?? "Message failed");
      }

      setChatText("");
      await refreshMessagesNow();
    } catch (error) {
      setNotice({
        tone: "error",
        text:
          error instanceof Error
            ? error.message
            : "Сообщение не отправилось.",
      });
    } finally {
      setIsSendingMessage(false);
    }
  }

  const activeMissions = feed.missions;
  const nearbyNodes = feed.nodes;
  const roomMembers = feed.roomMembers;
  const accuracyLabel =
    position?.accuracy !== undefined ? `±${Math.round(position.accuracy)} м` : "нет";

  return (
    <main className="relative min-h-[100dvh] px-3 pb-[calc(1rem+env(safe-area-inset-bottom))] pt-[calc(0.75rem+env(safe-area-inset-top))] sm:px-6 sm:py-5 lg:px-8">
      <div className="mx-auto flex max-w-7xl flex-col gap-4 sm:gap-6">
        <section className="glass-panel relative overflow-hidden rounded-[24px] p-4 sm:rounded-[28px] sm:p-8">
          <div className="grid-glow absolute inset-0 opacity-60" />
          <div className="relative flex flex-col gap-6 lg:flex-row lg:items-end lg:justify-between">
            <div className="max-w-3xl">
              <p className="mb-3 inline-flex rounded-full border border-[rgba(0,243,255,0.18)] bg-[rgba(0,243,255,0.08)] px-3 py-1 text-[10px] font-semibold uppercase tracking-[0.22em] text-[var(--accent)] sm:text-[11px] sm:tracking-[0.28em]">
                Telegram Mini App
              </p>
              <h1 className="scan-title text-3xl font-semibold tracking-tight sm:text-5xl">
                SPLIT NODE
              </h1>
              <p className="mt-3 max-w-2xl text-sm leading-6 text-[var(--muted)] sm:mt-4 sm:text-base sm:leading-7">
                Один экран вместо трех отдельных сервисов: люди рядом на карте, своя
                комната по рейсу или поезду, и живые миссии вроде “делим такси до
                Бауманской”.
              </p>
            </div>

            <div className="grid grid-cols-3 gap-2 text-xs sm:flex sm:flex-wrap sm:gap-3 sm:text-sm">
              <div className="min-w-0 rounded-2xl border border-white/10 bg-white/5 px-3 py-3 sm:px-4">
                <div className="text-[11px] uppercase tracking-[0.2em] text-[var(--muted)]">
                  Профиль
                </div>
                <div className="mt-1 truncate font-medium">
                  {profile ? profile.firstName : "Инициализация"}
                  {profile?.isDemo ? " · demo" : ""}
                </div>
              </div>
              <div className="min-w-0 rounded-2xl border border-white/10 bg-white/5 px-3 py-3 sm:px-4">
                <div className="text-[11px] uppercase tracking-[0.2em] text-[var(--muted)]">
                  Гео
                </div>
                <div className="mt-1 font-medium">
                  {locationState === "ready" ? accuracyLabel : locationState}
                </div>
              </div>
              <div className="min-w-0 rounded-2xl border border-white/10 bg-white/5 px-3 py-3 sm:px-4">
                <div className="text-[11px] uppercase tracking-[0.2em] text-[var(--muted)]">
                  Хранилище
                </div>
                <div className="mt-1 font-medium">{feed.source}</div>
              </div>
            </div>
          </div>
        </section>

        <section className="glass-panel rounded-[24px] p-4 sm:rounded-[28px] sm:p-6">
          <div className="grid gap-4 lg:grid-cols-[1.1fr_1.1fr_1.4fr]">
            <label className="flex flex-col gap-2">
              <span className="text-xs uppercase tracking-[0.22em] text-[var(--muted)]">
                Рейс / поезд / станция
              </span>
              <input
                value={routeCode}
                onChange={(event) => setRouteCode(event.target.value)}
                placeholder="SU1234, сапсан-777, бауманская"
                className="rounded-2xl border border-white/10 bg-[var(--panel-strong)] px-4 py-3 font-mono text-base text-white placeholder:text-white/35 sm:text-sm"
              />
            </label>

            <label className="flex flex-col gap-2">
              <span className="text-xs uppercase tracking-[0.22em] text-[var(--muted)]">
                Куда едешь
              </span>
              <input
                value={destination}
                onChange={(event) => setDestination(event.target.value)}
                placeholder="центр, шереметьево, домой, бауманская"
                className="rounded-2xl border border-white/10 bg-[var(--panel-strong)] px-4 py-3 text-base text-white placeholder:text-white/35 sm:text-sm"
              />
            </label>

            <label className="flex flex-col gap-2">
              <span className="text-xs uppercase tracking-[0.22em] text-[var(--muted)]">
                Что ищешь
              </span>
              <input
                value={status}
                onChange={(event) => setStatus(event.target.value)}
                placeholder="делим такси, ищу компанию, кофе до посадки"
                className="rounded-2xl border border-white/10 bg-[var(--panel-strong)] px-4 py-3 text-base text-white placeholder:text-white/35 sm:text-sm"
              />
            </label>
          </div>

          <div className="mt-4 flex flex-wrap gap-2">
            {STATUS_PRESETS.map((preset) => (
              <button
                key={preset}
                type="button"
                onClick={() => setStatus(preset)}
                className="rounded-full border border-[rgba(0,243,255,0.16)] px-3 py-2 text-xs text-[var(--muted)] hover:border-[var(--accent)] hover:text-white"
              >
                {preset}
              </button>
            ))}
          </div>

          <div className="mt-5 grid grid-cols-1 gap-3 sm:flex sm:flex-wrap">
            <button
              type="button"
              onClick={requestLocation}
              className="rounded-full border border-[rgba(0,243,255,0.24)] px-4 py-3 text-sm font-medium text-[var(--accent)] hover:bg-[rgba(0,243,255,0.08)]"
            >
              {locationState === "loading" ? "Ищем гео..." : "Обновить гео"}
            </button>
            <button
              type="button"
              onClick={publishNode}
              disabled={isPublishingNode}
              className="rounded-full bg-[var(--accent)] px-5 py-3 text-sm font-semibold text-black hover:scale-[1.01] disabled:cursor-not-allowed disabled:opacity-60"
            >
              {isPublishingNode ? "Публикуем..." : "Стать видимым"}
            </button>
            <button
              type="button"
              onClick={() => void refreshFeedNow()}
              className="rounded-full border border-white/10 px-4 py-3 text-sm text-white hover:bg-white/5"
            >
              {isRefreshing ? "Обновляем..." : "Обновить ленту"}
            </button>
          </div>

          {notice ? (
            <div
              className={`mt-4 rounded-2xl border px-4 py-3 text-sm ${
                notice.tone === "success"
                  ? "border-[rgba(73,255,154,0.2)] bg-[rgba(73,255,154,0.08)] text-[var(--accent-strong)]"
                  : notice.tone === "error"
                    ? "border-[rgba(255,105,127,0.18)] bg-[rgba(255,105,127,0.08)] text-[var(--danger)]"
                    : "border-white/10 bg-white/5 text-white"
              }`}
            >
              {notice.text}
            </div>
          ) : null}
        </section>

        <section className="glass-panel rounded-[24px] p-4 sm:rounded-[28px] sm:p-6">
          <div className="flex flex-col gap-3 sm:flex-row sm:items-end sm:justify-between">
            <div>
              <div className="text-xs uppercase tracking-[0.22em] text-[var(--muted)]">
                Москва · вокзальные комнаты
              </div>
              <h2 className="mt-2 text-xl font-semibold text-white sm:text-2xl">
                Выбери точку без геолокации
              </h2>
              <p className="mt-2 text-sm leading-6 text-[var(--muted)]">
                Бот ежедневно поднимает эти комнаты. Первый вопрос становится thread:
                куда едешь, во сколько и зачем нужен попутчик.
              </p>
            </div>
            <button
              type="button"
              onClick={() => setSelectedTab("room")}
              className="rounded-full border border-white/10 px-4 py-2 text-sm text-white hover:bg-white/5"
            >
              Открыть SYNC
            </button>
          </div>

          <div className="mt-4 grid grid-cols-2 gap-2 sm:grid-cols-3 lg:grid-cols-5">
            {POPULAR_STATION_ROOMS.map(([title, code, prompt]) => (
              <button
                key={code}
                type="button"
                onClick={() => {
                  setRouteCode(code);
                  setDestination(title);
                  setStatus(prompt);
                  setSelectedTab("room");
                }}
                className="rounded-2xl border border-[rgba(0,243,255,0.14)] bg-white/5 px-3 py-3 text-left text-sm text-white hover:border-[var(--accent)] hover:bg-[rgba(0,243,255,0.08)]"
              >
                <span className="block font-medium">{title}</span>
                <span className="mt-1 block text-xs text-[var(--muted)]">
                  {code}
                </span>
              </button>
            ))}
          </div>
        </section>

        <section className="grid gap-4 sm:gap-6 xl:grid-cols-[1.45fr_1fr]">
          <div className="glass-panel overflow-hidden rounded-[24px] sm:rounded-[28px]">
            <div className="flex flex-col gap-3 border-b border-white/8 px-4 py-4 sm:flex-row sm:items-center sm:justify-between sm:px-5">
              <div>
                <div className="text-xs uppercase tracking-[0.22em] text-[var(--muted)]">
                  Карта / локатор
                </div>
                <div className="mt-1 text-lg font-medium text-white">
                  Твоя зона радиуса {Math.round(DEFAULT_RADIUS_METERS / 100) / 10} км
                </div>
              </div>
              <div className="rounded-full border border-white/10 px-3 py-2 text-xs text-[var(--muted)]">
                Точные координаты других людей не показываем
              </div>
            </div>

            <div className="grid gap-4 p-4 sm:gap-5 sm:p-5 lg:grid-cols-[1.15fr_0.85fr]">
              <div className="overflow-hidden rounded-[24px] border border-white/10 bg-black/30">
                {position && !isCompact ? (
                  <iframe
                    title="Live map"
                    src={buildMapEmbedUrl(position.latitude, position.longitude)}
                    className="h-[320px] w-full"
                  />
                ) : position ? (
                  <div className="flex h-[160px] flex-col items-center justify-center gap-2 px-4 text-center text-sm text-[var(--muted)] sm:h-[320px]">
                    <div className="text-lg font-medium text-white">Гео-точка активна</div>
                    <div>
                      На iPhone карту скрыли, чтобы Mini App не тормозил. Радар и список
                      рядом работают ниже.
                    </div>
                  </div>
                ) : (
                  <div className="flex h-[160px] items-center justify-center px-4 text-center text-sm text-[var(--muted)] sm:h-[320px]">
                    Нажми “Обновить гео”, чтобы увидеть карту и людей рядом.
                  </div>
                )}
              </div>

              <div className="radar-grid radar-sweep relative h-[240px] overflow-hidden rounded-[24px] border border-[rgba(0,243,255,0.16)] sm:h-[320px] sm:rounded-[28px]">
                <div className="absolute inset-0" />
                <div className="absolute left-1/2 top-1/2 z-10 h-4 w-4 -translate-x-1/2 -translate-y-1/2 rounded-full bg-[var(--accent)] shadow-[0_0_30px_rgba(0,243,255,0.85)]" />

                {position
                  ? nearbyNodes.slice(0, 10).map((node) => {
                      const point = projectToRadar(
                        position.latitude,
                        position.longitude,
                        node.latitude,
                        node.longitude,
                        DEFAULT_RADIUS_METERS,
                      );
                      return (
                        <div
                          key={node.id}
                          title={`${node.firstName} · ${formatDistance(node.distanceMeters)}`}
                          className="absolute z-20 h-3.5 w-3.5 -translate-x-1/2 -translate-y-1/2 rounded-full border border-black bg-[var(--accent-strong)] shadow-[0_0_18px_rgba(73,255,154,0.9)]"
                          style={{ left: `${point.left}%`, top: `${point.top}%` }}
                        />
                      );
                    })
                  : null}

                <div className="absolute bottom-4 left-4 rounded-full border border-white/10 bg-black/35 px-3 py-2 text-xs text-[var(--muted)]">
                  nearby: {nearbyNodes.length}
                </div>
              </div>
            </div>
          </div>

          <div className="glass-panel rounded-[28px] p-5">
            <div className="text-xs uppercase tracking-[0.22em] text-[var(--muted)]">
              Быстрый статус
            </div>
            <div className="mt-4 grid gap-3">
              <div className="rounded-2xl border border-white/10 bg-white/5 p-4">
                <div className="text-sm text-[var(--muted)]">Люди рядом</div>
                <div className="mt-2 text-3xl font-semibold text-white">
                  {nearbyNodes.length}
                </div>
              </div>
              <div className="rounded-2xl border border-white/10 bg-white/5 p-4">
                <div className="text-sm text-[var(--muted)]">Миссии</div>
                <div className="mt-2 text-3xl font-semibold text-white">
                  {activeMissions.length}
                </div>
              </div>
              <div className="rounded-2xl border border-white/10 bg-white/5 p-4">
                <div className="text-sm text-[var(--muted)]">Комната рейса</div>
                <div className="mt-2 text-3xl font-semibold text-white">
                  {roomMembers.length}
                </div>
              </div>
              <div className="rounded-2xl border border-[rgba(0,243,255,0.16)] bg-[rgba(0,243,255,0.06)] p-4 text-sm text-[var(--muted)]">
                Если открыть страницу не из Telegram, включается demo-профиль. Это
                удобно для локальной проверки без бота.
              </div>
            </div>
          </div>
        </section>

        <section className="sticky top-0 z-30 -mx-3 flex gap-2 overflow-x-auto border-y border-white/8 bg-[rgba(5,5,5,0.82)] px-3 py-3 backdrop-blur-xl sm:static sm:mx-0 sm:flex-wrap sm:border-0 sm:bg-transparent sm:p-0 sm:backdrop-blur-0">
          {[
            ["split", "CO-OP миссии"],
            ["radar", "ECHO радар"],
            ["room", "SYNC комната"],
          ].map(([key, label]) => (
            <button
              key={key}
              type="button"
              onClick={() => setSelectedTab(key as "split" | "radar" | "room")}
              className={`rounded-full px-4 py-2 text-sm font-medium ${
                selectedTab === key
                  ? "bg-[var(--accent)] text-black"
                  : "border border-white/10 bg-white/5 text-[var(--muted)] hover:text-white"
              }`}
            >
              {label}
            </button>
          ))}
        </section>

        {selectedTab === "split" ? (
          <section className="glass-panel rounded-[28px] p-6">
            <div className="grid gap-6 lg:grid-cols-[0.9fr_1.1fr]">
              <div>
                <div className="text-xs uppercase tracking-[0.22em] text-[var(--muted)]">
                  Создать миссию
                </div>
                <h2 className="mt-2 text-2xl font-semibold text-white">
                  Делим такси, аренду, трансфер
                </h2>
                <p className="mt-3 text-sm leading-7 text-[var(--muted)]">
                  Это самая сильная механика для запуска: люди экономят деньги,
                  встречаются по делу и знакомятся без awkward-первого шага.
                </p>

                <div className="mt-5 grid gap-4">
                  <input
                    value={missionTitle}
                    onChange={(event) => setMissionTitle(event.target.value)}
                    placeholder="Такси x2, поймать каршеринг, до вокзала"
                    className="rounded-2xl border border-white/10 bg-[var(--panel-strong)] px-4 py-3 text-sm"
                  />
                  <div className="grid gap-4 sm:grid-cols-2">
                    <input
                      value={missionBudget}
                      onChange={(event) => setMissionBudget(event.target.value)}
                      placeholder="500"
                      className="rounded-2xl border border-white/10 bg-[var(--panel-strong)] px-4 py-3 text-sm"
                    />
                    <input
                      value={missionSeats}
                      onChange={(event) => setMissionSeats(event.target.value)}
                      placeholder="1"
                      className="rounded-2xl border border-white/10 bg-[var(--panel-strong)] px-4 py-3 text-sm"
                    />
                  </div>
                  <button
                    type="button"
                    onClick={publishMission}
                    disabled={isPublishingMission}
                    className="rounded-full bg-[var(--accent-strong)] px-5 py-3 text-sm font-semibold text-black disabled:opacity-60"
                  >
                    {isPublishingMission ? "Публикуем..." : "Опубликовать миссию"}
                  </button>
                </div>
              </div>

              <div>
                <div className="text-xs uppercase tracking-[0.22em] text-[var(--muted)]">
                  Активные миссии рядом
                </div>
                <div className="mt-4 grid gap-3">
                  {activeMissions.length ? (
                    activeMissions.map((mission) => (
                      <article
                        key={mission.id}
                        className="rounded-[24px] border border-white/10 bg-white/5 p-4"
                      >
                        <div className="flex items-start justify-between gap-4">
                          <div className="flex gap-3">
                            <Avatar
                              name={mission.creatorName}
                              photoUrl={mission.creatorPhotoUrl}
                            />
                            <div>
                              <h3 className="font-medium text-white">{mission.title}</h3>
                              <p className="text-sm text-[var(--muted)]">
                                {mission.creatorName} · {formatDistance(mission.distanceMeters)}
                              </p>
                            </div>
                          </div>
                          <div className="rounded-full border border-[rgba(73,255,154,0.18)] px-3 py-1 text-xs text-[var(--accent-strong)]">
                            до {mission.budgetPerSeat} ₽
                          </div>
                        </div>

                        <p className="mt-4 text-sm text-[var(--muted)]">
                          Маршрут: {mission.destination} · мест нужно: {mission.seatsNeeded}
                        </p>

                        <div className="mt-4 flex flex-wrap gap-3">
                          <a
                            href={telegramLink({
                              tgId: mission.creatorTgId,
                              username: mission.creatorUsername,
                            })}
                            target="_blank"
                            rel="noreferrer"
                            className="rounded-full border border-[rgba(0,243,255,0.2)] px-4 py-2 text-sm text-[var(--accent)] hover:bg-[rgba(0,243,255,0.08)]"
                          >
                            Написать
                          </a>
                          {mission.routeCode ? (
                            <button
                              type="button"
                              onClick={() => {
                                setRouteCode(mission.routeCode ?? "");
                                setSelectedTab("room");
                              }}
                              className="rounded-full border border-white/10 px-4 py-2 text-sm text-white hover:bg-white/5"
                            >
                              Открыть комнату
                            </button>
                          ) : null}
                        </div>
                      </article>
                    ))
                  ) : (
                    <div className="rounded-[24px] border border-dashed border-white/12 bg-black/20 p-6 text-sm text-[var(--muted)]">
                      Пока пусто. Опубликуй первую миссию и сервис уже можно будет
                      показывать локально друзьям.
                    </div>
                  )}
                </div>
              </div>
            </div>
          </section>
        ) : null}

        {selectedTab === "radar" ? (
          <section className="glass-panel rounded-[28px] p-6">
            <div className="flex items-center justify-between gap-4">
              <div>
                <div className="text-xs uppercase tracking-[0.22em] text-[var(--muted)]">
                  Люди рядом
                </div>
                <h2 className="mt-2 text-2xl font-semibold text-white">
                  Кто реально находится рядом с тобой сейчас
                </h2>
              </div>
              <div className="rounded-full border border-white/10 px-3 py-2 text-xs text-[var(--muted)]">
                Данные живут 2 часа
              </div>
            </div>

            <div className="mt-5 grid gap-4 lg:grid-cols-2">
              {nearbyNodes.length ? (
                nearbyNodes.map((node: TravelNode) => (
                  <article
                    key={node.id}
                    className="rounded-[24px] border border-white/10 bg-white/5 p-4"
                  >
                    <div className="flex items-start gap-4">
                      <Avatar name={node.firstName} photoUrl={node.photoUrl} />
                      <div className="min-w-0 flex-1">
                        <div className="flex items-start justify-between gap-3">
                          <div>
                            <h3 className="font-medium text-white">{node.firstName}</h3>
                            <p className="mt-1 text-sm text-[var(--muted)]">
                              {formatDistance(node.distanceMeters)} · {formatAge(node.lastSeenAt)}
                            </p>
                          </div>
                          {node.routeCode ? (
                            <div className="rounded-full border border-[rgba(0,243,255,0.16)] px-3 py-1 text-[11px] font-mono uppercase tracking-[0.18em] text-[var(--accent)]">
                              {node.routeCode}
                            </div>
                          ) : null}
                        </div>

                        <p className="mt-4 text-sm text-white/90">{node.status}</p>
                        <p className="mt-2 text-sm text-[var(--muted)]">
                          Едет: {node.destination || "маршрут не указан"}
                        </p>

                        <div className="mt-4 flex flex-wrap gap-3">
                          <a
                            href={telegramLink(node)}
                            target="_blank"
                            rel="noreferrer"
                            className="rounded-full border border-[rgba(0,243,255,0.2)] px-4 py-2 text-sm text-[var(--accent)] hover:bg-[rgba(0,243,255,0.08)]"
                          >
                            Написать в Telegram
                          </a>
                          {node.routeCode ? (
                            <button
                              type="button"
                              onClick={() => {
                                setRouteCode(node.routeCode);
                                setSelectedTab("room");
                              }}
                              className="rounded-full border border-white/10 px-4 py-2 text-sm text-white hover:bg-white/5"
                            >
                              Зайти в комнату
                            </button>
                          ) : null}
                        </div>
                      </div>
                    </div>
                  </article>
                ))
              ) : (
                <div className="rounded-[24px] border border-dashed border-white/12 bg-black/20 p-6 text-sm text-[var(--muted)]">
                  Никого рядом не видно. Это нормально для локального режима: открой
                  страницу в двух окнах или попроси друга подключиться к одному и тому же серверу.
                </div>
              )}
            </div>
          </section>
        ) : null}

        {selectedTab === "room" ? (
          <section className="glass-panel rounded-[28px] p-6">
            <div className="flex flex-col gap-3 lg:flex-row lg:items-end lg:justify-between">
              <div>
                <div className="text-xs uppercase tracking-[0.22em] text-[var(--muted)]">
                  Комната маршрута
                </div>
                <h2 className="mt-2 text-2xl font-semibold text-white">
                  {routeCode.trim() ? routeCode.trim() : "Введи код рейса или поезда"}
                </h2>
              </div>
              <button
                type="button"
                onClick={publishNode}
                className="rounded-full border border-[rgba(0,243,255,0.2)] px-4 py-3 text-sm text-[var(--accent)] hover:bg-[rgba(0,243,255,0.08)]"
              >
                Обновить свое присутствие в комнате
              </button>
            </div>

            <div className="mt-5 grid gap-5 xl:grid-cols-[0.9fr_1.1fr]">
              <div className="rounded-[24px] border border-white/10 bg-white/5 p-4">
                <div className="text-xs uppercase tracking-[0.22em] text-[var(--muted)]">
                  Кто в комнате
                </div>
                <div className="mt-4 grid gap-3">
                  {roomMembers.length ? (
                    roomMembers.map((member) => (
                      <div
                        key={member.id}
                        className="flex items-start gap-3 rounded-2xl border border-white/8 bg-black/20 p-3"
                      >
                        <Avatar name={member.firstName} photoUrl={member.photoUrl} />
                        <div className="min-w-0 flex-1">
                          <div className="flex items-start justify-between gap-3">
                            <div>
                              <div className="font-medium text-white">{member.firstName}</div>
                              <div className="text-sm text-[var(--muted)]">
                                {member.destination || "маршрут уточняет"} ·{" "}
                                {formatAge(member.lastSeenAt)}
                              </div>
                            </div>
                            <a
                              href={telegramLink(member)}
                              target="_blank"
                              rel="noreferrer"
                              className="rounded-full border border-white/10 px-3 py-2 text-xs text-white hover:bg-white/5"
                            >
                              Связаться
                            </a>
                          </div>
                          <p className="mt-2 text-sm text-white/85">{member.status}</p>
                        </div>
                      </div>
                    ))
                  ) : (
                    <div className="rounded-2xl border border-dashed border-white/12 bg-black/20 p-4 text-sm text-[var(--muted)]">
                      Пока в этой комнате никого нет. В локальной проверке это легко
                      симулировать вторым окном браузера с другим demo-профилем.
                    </div>
                  )}
                </div>
              </div>

              <div className="rounded-[24px] border border-white/10 bg-white/5 p-4">
                <div className="flex items-center justify-between gap-3">
                  <div className="text-xs uppercase tracking-[0.22em] text-[var(--muted)]">
                    Чат комнаты
                  </div>
                  <button
                    type="button"
                    onClick={() => void refreshMessagesNow()}
                    className="rounded-full border border-white/10 px-3 py-2 text-xs text-white hover:bg-white/5"
                  >
                    Обновить чат
                  </button>
                </div>

                <div className="mt-4 flex max-h-[360px] min-h-[280px] flex-col gap-3 overflow-y-auto rounded-[20px] border border-white/8 bg-black/25 p-4">
                  {messages.length ? (
                    messages.map((message) => {
                      const own = message.authorTgId === profile?.tgId;
                      return (
                        <div
                          key={message.id}
                          className={`max-w-[88%] rounded-2xl px-4 py-3 text-sm ${
                            own
                              ? "self-end bg-[rgba(0,243,255,0.14)] text-white"
                              : "self-start bg-white/7 text-white/90"
                          }`}
                        >
                          <div className="mb-1 text-[11px] uppercase tracking-[0.18em] text-[var(--muted)]">
                            {message.authorName}
                          </div>
                          <div>{message.text}</div>
                        </div>
                      );
                    })
                  ) : (
                    <div className="my-auto text-center text-sm text-[var(--muted)]">
                      Сообщений пока нет. Можешь отправить первое и проверить realtime-flow вручную.
                    </div>
                  )}
                </div>

                <div className="mt-4 flex gap-3">
                  <textarea
                    value={chatText}
                    onChange={(event) => setChatText(event.target.value)}
                    placeholder="Кто едет до центра? Можно делить такси."
                    className="min-h-[92px] flex-1 rounded-[20px] border border-white/10 bg-[var(--panel-strong)] px-4 py-3 text-sm text-white placeholder:text-white/35"
                  />
                  <button
                    type="button"
                    onClick={sendMessage}
                    disabled={isSendingMessage}
                    className="self-end rounded-full bg-[var(--accent)] px-5 py-3 text-sm font-semibold text-black disabled:opacity-60"
                  >
                    {isSendingMessage ? "..." : "Отправить"}
                  </button>
                </div>
              </div>
            </div>
          </section>
        ) : null}
      </div>
    </main>
  );
}
