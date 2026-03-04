import { NextRequest, NextResponse } from "next/server";
import { getCloudflareContext } from "@opennextjs/cloudflare";
import { getAuthUser } from "@/lib/auth";
import { getUserHomeId } from "@/lib/db";

// homeId=null のユーザーが新しいホームを作成する
export async function POST(request: NextRequest) {
  try {
    const payload = await getAuthUser(request);
    if (!payload) return NextResponse.json({ error: "Unauthorized" }, { status: 401 });

    const { env } = await getCloudflareContext({ async: true });

    // すでにホームがあれば作成不要
    const existingHomeId = await getUserHomeId(env.DB, payload.uid);
    if (existingHomeId) {
      return NextResponse.json({ error: "すでにホームが存在します" }, { status: 409 });
    }

    const user = await env.DB
      .prepare("SELECT name, email FROM users WHERE uid = ?")
      .bind(payload.uid)
      .first<{ name: string; email: string }>();
    if (!user) return NextResponse.json({ error: "ユーザーが見つかりません" }, { status: 404 });

    const homeId = crypto.randomUUID();
    const now = new Date().toISOString();

    await env.DB.batch([
      env.DB.prepare(
        "INSERT INTO homes (id, owner_id, owner_name, owner_email, created_at) VALUES (?, ?, ?, ?, ?)"
      ).bind(homeId, payload.uid, user.name, user.email, now),
      env.DB.prepare(
        "UPDATE users SET home_id = ? WHERE uid = ?"
      ).bind(homeId, payload.uid),
      env.DB.prepare(
        "INSERT INTO home_members (home_id, user_id, role, name, email, joined_at) VALUES (?, ?, 'owner', ?, ?, ?)"
      ).bind(homeId, payload.uid, user.name, user.email, now),
    ]);

    return NextResponse.json({ homeId }, { status: 201 });
  } catch (err) {
    console.error("POST /api/homes error:", err);
    return NextResponse.json({ error: "Internal Server Error" }, { status: 500 });
  }
}
