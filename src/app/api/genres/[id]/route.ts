import { NextRequest, NextResponse } from "next/server";
import { getCloudflareContext } from "@opennextjs/cloudflare";
import { getAuthUser } from "@/lib/auth";
import { getUserHomeId, updateGenre, deleteGenre } from "@/lib/db";

export async function PUT(
  request: NextRequest,
  { params }: { params: Promise<{ id: string }> }
) {
  try {
    const payload = await getAuthUser(request);
    if (!payload) return NextResponse.json({ error: "Unauthorized" }, { status: 401 });

    const { id } = await params;
    const data = await request.json() as { name?: string; sort_order?: number };

    const { env } = await getCloudflareContext({ async: true });
    const homeId = await getUserHomeId(env.DB, payload.uid);
    if (!homeId) return NextResponse.json({ error: "ホームが見つかりません" }, { status: 403 });

    await updateGenre(env.DB, id, homeId, data);
    return NextResponse.json({ ok: true });
  } catch (err) {
    console.error("PUT /api/genres/[id] error:", err);
    return NextResponse.json({ error: "Internal Server Error" }, { status: 500 });
  }
}

export async function DELETE(
  request: NextRequest,
  { params }: { params: Promise<{ id: string }> }
) {
  try {
    const payload = await getAuthUser(request);
    if (!payload) return NextResponse.json({ error: "Unauthorized" }, { status: 401 });

    const { id } = await params;

    const { env } = await getCloudflareContext({ async: true });
    const homeId = await getUserHomeId(env.DB, payload.uid);
    if (!homeId) return NextResponse.json({ error: "ホームが見つかりません" }, { status: 403 });

    await deleteGenre(env.DB, id, homeId);
    return NextResponse.json({ ok: true });
  } catch (err) {
    console.error("DELETE /api/genres/[id] error:", err);
    return NextResponse.json({ error: "Internal Server Error" }, { status: 500 });
  }
}
