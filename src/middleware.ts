import { NextRequest, NextResponse } from "next/server";
import { verifyJWT, COOKIE_NAME } from "./lib/auth";

// 認証なしでアクセス可能なパス
const PUBLIC_PATHS = ["/login", "/register"];

export async function middleware(request: NextRequest) {
  const { pathname } = request.nextUrl;

  // 公開パスはスルー
  if (PUBLIC_PATHS.some((p) => pathname.startsWith(p))) {
    return NextResponse.next();
  }

  // 認証系 API はスルー（login/register/logout は未認証でも叩ける）
  if (pathname.startsWith("/api/auth")) {
    return NextResponse.next();
  }

  const token = request.cookies.get(COOKIE_NAME)?.value;

  if (!token) {
    // API ルートには 401、ページには /login リダイレクト
    if (pathname.startsWith("/api/")) {
      return NextResponse.json({ error: "Unauthorized" }, { status: 401 });
    }
    return NextResponse.redirect(new URL("/login", request.url));
  }

  const payload = await verifyJWT(token);
  if (!payload) {
    if (pathname.startsWith("/api/")) {
      return NextResponse.json({ error: "Unauthorized" }, { status: 401 });
    }
    const response = NextResponse.redirect(new URL("/login", request.url));
    response.cookies.delete(COOKIE_NAME);
    return response;
  }

  return NextResponse.next();
}

export const config = {
  matcher: [
    // 静的ファイル・アイコン・manifest を除く全パスに適用
    "/((?!_next/static|_next/image|favicon.ico|robots.txt|icons|manifest.json|sw.js).*)",
  ],
};
