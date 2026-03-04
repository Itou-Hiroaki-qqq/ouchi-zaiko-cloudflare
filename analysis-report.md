# ouchi-zaiko-next 分析レポート

> 分析日: 2026-03-04
> 対象: `C:\Users\itonl\Desktop\01_Frontend\ouchi-zaiko-next`
> 目的: Cloudflare Pages + Workers への移行計画

---

## 1. ディレクトリ構成

```
ouchi-zaiko-next/
├── src/
│   ├── app/                          # Next.js App Router
│   │   ├── layout.tsx                # ルートレイアウト（AuthProvider + DrawerLayout）
│   │   ├── page.tsx                  # ホーム（ジャンル別在庫一覧）
│   │   ├── login/page.tsx            # ログインページ
│   │   ├── register/page.tsx         # 新規登録ページ
│   │   ├── next/page.tsx             # 次回購入リスト
│   │   ├── genres/
│   │   │   ├── page.tsx              # ジャンル管理
│   │   │   └── [id]/edit/page.tsx    # ジャンル編集
│   │   ├── items/[id]/page.tsx       # アイテム詳細・編集
│   │   └── sharing/page.tsx          # 共有設定
│   ├── components/
│   │   ├── AuthRequired.tsx          # 未認証時のフォールバック
│   │   ├── DrawerLayout.tsx          # ドロワーメニューレイアウト
│   │   ├── Header.tsx                # ヘッダー
│   │   └── Footer.tsx                # フッター
│   ├── context/
│   │   └── AuthContext.tsx           # Firebase Auth コンテキスト
│   ├── hooks/
│   │   ├── useGenres.ts              # ジャンル取得（リアルタイム）
│   │   ├── useItems.ts               # アイテム取得（ジャンル別）
│   │   ├── useItem.ts                # アイテム単体取得
│   │   ├── useNextItems.ts           # 購入予定アイテム取得
│   │   └── useSharedUsers.ts         # 共有メンバー取得
│   ├── lib/
│   │   ├── firebase.ts               # Firebase 初期化
│   │   └── authCookies.ts            # Auth トークン → Cookie 同期
│   └── types/
│       └── firestore.ts              # Firestore データ型定義
├── public/
│   ├── manifest.json                 # PWA マニフェスト
│   ├── icons/
│   │   ├── icon-192.png
│   │   └── icon-512.png
│   └── sw.js                         # Service Worker
├── middleware.ts                     # 認証チェックミドルウェア
├── next.config.ts                    # Next.js + next-pwa 設定
├── package.json
└── tsconfig.json
```

---

## 2. Next.js ページ・ルート一覧

| ルート | ファイル | 概要 | 認証 |
|--------|---------|------|------|
| `/` | `src/app/page.tsx` | ジャンル別在庫一覧、数量増減、アイテム追加 | 必要 |
| `/login` | `src/app/login/page.tsx` | メール/パスワードでログイン | 不要 |
| `/register` | `src/app/register/page.tsx` | 新規登録（ユーザー + home + member 作成） | 不要 |
| `/next` | `src/app/next/page.tsx` | purchaseCount > 0 のアイテム一覧 | 必要 |
| `/genres` | `src/app/genres/page.tsx` | ジャンル追加・編集・削除 | 必要 |
| `/genres/[id]/edit` | `src/app/genres/[id]/edit/page.tsx` | ジャンル名編集 | 必要 |
| `/items/[id]` | `src/app/items/[id]/page.tsx` | アイテム詳細設定・削除 | 必要 |
| `/sharing` | `src/app/sharing/page.tsx` | オーナー: メンバー管理 / 共有: オーナー確認 | 必要 |

**ミドルウェア（`middleware.ts`）:**
- パブリックパス: `/login`, `/register`, `/favicon.ico`, `/_next/*`, `/icons/*`
- それ以外: `authToken` Cookie が存在しない場合 `/login` にリダイレクト

---

## 3. Firebase Auth の使用箇所

### 初期化（`src/lib/firebase.ts`）

```typescript
import { initializeApp, getApps } from "firebase/app";
import { getAuth } from "firebase/auth";
import { getFirestore } from "firebase/firestore";

const app = getApps().length ? getApps()[0] : initializeApp(firebaseConfig);
export const auth = getAuth(app);
export const db = getFirestore(app);
```

### 使用している Auth 関数

| 関数 | 使用箇所 | 用途 |
|------|---------|------|
| `signInWithEmailAndPassword` | `src/app/login/page.tsx` | ログイン |
| `createUserWithEmailAndPassword` | `src/app/register/page.tsx` | 新規登録 |
| `updateProfile` | `src/app/register/page.tsx` | displayName 設定 |
| `onAuthStateChanged` | `src/context/AuthContext.tsx` | 認証状態監視 |
| `onIdTokenChanged` | `src/lib/authCookies.ts` | トークン更新監視 |
| `signOut` | `src/context/AuthContext.tsx`, `src/components/Header.tsx` | ログアウト |
| `setPersistence` / `indexedDBLocalPersistence` | `src/context/AuthContext.tsx` | セッション永続化 |

### セッション管理の仕組み

```
Firebase Auth (IndexedDB永続化)
    │
    ↓ onIdTokenChanged
authCookies.ts
    │ user.getIdToken() → Cookie.set("authToken")
    ↓
middleware.ts
    │ request.cookies.get("authToken") の存在チェック
    ↓
保護ルートへのアクセス許可 or /login リダイレクト
```

**注意:** ミドルウェアは Cookie の存在チェックのみ。トークンの検証（署名確認）はしていない。

### AuthContext の提供値

```typescript
interface AuthContextType {
    user: User | null;       // Firebase User オブジェクト
    loading: boolean;        // 認証状態ロード中フラグ
    homeId: string | null;   // users/{uid}.homeId から取得
    logout: () => Promise<void>;
    refreshHomeId: () => Promise<void>;  // 共有設定変更後に再取得
}
```

---

## 4. Firestore の使用箇所

### コレクション構成

```
firestore/
├── users/{uid}
│   ├── uid: string
│   ├── name: string
│   ├── email: string
│   ├── homeId: string | null
│   └── createdAt: Timestamp
│
└── homes/{homeId}
    ├── ownerId: string
    ├── ownerName: string
    ├── ownerEmail: string
    ├── createdAt: Timestamp
    │
    ├── genres/{genreId}
    │   ├── id: string
    │   ├── name: string
    │   ├── order: number
    │   └── createdAt: Timestamp
    │
    ├── items/{itemId}
    │   ├── id: string
    │   ├── name: string
    │   ├── genreId: string          ← genres への参照（外部キー）
    │   ├── quantity: number         ← 現在の在庫数
    │   ├── standardQuantity: number ← 目標在庫数（任意）
    │   ├── memo: string             ← メモ（任意）
    │   ├── purchaseCount: number    ← 次回購入予定数
    │   ├── totalPurchased: number   ← 累計購入数
    │   ├── order: number
    │   └── createdAt / updatedAt: Timestamp
    │
    └── members/{uid}
        ├── role: "owner" | "shared"
        ├── joinedAt: Timestamp
        ├── name: string
        └── email: string
```

### クエリパターン

| 操作 | クエリ | ファイル |
|------|-------|---------|
| ジャンル一覧取得 | `collection("homes", homeId, "genres") + orderBy("order")` + `onSnapshot` | `useGenres.ts` |
| ジャンル別アイテム取得 | `where("genreId", "==", genreId) + orderBy("order")` + `onSnapshot` | `useItems.ts` |
| アイテム単体取得 | `doc("homes", homeId, "items", itemId)` + `onSnapshot` | `useItem.ts` |
| 購入予定アイテム取得 | `where("purchaseCount", ">", 0) + orderBy("purchaseCount", "desc")` | `useNextItems.ts` |
| 共有メンバー取得 | `collection("homes", homeId, "members")` + `onSnapshot` | `useSharedUsers.ts` |
| ユーザー検索（メール） | `collection("users") + where("email", "==", email)` | `sharing/page.tsx` |
| アイテム追加 | `addDoc(collection("homes", homeId, "items"), {...})` | `page.tsx` |
| 数量更新 | `updateDoc(doc(...), { quantity, updatedAt })` | `page.tsx` |
| ジャンル削除 | 関連アイテムを全削除後 → ジャンルを削除 | `genres/page.tsx` |
| 共有ユーザー追加 | `users/{uid}` 更新 + `homes/{homeId}/members/{uid}` セット | `sharing/page.tsx` |

**全フックが `onSnapshot()` を使用** → リアルタイムリスナー

---

## 5. カスタムフック（hooks/）

| フック | ファイル | パラメータ | 戻り値 |
|--------|---------|-----------|-------|
| `useGenres` | `useGenres.ts` | `homeId: string \| null` | `{ genres: Genre[], loading: boolean }` |
| `useItems` | `useItems.ts` | `homeId, genreId: string \| null` | `{ items: Item[], loading: boolean }` |
| `useItem` | `useItem.ts` | `homeId, itemId: string \| null` | `{ item: Item \| null, loading: boolean }` |
| `useNextItems` | `useNextItems.ts` | `homeId: string \| null` | `{ items: Item[], loading: boolean }` |
| `useSharedUsers` | `useSharedUsers.ts` | `homeId, currentUid: string \| null` | `{ sharedUsers: SharedUser[], loading: boolean }` |

**共通パターン:**
- 全フックで `onSnapshot()` によるリアルタイム更新
- `homeId` が null の場合は空配列を返してリターン
- `useEffect` のクリーンアップで `unsubscribe()` を呼び出し

---

## 6. Context（context/）

### `AuthContext.tsx`

- `AuthProvider`: ルートレイアウト（`src/app/layout.tsx`）で全体をラップ
- `useAuth()`: 各コンポーネントから呼び出す

**初期化処理:**
1. `setPersistence(auth, indexedDBLocalPersistence)` で永続化設定
2. `setupAuthCookieListener()` でトークン → Cookie 同期を開始
3. `onAuthStateChanged()` で認証状態を監視
4. ログイン済みの場合: `users/{uid}` から `homeId` を取得（最大5回リトライ）
5. 未ログインの場合: `user`, `homeId` を null にリセット

---

## 7. 環境変数一覧

| 変数名 | 参照ファイル | 必須 |
|--------|------------|------|
| `NEXT_PUBLIC_FIREBASE_API_KEY` | `src/lib/firebase.ts` | ✅ |
| `NEXT_PUBLIC_FIREBASE_AUTH_DOMAIN` | `src/lib/firebase.ts` | ✅ |
| `NEXT_PUBLIC_FIREBASE_PROJECT_ID` | `src/lib/firebase.ts` | ✅ |
| `NEXT_PUBLIC_FIREBASE_STORAGE_BUCKET` | `src/lib/firebase.ts` | ✅ |
| `NEXT_PUBLIC_FIREBASE_MESSAGING_SENDER_ID` | `src/lib/firebase.ts` | ✅ |
| `NEXT_PUBLIC_FIREBASE_APP_ID` | `src/lib/firebase.ts` | ✅ |
| `NODE_ENV` | `src/lib/authCookies.ts` | Node.js 標準 |

**全変数が `NEXT_PUBLIC_` プレフィックス** → クライアントサイドで直接参照（サーバーサイドシークレットなし）

---

## 8. next-pwa の設定内容

### `next.config.ts`

```typescript
import withPWA from "next-pwa";

export default withPWA({
  dest: "public",      // Service Worker の出力先
  register: true,      // SW を自動登録
  skipWaiting: true,   // 新しい SW を即時アクティベート
})(nextConfig);
```

### `public/manifest.json`

```json
{
  "name": "おうちで在庫くん",
  "short_name": "在庫くん",
  "start_url": "/",
  "display": "standalone",
  "background_color": "#ffffff",
  "theme_color": "#ffffff",
  "icons": [
    { "src": "/icons/icon-192.png", "sizes": "192x192" },
    { "src": "/icons/icon-512.png", "sizes": "512x512" }
  ]
}
```

**特記事項:** `next-pwa` がビルド時に `public/sw.js` と `public/workbox-*.js` を生成する。

---

## 9. Cloudflare 移行時に問題になりそうな箇所

### 🔴 重大な問題

#### 1. `next-pwa` の非互換

- `next-pwa@5.6.0` は Webpack ベースで動作し、**Cloudflare Pages の Next.js ビルド（`@cloudflare/next-on-pages`）とは非互換**。
- Cloudflare 環境では `next-pwa` は動作しない。
- **対策:** `next-pwa` を削除し、Service Worker を手動実装するか `Serwist`（`next-pwa` の後継）を使用する。ただし Cloudflare での動作は要検証。

#### 2. `middleware.ts` の Edge Runtime 制約

- 現在の `middleware.ts` は Cookie の存在チェックのみで動作している。
- Cloudflare Pages では `middleware.ts` は **Edge Runtime** で動作する。
- `firebase/auth` などの Node.js 依存ライブラリはミドルウェアで使えない（現在も使っていないため問題は限定的）。
- **対策:** 現状の実装（Cookie 存在チェックのみ）ならそのまま動作可能性あり。ただしセキュリティ的にトークン検証も検討。

#### 3. `onSnapshot()` リアルタイムリスナーの挙動

- Cloudflare Pages は SSR/Edge Function を使う場合、**サーバーサイドで WebSocket / Firestore リアルタイム接続を持つことができない**。
- 現在のフックは全てクライアントサイドで `onSnapshot()` を呼んでいるため、**クライアント専用コンポーネントとして動作する限り問題なし**。
- `"use client"` ディレクティブが各コンポーネント・フックに適用されているか確認が必要。

### 🟡 注意が必要な問題

#### 4. Firebase Auth の `indexedDBLocalPersistence`

- IndexedDB はブラウザ API のため、クライアントサイドのみで動作。
- Cloudflare Workers の Edge Runtime では使用不可。
- `AuthContext.tsx` の初期化コードはクライアントコンポーネント内で実行されているか確認が必要。

#### 5. `js-cookie` のサーバーサイド使用

- `authCookies.ts` で `js-cookie` を使用している。
- `js-cookie` はブラウザ専用 API。サーバーサイドで実行されるとエラーになる。
- **対策:** `"use client"` 境界内でのみ呼ばれていることを確認。

#### 6. `next-pwa` が生成する `sw.js` のルーティング競合

- `next-pwa` は `public/sw.js` を生成する。
- Cloudflare Pages では `public/sw.js` が静的ファイルとして配信されるが、`next-pwa` のビルドステップ自体が実行されない場合、Service Worker が古いままになる。

#### 7. `@cloudflare/next-on-pages` のバージョン制約

- `next.config.ts` で `turbopack` 設定と `webpack` 設定が共存している。
- `@cloudflare/next-on-pages` は特定の Next.js バージョンのみサポート。
- Next.js 16.0.7 のサポート状況を要確認。

### 🟢 問題なさそうな箇所

- **Firebase SDK (クライアントサイド):** 全てクライアントで動作するため移行影響なし
- **Firestore クエリ:** クライアントサイドのみのため影響なし
- **Tailwind CSS / DaisyUI:** ビルド時処理のため影響なし
- **TypeScript:** 影響なし
- **環境変数:** `NEXT_PUBLIC_` プレフィックスのみで、Cloudflare Pages の環境変数設定に移行可能
- **ページ構造:** App Router を使用しており、Cloudflare Pages と互換性あり

---

## 10. 移行に向けた推奨アクション

### 優先度高

1. **`next-pwa` の置き換え**
   - `next-pwa` を削除
   - Serwist (`@serwist/next`) への移行を検討（Cloudflare 対応状況を確認）
   - または `public/sw.js` を手動で管理する静的 SW に切り替え

2. **全コンポーネントへの `"use client"` 確認**
   - Firebase / Firestore / IndexedDB を使うコンポーネントは全て `"use client"` が必要
   - `AuthContext.tsx`, 各フック, `authCookies.ts` が確実にクライアント側でのみ実行されるか検証

3. **`@cloudflare/next-on-pages` での動作検証**
   - `npx @cloudflare/next-on-pages` でビルドが通るか確認
   - `middleware.ts` が Edge Runtime で動作するか確認

### 優先度中

4. **環境変数の Cloudflare Pages への移行**
   - Cloudflare Dashboard の「Environment Variables」に `NEXT_PUBLIC_FIREBASE_*` を設定

5. **Service Worker の静的配信確認**
   - `public/sw.js` と `public/workbox-*.js` が正しく配信されるか確認

### 優先度低

6. **ミドルウェアのセキュリティ強化**
   - 現在は Cookie の存在チェックのみ
   - Firebase Admin SDK を使ったトークン検証は Edge Runtime では困難
   - Cloudflare Workers で検証する場合は代替手段（Firebase REST API）を検討

---

## 依存パッケージまとめ

```json
{
  "next": "^16.0.7",
  "react": "^19.2.1",
  "firebase": "^12.6.0",
  "next-pwa": "^5.6.0",      // ⚠️ 要置き換え
  "js-cookie": "^3.0.5",
  "daisyui": "^5.5.5",
  "tailwindcss": "^4"
}
```
