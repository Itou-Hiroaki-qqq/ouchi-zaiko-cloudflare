import { NextRequest, NextResponse } from "next/server";
import { getCloudflareContext } from "@opennextjs/cloudflare";
import { getAuthUser } from "@/lib/auth";
import { getUserHomeId, getGenres, createGenre } from "@/lib/db";

export async function GET(request: NextRequest) {
  try {
    const payload = await getAuthUser(request);
    if (!payload) return NextResponse.json({ error: "Unauthorized" }, { status: 401 });

    const { env } = await getCloudflareContext({ async: true });
    const homeId = await getUserHomeId(env.DB, payload.uid);
    if (!homeId) return NextResponse.json({ error: "ホームが見つかりません" }, { status: 403 });

    const genres = await getGenres(env.DB, homeId);
    return NextResponse.json(genres);
  } catch (err) {
    console.error("GET /api/genres error:", err);
    return NextResponse.json({ error: "Internal Server Error" }, { status: 500 });
  }
}

export async function POST(request: NextRequest) {
  try {
    const payload = await getAuthUser(request);
    if (!payload) return NextResponse.json({ error: "Unauthorized" }, { status: 401 });

    const { name } = await request.json() as { name?: string };
    if (!name?.trim()) return NextResponse.json({ error: "ジャンル名を入力してください" }, { status: 400 });

    const { env } = await getCloudflareContext({ async: true });
    const homeId = await getUserHomeId(env.DB, payload.uid);
    if (!homeId) return NextResponse.json({ error: "ホームが見つかりません" }, { status: 403 });

    const genre = await createGenre(env.DB, homeId, name.trim());
    return NextResponse.json(genre, { status: 201 });
  } catch (err) {
    console.error("POST /api/genres error:", err);
    return NextResponse.json({ error: "Internal Server Error" }, { status: 500 });
  }
}
