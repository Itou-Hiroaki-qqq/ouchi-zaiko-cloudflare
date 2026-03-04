import { NextRequest, NextResponse } from "next/server";
import { getCloudflareContext } from "@opennextjs/cloudflare";
import { getAuthUser } from "@/lib/auth";
import { getUserHomeId, getNextItems } from "@/lib/db";

export async function GET(request: NextRequest) {
  try {
    const payload = await getAuthUser(request);
    if (!payload) return NextResponse.json({ error: "Unauthorized" }, { status: 401 });

    const { env } = await getCloudflareContext({ async: true });
    const homeId = await getUserHomeId(env.DB, payload.uid);
    if (!homeId) return NextResponse.json({ error: "ホームが見つかりません" }, { status: 403 });

    const items = await getNextItems(env.DB, homeId);
    return NextResponse.json(items);
  } catch (err) {
    console.error("GET /api/next-items error:", err);
    return NextResponse.json({ error: "Internal Server Error" }, { status: 500 });
  }
}
