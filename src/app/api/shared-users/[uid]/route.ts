import { NextRequest, NextResponse } from "next/server";
import { getCloudflareContext } from "@opennextjs/cloudflare";
import { getAuthUser } from "@/lib/auth";
import { getUserHomeId, removeSharedUser } from "@/lib/db";

export async function DELETE(
  request: NextRequest,
  { params }: { params: Promise<{ uid: string }> }
) {
  try {
    const payload = await getAuthUser(request);
    if (!payload) return NextResponse.json({ error: "Unauthorized" }, { status: 401 });

    const { uid: targetUid } = await params;
    const { env } = await getCloudflareContext({ async: true });
    const homeId = await getUserHomeId(env.DB, payload.uid);
    if (!homeId) return NextResponse.json({ error: "ホームが見つかりません" }, { status: 403 });

    // オーナー確認
    const ownerCheck = await env.DB
      .prepare("SELECT role FROM home_members WHERE home_id = ? AND user_id = ?")
      .bind(homeId, payload.uid)
      .first<{ role: string }>();
    if (ownerCheck?.role !== "owner") {
      return NextResponse.json({ error: "オーナーのみ削除できます" }, { status: 403 });
    }

    await removeSharedUser(env.DB, homeId, targetUid);
    return NextResponse.json({ ok: true });
  } catch (err) {
    console.error("DELETE /api/shared-users/[uid] error:", err);
    return NextResponse.json({ error: "Internal Server Error" }, { status: 500 });
  }
}
