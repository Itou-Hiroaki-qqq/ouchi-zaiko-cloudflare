# Next.js アプリ Cloudflare Workers 移行ガイド

このドキュメントは、既存の Next.js アプリを **Cloudflare Workers + D1** 構成に移行した際の知見をまとめたものです。

**このガイドの使い方**
このガイドは特定の実プロジェクト（後述）の移行作業を通じて得た知見を整理したものです。
今後 Cloudflare 化する別のアプリは元々の技術スタックが異なる場合（Neon・Supabase Auth・Vercel 等）がありますが、
「Cloudflare Workers で何が使えないか」「認証・DB・PWA をどう置き換えるか」という観点は共通です。
このガイドを新しいセッションで参照しながら移行作業を進めてください。

---

## 目次

0. [このガイドのベースとなったプロジェクト（実例）](#0-このガイドのベースとなったプロジェクト実例)
1. [移行先の技術スタック（Cloudflare 構成）](#1-移行先の技術スタックcloudflare-構成)
2. [Cloudflare Workers で動かない Node.js ライブラリ](#2-cloudflare-workers-で動かない-nodejs-ライブラリ)
3. [プロジェクトセットアップ](#3-プロジェクトセットアップ)
4. [認証の実装（JWT自前実装）](#4-認証の実装jwt自前実装)
5. [データベース層（D1 + SQLite）](#5-データベース層d1--sqlite)
6. [API Route のパターン](#6-api-route-のパターン)
7. [Middleware のパターン](#7-middleware-のパターン)
8. [環境変数の管理](#8-環境変数の管理)
9. [ビルド・デプロイ手順](#9-ビルドデプロイ手順)
10. [PWA 対応](#10-pwa-対応)
11. [ハマりポイントと対処法](#11-ハマりポイントと対処法)
12. [既存認証サービスの置き換えマッピング](#12-既存認証サービスの置き換えマッピング)

---

## 0. このガイドのベースとなったプロジェクト（実例）

### アプリ概要：おうちで在庫くん

家庭の在庫を管理する Web アプリ。ジャンル別に商品を登録し、数量・定数・次回購入リストを一元管理。
「おうち」単位で複数ユーザーが共有でき、PWA でスマートフォンのホーム画面にも追加できる。

**主な機能**
- 在庫リスト（ジャンル別、数量増減、定数設定）
- 次回購入リスト（購入済みにすると在庫数量 +1）
- ジャンル設定（追加・編集・削除・並び替え）
- 共有設定（オーナー登録・メール招待でメンバー追加）
- 商品詳細（商品名・メモ編集・削除）
- PWA 対応（オフライン・ホーム画面追加）

### 移行元の技術スタック（ouchi-zaiko-next）

| 用途 | 技術 | バージョン |
|------|-----|----------|
| フレームワーク | Next.js (App Router) | 16.0.7 |
| UI | React | 19.2.1 |
| 言語 | TypeScript | 5 |
| スタイル | Tailwind CSS v4 + DaisyUI 5 | |
| 認証 | Firebase Authentication（メール/パスワード） | 12.6.0 |
| DB | Firebase Firestore（クライアントサイドのみ） | 12.6.0 |
| PWA | next-pwa | 5.6.0 |
| ホスティング | Vercel（想定） | |

**Firebase の使われ方（移行前）**
- `onAuthStateChanged()` でログイン状態を監視
- `onSnapshot()` でリアルタイムデータ取得（全フック）
- セキュリティルールで Firestore へのアクセス制御
- `signInWithEmailAndPassword()` / `createUserWithEmailAndPassword()` で認証
- クライアントサイドのみ（Firebase Admin SDK は未使用）

**データ構造（Firestore コレクション）**
```
homes/{homeId}
  - owner_id, owner_name, owner_email
homes/{homeId}/members/{uid}
  - role（owner / shared）
users/{uid}
  - name, email, home_id（非正規化キャッシュ）
homes/{homeId}/genres/{genreId}
  - name, order（sort_order）
homes/{homeId}/items/{itemId}
  - genre_id, name, quantity, standardQuantity, memo, purchaseCount
```

### 移行で何を変えたか（概要）

| 移行前 | 移行後 | 主な理由 |
|--------|--------|---------|
| Firebase Authentication | JWT 自前実装（PBKDF2 + HMAC-SHA256） | Cloudflare Workers で Firebase Admin SDK 非対応 |
| Firebase Firestore | Cloudflare D1（SQLite） | サーバーサイド DB が必要 |
| `onSnapshot()` リアルタイム | REST API + `useState` + 手動 fetch | Cloudflare Workers はロングポーリング非対応 |
| next-pwa | 手書き Service Worker | next-pwa が Cloudflare Workers で動作しない |
| Vercel デプロイ | `@opennextjs/cloudflare` + wrangler | Cloudflare Workers 向けビルドが必要 |
| `.env.local` のみ | `.env.local` + `.dev.vars` | wrangler dev は `.dev.vars` を参照 |

---

## 1. 移行先の技術スタック（Cloudflare 構成）

| 用途 | 採用技術 | 備考 |
|------|---------|------|
| フレームワーク | Next.js 15 (App Router) | |
| Cloudflare デプロイ | `@opennextjs/cloudflare` + wrangler v4 | OpenNext 経由で Workers に乗せる |
| DB | Cloudflare D1（SQLite） | バインディング名 `DB` で統一 |
| KV（セッション等） | Cloudflare KV | バインディング名 `KV` |
| 認証 | JWT 自前実装（Web Crypto API） | bcrypt/jsonwebtoken は使えない |
| パスワードハッシュ | PBKDF2（Web Crypto API） | bcrypt は使えない |
| CSS | Tailwind CSS v4 + DaisyUI 5 | |

---

## 2. Cloudflare Workers で動かない Node.js ライブラリ

Cloudflare Workers は Node.js ランタイムではなく **V8 isolate** で動くため、Node.js 固有のライブラリは動作しない。
`wrangler.toml` に `compatibility_flags = ["nodejs_compat"]` を入れても、以下は使えない。

### 使えない主なライブラリと代替

| 使えない | 理由 | 代替 |
|---------|------|------|
| `bcrypt` / `bcryptjs` | native addon or Node.js crypto 依存 | PBKDF2（Web Crypto API） |
| `jsonwebtoken` | Node.js Buffer 等に依存 | Web Crypto API で自前実装（後述） |
| `node:crypto` （一部） | Node.js 固有 API | `crypto.subtle`（Web Crypto API） |
| `pg`（PostgreSQL クライアント） | TCP ソケット必要 | Cloudflare D1 または Hyperdrive 経由 |
| `fs` / `path` 等 | Node.js 固有 | 不要な設計に変更 |
| Firebase Admin SDK | Node.js 依存 | Cloudflare D1 + 自前認証 |

### 動くもの
- `crypto.randomUUID()` - UUID 生成
- `crypto.subtle.*` - Web Crypto API（HMAC, PBKDF2, AES 等）
- `fetch()` - HTTP リクエスト
- `TextEncoder` / `TextDecoder`
- `btoa` / `atob`

---

## 3. プロジェクトセットアップ

### 3-1. 必要パッケージ

```bash
npm install next@15 react react-dom
npm install -D @opennextjs/cloudflare @cloudflare/workers-types wrangler typescript
npm install -D tailwindcss @tailwindcss/postcss daisyui
```

### 3-2. wrangler.toml

```toml
name = "your-app-name"
main = ".open-next/worker.js"
compatibility_date = "2025-01-01"
compatibility_flags = ["nodejs_compat"]

[assets]
directory = ".open-next/assets"

[[d1_databases]]
binding = "DB"
database_name = "your-db-name"
database_id = "xxxx-xxxx-xxxx"   # wrangler d1 create で発行

[[kv_namespaces]]
binding = "KV"
id = "xxxx"   # wrangler kv namespace create で発行
```

### 3-3. 型定義（src/env.d.ts）

```typescript
// Cloudflare バインディングの型
interface CloudflareEnv {
  DB: D1Database;
  KV: KVNamespace;
  JWT_SECRET: string;  // シークレット変数
}
```

### 3-4. package.json スクリプト

```json
{
  "scripts": {
    "dev": "next dev --turbopack",
    "build": "next build",
    "cf:build": "npx @opennextjs/cloudflare build",
    "preview": "npm run cf:build && wrangler dev",
    "deploy": "npm run cf:build && wrangler deploy",
    "cf-typegen": "wrangler types --env-interface CloudflareEnv"
  }
}
```

> **重要**: `build` スクリプトに `@opennextjs/cloudflare build` を含めると無限ループになる。
> `cf:build` と `build` は必ず分離すること。

### 3-5. D1 データベース作成

```bash
# 本番 DB 作成（database_id が発行される）
npx wrangler d1 create your-db-name

# ローカルにスキーマ適用
npx wrangler d1 execute your-db-name --local --file=db/schema.sql

# 本番にスキーマ適用
npx wrangler d1 execute your-db-name --remote --file=db/schema.sql
```

---

## 4. 認証の実装（JWT自前実装）

Firebase Auth・Supabase Auth・NextAuth 等の既存認証を Cloudflare 対応に置き換える場合の実装パターン。

### 4-1. パスワードハッシュ（PBKDF2）

```typescript
// src/lib/password.ts
const ITERATIONS = 100_000;
const KEY_LENGTH = 256; // bits

export async function hashPassword(password: string): Promise<string> {
  const enc = new TextEncoder();
  const saltBytes = crypto.getRandomValues(new Uint8Array(16));
  const salt = Array.from(saltBytes).map((b) => b.toString(16).padStart(2, "0")).join("");

  const keyMaterial = await crypto.subtle.importKey("raw", enc.encode(password), "PBKDF2", false, ["deriveBits"]);
  const hashBuffer = await crypto.subtle.deriveBits(
    { name: "PBKDF2", salt: enc.encode(salt), iterations: ITERATIONS, hash: "SHA-256" },
    keyMaterial, KEY_LENGTH
  );
  const hash = Array.from(new Uint8Array(hashBuffer)).map((b) => b.toString(16).padStart(2, "0")).join("");
  return `${salt}:${hash}`;  // "salt:hash" 形式で保存
}

export async function verifyPassword(password: string, stored: string): Promise<boolean> {
  const [salt, storedHash] = stored.split(":");
  if (!salt || !storedHash) return false;

  const enc = new TextEncoder();
  const keyMaterial = await crypto.subtle.importKey("raw", enc.encode(password), "PBKDF2", false, ["deriveBits"]);
  const hashBuffer = await crypto.subtle.deriveBits(
    { name: "PBKDF2", salt: enc.encode(salt), iterations: ITERATIONS, hash: "SHA-256" },
    keyMaterial, KEY_LENGTH
  );
  const hash = Array.from(new Uint8Array(hashBuffer)).map((b) => b.toString(16).padStart(2, "0")).join("");
  return hash === storedHash;
}
```

### 4-2. JWT（HMAC-SHA256）

```typescript
// src/lib/auth.ts
export const COOKIE_NAME = "auth-token";
export const EXPIRES_IN = 7 * 24 * 60 * 60; // 7日（秒）

function toBase64url(buffer: ArrayBuffer | Uint8Array): string {
  return btoa(String.fromCharCode(...new Uint8Array(buffer)))
    .replace(/\+/g, "-").replace(/\//g, "_").replace(/=/g, "");
}

function fromBase64url(str: string): Uint8Array {
  const base64 = str.replace(/-/g, "+").replace(/_/g, "/");
  const padded = base64.padEnd(base64.length + ((4 - (base64.length % 4)) % 4), "=");
  const binary = atob(padded);
  const bytes = new Uint8Array(binary.length);
  for (let i = 0; i < binary.length; i++) bytes[i] = binary.charCodeAt(i);
  return bytes;
}

async function getKey(secret: string): Promise<CryptoKey> {
  return crypto.subtle.importKey(
    "raw", new TextEncoder().encode(secret),
    { name: "HMAC", hash: "SHA-256" }, false, ["sign", "verify"]
  );
}

export async function signJWT(uid: string): Promise<string> {
  const enc = new TextEncoder();
  const header = toBase64url(enc.encode(JSON.stringify({ alg: "HS256", typ: "JWT" })));
  const payload = toBase64url(enc.encode(JSON.stringify({ uid, exp: Math.floor(Date.now() / 1000) + EXPIRES_IN })));
  const message = `${header}.${payload}`;
  const key = await getKey(process.env.JWT_SECRET!);
  const sig = await crypto.subtle.sign("HMAC", key, enc.encode(message));
  return `${message}.${toBase64url(sig)}`;
}

export async function verifyJWT(token: string): Promise<{ uid: string; exp: number } | null> {
  try {
    const parts = token.split(".");
    if (parts.length !== 3) return null;
    const [headerB64, payloadB64, sigB64] = parts;
    const key = await getKey(process.env.JWT_SECRET!);
    const valid = await crypto.subtle.verify("HMAC", key, fromBase64url(sigB64), new TextEncoder().encode(`${headerB64}.${payloadB64}`));
    if (!valid) return null;
    const payload = JSON.parse(new TextDecoder().decode(fromBase64url(payloadB64)));
    if (payload.exp < Math.floor(Date.now() / 1000)) return null;
    return payload;
  } catch { return null; }
}

// API Route 内で使うヘルパー
export async function getAuthUser(request: Request) {
  const cookieHeader = request.headers.get("cookie") ?? "";
  const match = cookieHeader.match(new RegExp(`(?:^|;\\s*)${COOKIE_NAME}=([^;]+)`));
  if (!match) return null;
  return verifyJWT(match[1]);
}
```

### 4-3. ログイン API Route

```typescript
// src/app/api/auth/login/route.ts
import { getCloudflareContext } from "@opennextjs/cloudflare";
import { verifyPassword } from "@/lib/password";
import { signJWT, COOKIE_NAME, EXPIRES_IN } from "@/lib/auth";

export async function POST(request: NextRequest) {
  const { email, password } = await request.json();
  const { env } = await getCloudflareContext({ async: true });

  const user = await env.DB
    .prepare("SELECT uid, name, email, password_hash FROM users WHERE email = ?")
    .bind(email).first();

  // タイミング攻撃対策：ユーザーが存在しない場合もハッシュ検証を実行
  const dummyHash = "00000000000000000000000000000000:0000000000000000000000000000000000000000000000000000000000000000";
  const ok = await verifyPassword(password, user?.password_hash ?? dummyHash);
  if (!user || !ok) return NextResponse.json({ error: "認証失敗" }, { status: 401 });

  const token = await signJWT(user.uid);
  const response = NextResponse.json({ uid: user.uid, name: user.name, email: user.email });
  response.cookies.set(COOKIE_NAME, token, {
    httpOnly: true,
    secure: process.env.NODE_ENV === "production",
    sameSite: "lax",
    path: "/",
    maxAge: EXPIRES_IN,
  });
  return response;
}
```

### 4-4. AuthContext（クライアントサイド状態管理）

```typescript
// src/context/AuthContext.tsx
"use client";
// ポイント：ログイン後は router.refresh() だけでは user が更新されない
// refreshUser()（= /api/auth/me を再取得）を必ず呼んでから router.push("/") すること

export function AuthProvider({ children }) {
  const [user, setUser] = useState(null);
  const [loading, setLoading] = useState(true);

  const fetchMe = async () => {
    const res = await fetch("/api/auth/me");
    if (!res.ok) { setUser(null); return; }
    const data = await res.json();
    setUser({ uid: data.uid, name: data.name, email: data.email });
  };

  useEffect(() => { fetchMe().finally(() => setLoading(false)); }, []);

  // ログイン成功後のページ側での使い方：
  // await refreshUser();
  // router.push("/");
  return <AuthContext.Provider value={{ user, loading, logout, refreshUser: fetchMe }}>{children}</AuthContext.Provider>;
}
```

---

## 5. データベース層（D1 + SQLite）

### 5-1. D1 へのアクセスパターン

**API Route 内での D1 アクセス**（必ずこのパターンを使う）:

```typescript
import { getCloudflareContext } from "@opennextjs/cloudflare";

// API Route または Server Action 内で
const { env } = await getCloudflareContext({ async: true });
const db = env.DB;

// クエリ実行
const result = await db.prepare("SELECT * FROM users WHERE uid = ?").bind(uid).first();
const { results } = await db.prepare("SELECT * FROM items WHERE home_id = ?").bind(homeId).all();
await db.prepare("INSERT INTO items (id, name) VALUES (?, ?)").bind(id, name).run();

// バッチ処理（トランザクション的に複数クエリ実行）
await db.batch([
  db.prepare("INSERT INTO home_members ...").bind(...),
  db.prepare("UPDATE users SET home_id = ? WHERE uid = ?").bind(homeId, uid),
]);
```

> **注意**: `getCloudflareContext({ async: true })` の `async: true` は必須。
> これがないとローカル開発 (`next dev`) では D1/KV にアクセスできない。
> ただし `next dev` では D1 は使えない（wrangler dev のみ）。

### 5-2. D1 データアクセス層（db.ts）のパターン

```typescript
// src/lib/db.ts
// D1Database 型は @cloudflare/workers-types が提供

export async function getItems(db: D1Database, homeId: string): Promise<Item[]> {
  const { results } = await db
    .prepare("SELECT * FROM items WHERE home_id = ? ORDER BY sort_order ASC")
    .bind(homeId)
    .all<Item>();
  return results;
}

// 動的 UPDATE パターン（変更フィールドのみ更新）
export async function updateItem(db: D1Database, id: string, homeId: string, data: Partial<Item>) {
  const now = new Date().toISOString();
  const sets: string[] = ["updated_at = ?"];
  const values: (string | number | null)[] = [now];

  for (const [key, val] of Object.entries(data)) {
    if (val !== undefined) { sets.push(`${key} = ?`); values.push(val); }
  }
  values.push(id, homeId);
  await db.prepare(`UPDATE items SET ${sets.join(", ")} WHERE id = ? AND home_id = ?`)
    .bind(...values).run();
}
```

### 5-3. SQLite 特有の注意事項

- **`ORDER` は予約語**　→ カラム名に使えない。`sort_order` 等を使うこと
- **日時は TEXT で保存**　→ `new Date().toISOString()` で ISO8601 形式にする
- **`PRAGMA foreign_keys = ON`**　→ 接続ごとに設定が必要。D1 はデフォルト OFF
- **UUID はアプリ側で生成**　→ `crypto.randomUUID()`
- **VIEW は D1 でサポート**　→ フィルタ済みデータのビューは別テーブル不要で VIEW で実装できる

### 5-4. スキーマ設計の注意点（NoSQL / PostgreSQL → D1）

**Firestore（ドキュメントDB）から D1 に移行する場合**

| Firestore | D1/SQLite | 注意点 |
|-----------|----------|--------|
| `onSnapshot()` リアルタイム | REST API + useState | リアルタイムは KV でポーリングまたは諦める |
| `where("field", "==", value)` | `WHERE field = ?` | プリペアドステートメントで SQL インジェクション防止 |
| サブコレクション | 中間テーブル or `home_id` FK | 正規化設計が必要 |
| 循環参照（users ↔ homes） | FK 制約なし + 非正規化キャッシュ | 例：`users.home_id` を非正規化 |
| `Timestamp` | `TEXT`（ISO8601）| SQLite に DateTime 型なし |

**Neon / Supabase（PostgreSQL）から D1 に移行する場合**

| PostgreSQL | D1/SQLite | 注意点 |
|-----------|----------|--------|
| `SERIAL` / `BIGSERIAL` | `INTEGER PRIMARY KEY AUTOINCREMENT` or UUID | |
| `BOOLEAN` | `INTEGER`（0/1） | SQLite に BOOLEAN 型なし |
| `JSON` / `JSONB` | `TEXT`（JSON.stringify で保存） | |
| `NOW()` | `datetime('now')` | |
| `RETURNING *` | `.run()` 後に SELECT で取得 | D1 の `.run()` は結果行を返さない |
| スキーマ（名前空間） | なし（テーブル名で区別） | SQLite はスキーマ非対応 |
| `enum` 型 | `TEXT` + `CHECK` 制約 | `CHECK (role IN ('owner', 'shared'))` |

---

## 6. API Route のパターン

### 標準パターン（認証 + D1 アクセス）

```typescript
// src/app/api/[resource]/route.ts
import { NextRequest, NextResponse } from "next/server";
import { getCloudflareContext } from "@opennextjs/cloudflare";
import { getAuthUser } from "@/lib/auth";

export async function GET(request: NextRequest) {
  try {
    // 1. 認証チェック
    const payload = await getAuthUser(request);
    if (!payload) return NextResponse.json({ error: "Unauthorized" }, { status: 401 });

    // 2. D1 取得
    const { env } = await getCloudflareContext({ async: true });

    // 3. homeId 解決（ユーザーが所属するホームを取得）
    const homeId = await getUserHomeId(env.DB, payload.uid);
    if (!homeId) return NextResponse.json({ error: "Not Found" }, { status: 403 });

    // 4. データ取得
    const data = await getData(env.DB, homeId);
    return NextResponse.json(data);
  } catch (err) {
    console.error(err);
    return NextResponse.json({ error: "Internal Server Error" }, { status: 500 });
  }
}
```

### 動的ルート（[id]）

```typescript
// src/app/api/items/[id]/route.ts
export async function PUT(request: NextRequest, { params }: { params: Promise<{ id: string }> }) {
  const { id } = await params;  // Next.js 15 では params が Promise
  // ...
}
```

---

## 7. Middleware のパターン

```typescript
// src/middleware.ts
import { NextRequest, NextResponse } from "next/server";
import { verifyJWT, COOKIE_NAME } from "./lib/auth";

const PUBLIC_PATHS = ["/login", "/register"];

export async function middleware(request: NextRequest) {
  const { pathname } = request.nextUrl;

  if (PUBLIC_PATHS.some((p) => pathname.startsWith(p))) return NextResponse.next();
  if (pathname.startsWith("/api/auth")) return NextResponse.next();  // 認証 API はスルー

  const token = request.cookies.get(COOKIE_NAME)?.value;
  if (!token) {
    if (pathname.startsWith("/api/")) return NextResponse.json({ error: "Unauthorized" }, { status: 401 });
    return NextResponse.redirect(new URL("/login", request.url));
  }

  const payload = await verifyJWT(token);
  if (!payload) {
    if (pathname.startsWith("/api/")) return NextResponse.json({ error: "Unauthorized" }, { status: 401 });
    const res = NextResponse.redirect(new URL("/login", request.url));
    res.cookies.delete(COOKIE_NAME);  // 無効なトークンは削除
    return res;
  }

  return NextResponse.next();
}

export const config = {
  matcher: [
    // 静的ファイル・manifest・SW を除く全パス
    "/((?!_next/static|_next/image|favicon.ico|icons|manifest.json|sw.js).*)",
  ],
};
```

---

## 8. 環境変数の管理

### ローカル開発（next dev）

`.env.local` に記載:

```
JWT_SECRET=your-secret-here
```

### ローカル Cloudflare 開発（wrangler dev）

`.dev.vars` に記載（`.gitignore` に追加すること）:

```
JWT_SECRET=your-secret-here
```

> **重要**: `.dev.vars` がないと `wrangler dev` でログイン後も「Unauthorized」になる。
> `next dev` と `wrangler dev` は別々の環境変数ファイルを参照する。

### 本番（Cloudflare Workers）

```bash
# シークレットを Cloudflare にアップロード
npx wrangler secret put JWT_SECRET
```

または `wrangler deploy` 実行時に `.dev.vars` の内容が自動アップロードされる（バージョンによる）。

> **注意**: Cloudflare ダッシュボードで手動変更すると `.dev.vars` と不一致になる。
> 変更は必ず `.dev.vars` を書き換えて `wrangler deploy` で再デプロイすること。

---

## 9. ビルド・デプロイ手順

```bash
# 型チェック・ビルド確認
npm run build

# Cloudflare 向けビルド（.open-next/ に出力）
npm run cf:build

# ローカルで Cloudflare 環境を確認（D1/KV 使用可）
npm run preview

# 本番デプロイ
npm run deploy

# 型定義の再生成（wrangler.toml 変更後）
npm run cf-typegen
```

### next dev vs wrangler dev の違い

| | `npm run dev` | `npm run preview` |
|--|---------------|-------------------|
| D1 アクセス | 不可 | 可（ローカルSQLiteファイル） |
| KV アクセス | 不可 | 可 |
| 環境変数 | `.env.local` | `.dev.vars` |
| HMR | 高速 | 遅い（ビルドが必要） |
| 用途 | UI 開発 | Cloudflare 機能の確認 |

---

## 10. PWA 対応

`next-pwa` は Cloudflare Workers で動かないため、手書き Service Worker を使う。

### manifest.json（public/manifest.json）

```json
{
  "name": "アプリ名",
  "short_name": "短縮名",
  "start_url": "/",
  "display": "standalone",
  "background_color": "#ffffff",
  "theme_color": "#4f46e5",
  "icons": [
    { "src": "/icons/icon-192.png", "sizes": "192x192", "type": "image/png" },
    { "src": "/icons/icon-512.png", "sizes": "512x512", "type": "image/png" }
  ]
}
```

### Service Worker（public/sw.js）

```javascript
const CACHE_NAME = 'app-v1';

self.addEventListener('install', (event) => {
  event.waitUntil(caches.open(CACHE_NAME).then((cache) => cache.addAll(['/manifest.json'])));
  self.skipWaiting();
});

self.addEventListener('activate', (event) => {
  event.waitUntil(caches.keys().then((keys) =>
    Promise.all(keys.filter((k) => k !== CACHE_NAME).map((k) => caches.delete(k)))
  ));
  self.clients.claim();
});

self.addEventListener('fetch', (event) => {
  const { request } = event;
  const url = new URL(request.url);
  if (request.method !== 'GET' || url.origin !== self.location.origin) return;

  // API はキャッシュしない（常にネットワーク）
  if (url.pathname.startsWith('/api/')) return;

  // 静的アセットはキャッシュファースト
  if (url.pathname.startsWith('/_next/static/') || url.pathname.startsWith('/icons/')) {
    event.respondWith(caches.match(request).then((cached) => cached ?? fetch(request).then((res) => {
      caches.open(CACHE_NAME).then((cache) => cache.put(request, res.clone()));
      return res;
    })));
    return;
  }

  // ページはネットワークファースト
  event.respondWith(fetch(request).then((res) => {
    caches.open(CACHE_NAME).then((cache) => cache.put(request, res.clone()));
    return res;
  }).catch(() => caches.match(request)));
});
```

### SW 登録コンポーネント（src/components/SwRegister.tsx）

```typescript
"use client";
import { useEffect } from "react";

export default function SwRegister() {
  useEffect(() => {
    if ("serviceWorker" in navigator) navigator.serviceWorker.register("/sw.js");
  }, []);
  return null;
}
// layout.tsx の <body> 内に <SwRegister /> を追加
```

### middleware の matcher から除外

```typescript
"/((?!_next/static|_next/image|favicon.ico|icons|manifest.json|sw.js).*)"
```

---

## 11. ハマりポイントと対処法

### (1) `build` に `@opennextjs/cloudflare build` を含めると無限ループ

**原因**: `@opennextjs/cloudflare build` が内部で `next build` を呼ぶため。
**対処**: `npm run build`（next build のみ）と `npm run cf:build`（cloudflare ビルド）を分離する。

### (2) wrangler dev でログイン後も「Unauthorized」

**原因**: `.dev.vars` ファイルがない、または JWT_SECRET が設定されていない。
**対処**: プロジェクトルートに `.dev.vars` を作成し `JWT_SECRET=xxx` を記載。

### (3) ログイン後に AuthContext の user が更新されない

**原因**: `router.refresh()` は Server Component のキャッシュをクリアするが、AuthContext（クライアントサイド state）は更新されない。
**対処**: ログイン成功後は必ず `await refreshUser()` を呼んでから `router.push("/")` する。

```typescript
// ログインページのハンドラ
const res = await fetch("/api/auth/login", { method: "POST", body: JSON.stringify({ email, password }) });
if (res.ok) {
  await refreshUser();  // ← これが必要
  router.push("/");
}
```

### (4) Next.js 15 の動的ルートで params が Promise

**原因**: Next.js 15 から `params` が非同期になった。
**対処**: `const { id } = await params;` と await する。

```typescript
export async function GET(req: NextRequest, { params }: { params: Promise<{ id: string }> }) {
  const { id } = await params;
```

### (5) SQLite の ORDER 予約語

**原因**: `ORDER` はSQLの予約語。
**対処**: カラム名は `sort_order` にする。

### (6) D1 で FOREIGN KEY が効かない

**原因**: SQLite は `PRAGMA foreign_keys = ON` を接続ごとに設定しないと FK 制約が無効。
**対処**: 重要なデータ整合性はアプリ側で担保する（または各 API Route で PRAGMA を実行）。

### (7) `getCloudflareContext` の async オプション

**必須**: `await getCloudflareContext({ async: true })` と書く。
`async: true` を省略すると `next dev` 環境でエラーになる場合がある。

### (8) PWA を更新したらスマホで古いバージョンが残る

**原因**: Service Worker のキャッシュが残っている。
**対処**: `CACHE_NAME` のバージョン番号を上げる（例: `app-v1` → `app-v2`）。
ドメインを変えた場合はスマホのホーム画面アイコンを削除して再追加が必要。

### (9) Supabase Auth / Firebase Auth の Cookie が HttpOnly でない場合

**原因**: クライアントサイドで JWT を管理している場合、middleware から読めない。
**対処**: ログイン時に自前の HttpOnly Cookie を発行する中間層を作る（`/api/auth/callback` 等）。

---

## 12. 既存認証サービスの置き換えマッピング

### Firebase Auth → 自前 JWT

| Firebase Auth | Cloudflare 実装 |
|--------------|----------------|
| `signInWithEmailAndPassword()` | `POST /api/auth/login` → HttpOnly Cookie |
| `createUserWithEmailAndPassword()` | `POST /api/auth/register` → PBKDF2 ハッシュ |
| `signOut()` | `POST /api/auth/logout` → Cookie 削除 |
| `onAuthStateChanged()` | `useEffect(() => fetch("/api/auth/me"), [])` |
| `auth.currentUser` | AuthContext の `user` state |
| Firebase ID Token | 自前 JWT（HMAC-SHA256） |

### Supabase Auth → 自前 JWT

| Supabase Auth | Cloudflare 実装 |
|--------------|----------------|
| `supabase.auth.signInWithPassword()` | `POST /api/auth/login` |
| `supabase.auth.signUp()` | `POST /api/auth/register` |
| `supabase.auth.signOut()` | `POST /api/auth/logout` |
| `supabase.auth.getUser()` | `GET /api/auth/me` |
| Supabase JWT (access_token) | 自前 JWT + HttpOnly Cookie |
| `createServerClient()` の Cookie 管理 | `getAuthUser(request)` で Cookie から JWT 検証 |

### NextAuth / Auth.js → 自前 JWT

| NextAuth | Cloudflare 実装 |
|---------|----------------|
| `getServerSession()` | `getAuthUser(request)` |
| `useSession()` | `useAuth()` カスタムフック |
| NextAuth の JWT callback | 自前 `signJWT()` / `verifyJWT()` |
| `[...nextauth]/route.ts` | `/api/auth/login`, `/api/auth/logout`, `/api/auth/me` |

### Neon（PostgreSQL）→ D1（SQLite）

| Neon/PostgreSQL | D1/SQLite |
|----------------|----------|
| `@neondatabase/serverless` | `getCloudflareContext().env.DB` |
| `neon(connectionString)` | D1Database（バインディング） |
| `sql\`SELECT ...\`` | `db.prepare("SELECT ...").bind(...).all()` |
| `SERIAL` / `BIGSERIAL` | `INTEGER PRIMARY KEY AUTOINCREMENT` or UUID |
| `NOW()` | `datetime('now')` |
| `BOOLEAN` | `INTEGER (0/1)` |
| `JSON` 型 | `TEXT`（JSON.stringify で保存） |
| 接続文字列 | なし（バインディングで直接アクセス） |

---

## まとめ：移行チェックリスト

- [ ] `wrangler.toml` に D1/KV バインディングを設定
- [ ] `src/env.d.ts` に `CloudflareEnv` 型を定義
- [ ] `bcrypt` → PBKDF2 に置き換え
- [ ] `jsonwebtoken` → Web Crypto API（HMAC-SHA256）に置き換え
- [ ] DB クライアント（Prisma/Drizzle 等） → D1 直接クエリ or Cloudflare 対応 ORM に置き換え
- [ ] 認証サービス（Firebase/Supabase Auth） → 自前 JWT + HttpOnly Cookie に置き換え
- [ ] `middleware.ts` を Edge Runtime 対応（Web Crypto のみ）に書き直し
- [ ] `next-pwa` → 手書き Service Worker に置き換え
- [ ] `.env.local` と `.dev.vars` の両方に環境変数を設定
- [ ] `build` と `cf:build` スクリプトを分離
- [ ] ローカル D1 にスキーマ適用（`--local`）
- [ ] `wrangler dev` で全機能の動作確認
- [ ] 本番 D1 にスキーマ適用（`--remote`）
- [ ] `wrangler deploy` で本番デプロイ
