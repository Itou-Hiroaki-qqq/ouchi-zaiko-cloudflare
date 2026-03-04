import { NextRequest, NextResponse } from "next/server";
import { getCloudflareContext } from "@opennextjs/cloudflare";
import { getAuthUser } from "@/lib/auth";
import { getUserHomeId, getSharedUsers, findUserByEmail, addSharedUser } from "@/lib/db";

export async function GET(request: NextRequest) {
  try {
    const payload = await getAuthUser(request);
    if (!payload) return NextResponse.json({ error: "Unauthorized" }, { status: 401 });

    const { env } = await getCloudflareContext({ async: true });
    const homeId = await getUserHomeId(env.DB, payload.uid);
    if (!homeId) return NextResponse.json({ error: "ホームが見つかりません" }, { status: 403 });

    const users = await getSharedUsers(env.DB, homeId);
    return NextResponse.json(users);
  } catch (err) {
    console.error("GET /api/shared-users error:", err);
    return NextResponse.json({ error: "Internal Server Error" }, { status: 500 });
  }
}

export async function POST(request: NextRequest) {
  try {
    const payload = await getAuthUser(request);
    if (!payload) return NextResponse.json({ error: "Unauthorized" }, { status: 401 });

    const { email } = await request.json() as { email?: string };
    if (!email?.trim()) {
      return NextResponse.json({ error: "メールアドレスを入力してください" }, { status: 400 });
    }

    const { env } = await getCloudflareContext({ async: true });
    const homeId = await getUserHomeId(env.DB, payload.uid);
    if (!homeId) return NextResponse.json({ error: "ホームが見つかりません" }, { status: 403 });

    // オーナー確認（owner だけが共有ユーザーを追加できる）
    const ownerCheck = await env.DB
      .prepare("SELECT role FROM home_members WHERE home_id = ? AND user_id = ?")
      .bind(homeId, payload.uid)
      .first<{ role: string }>();
    if (ownerCheck?.role !== "owner") {
      return NextResponse.json({ error: "オーナーのみ共有設定できます" }, { status: 403 });
    }

    const targetUser = await findUserByEmail(env.DB, email.trim());
    if (!targetUser) {
      return NextResponse.json({ error: "このメールアドレスのユーザーが見つかりません" }, { status: 404 });
    }
    if (targetUser.uid === payload.uid) {
      return NextResponse.json({ error: "自分自身は追加できません" }, { status: 400 });
    }

    await addSharedUser(env.DB, homeId, targetUser.uid, targetUser.name, targetUser.email);
    return NextResponse.json({ ok: true }, { status: 201 });
  } catch (err) {
    console.error("POST /api/shared-users error:", err);
    return NextResponse.json({ error: "Internal Server Error" }, { status: 500 });
  }
}
