import { NextResponse } from "next/server";

import { getProviderName, listMessages, postMessage } from "@/lib/data-source";
import { touchRateLimit } from "@/lib/mock-store";
import { MESSAGE_RATE_LIMIT_MS, normalizeRouteCode } from "@/lib/shared";
import type { MessagePayload } from "@/types/split-node";

export const dynamic = "force-dynamic";

function asNonEmptyString(value: unknown): string {
  return typeof value === "string" ? value.trim() : "";
}

export async function GET(request: Request) {
  const url = new URL(request.url);
  const roomId = normalizeRouteCode(url.searchParams.get("roomId") ?? "");

  if (!roomId) {
    return NextResponse.json({ source: getProviderName(), messages: [] });
  }

  const messages = await listMessages(roomId);
  return NextResponse.json({ source: getProviderName(), messages });
}

export async function POST(request: Request) {
  const body = (await request.json()) as Partial<MessagePayload>;
  const roomId = normalizeRouteCode(asNonEmptyString(body.roomId));
  const authorTgId = Number(body.authorTgId);
  const authorName = asNonEmptyString(body.authorName);
  const text = asNonEmptyString(body.text);

  if (!roomId || !Number.isFinite(authorTgId) || !authorName || !text) {
    return NextResponse.json(
      { error: "roomId, author and text are required." },
      { status: 400 },
    );
  }

  const rateLimitLeft = touchRateLimit(`message:${authorTgId}`, MESSAGE_RATE_LIMIT_MS);
  if (rateLimitLeft > 0) {
    return NextResponse.json(
      {
        error: "Too many messages in a row. Slow down a little.",
        retryAfterMs: rateLimitLeft,
      },
      { status: 429 },
    );
  }

  const message = await postMessage({
    roomId,
    authorTgId,
    authorName,
    authorPhotoUrl: asNonEmptyString(body.authorPhotoUrl) || undefined,
    text,
  });

  return NextResponse.json({ source: getProviderName(), message });
}
