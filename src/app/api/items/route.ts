import { NextRequest, NextResponse } from "next/server";
import { getCloudflareContext } from "@opennextjs/cloudflare";
import { getAuthUser } from "@/lib/auth";
import { getUserHomeId, getItemsByGenre, createItem } from "@/lib/db";

export async function GET(request: NextRequest) {
  try {
    const payload = await getAuthUser(request);
    if (!payload) return NextResponse.json({ error: "Unauthorized" }, { status: 401 });

    const genreId = request.nextUrl.searchParams.get("genreId");
    if (!genreId) return NextResponse.json({ error: "genreId が必要です" }, { status: 400 });

    const { env } = await getCloudflareContext({ async: true });
    const homeId = await getUserHomeId(env.DB, payload.uid);
    if (!homeId) return NextResponse.json({ error: "ホームが見つかりません" }, { status: 403 });

    const items = await getItemsByGenre(env.DB, homeId, genreId);
    return NextResponse.json(items);
  } catch (err) {
    console.error("GET /api/items error:", err);
    return NextResponse.json({ error: "Internal Server Error" }, { status: 500 });
  }
}

export async function POST(request: NextRequest) {
  try {
    const payload = await getAuthUser(request);
    if (!payload) return NextResponse.json({ error: "Unauthorized" }, { status: 401 });

    const data = await request.json() as { genre_id?: string; name?: string; quantity?: number; standard_quantity?: number | null; memo?: string };
    if (!data.name?.trim() || !data.genre_id) {
      return NextResponse.json({ error: "商品名とジャンルは必須です" }, { status: 400 });
    }

    const { env } = await getCloudflareContext({ async: true });
    const homeId = await getUserHomeId(env.DB, payload.uid);
    if (!homeId) return NextResponse.json({ error: "ホームが見つかりません" }, { status: 403 });

    const item = await createItem(env.DB, homeId, {
      genre_id: data.genre_id,
      name: data.name.trim(),
      quantity: data.quantity ?? 0,
      standard_quantity: data.standard_quantity ?? null,
      memo: data.memo ?? "",
    });
    return NextResponse.json(item, { status: 201 });
  } catch (err) {
    console.error("POST /api/items error:", err);
    return NextResponse.json({ error: "Internal Server Error" }, { status: 500 });
  }
}
