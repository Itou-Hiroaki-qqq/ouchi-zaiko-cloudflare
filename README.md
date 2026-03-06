# おうちで在庫くん (Cloudflare版)

おうちの在庫管理アプリ。Cloudflare Workers + D1 で動作します。

## 技術スタック

- **フレームワーク**: Next.js 15 (App Router)
- **デプロイ**: Cloudflare Workers (`@opennextjs/cloudflare` + wrangler v4)
- **DB**: Cloudflare D1 (SQLite)
- **KV**: Cloudflare KV
- **認証**: JWT自前実装（PBKDF2 + HMAC-SHA256）
- **スタイル**: Tailwind CSS v4 + DaisyUI 5

---

## 初回セットアップ

### 1. npm install

```bash
npm install
```

### 2. Cloudflare D1 データベースを作成

[Cloudflareダッシュボード](https://dash.cloudflare.com/) にログインして：

1. 左サイドバーから **Workers & Pages** → **D1 SQL Database** を選択
2. **Create database** ボタンをクリック
3. データベース名に `ouchi-zaiko-db` と入力して作成
4. 作成後に表示される **Database ID** をコピーしておく

または CLI で作成する場合：

```bash
npx wrangler d1 create ouchi-zaiko-db
```

出力に `database_id = "xxxx-xxxx-..."` が表示されます。

### 3. D1 にスキーマを適用

```bash
# ローカル（開発用）
npx wrangler d1 execute ouchi-zaiko-db --local --file=./db/schema.sql

# 本番（Cloudflare上）
npx wrangler d1 execute ouchi-zaiko-db --remote --file=./db/schema.sql
```

### 4. Cloudflare KV を作成

```bash
npx wrangler kv namespace create KV
```

出力例：
```
{ binding = "KV", id = "xxxx-xxxx-..." }
```

表示された `id` をコピーしておく。

### 5. wrangler.toml の ID を書き換える

`wrangler.toml` を開いて、プレースホルダーを実際の ID に置き換えます：

```toml
[[d1_databases]]
binding = "DB"
database_name = "ouchi-zaiko-db"
database_id = "ここにD1のDatabase IDを貼り付ける"

[[kv_namespaces]]
binding = "KV"
id = "ここにKVのidを貼り付ける"
```

### 6. Firebase の設定

`.env.local` を作成して Firebase の設定を記入します：

```bash
cp .env.local.example .env.local
```

`.env.local`:
```
NEXT_PUBLIC_FIREBASE_API_KEY=xxxx
NEXT_PUBLIC_FIREBASE_AUTH_DOMAIN=xxxx
NEXT_PUBLIC_FIREBASE_PROJECT_ID=xxxx
NEXT_PUBLIC_FIREBASE_STORAGE_BUCKET=xxxx
NEXT_PUBLIC_FIREBASE_MESSAGING_SENDER_ID=xxxx
NEXT_PUBLIC_FIREBASE_APP_ID=xxxx
```

---

## 開発コマンド

```bash
# 通常の Next.js 開発サーバー（Cloudflare バインディングなし）
npm run dev

# Cloudflare Workers ローカルプレビュー（D1/KV バインディングあり）
npm run preview

# 本番デプロイ
npm run deploy

# Cloudflare の型定義を再生成
npm run cf-typegen
```

---

## フォルダ構成

```
ouchi-zaiko-cloudflare/
├── db/
│   ├── schema.sql          # D1 スキーマ定義
│   └── schema-design.md    # スキーマ設計メモ
├── src/
│   ├── app/                # Next.js App Router
│   ├── components/         # 共通コンポーネント
│   ├── context/            # React Context (Auth等)
│   ├── hooks/              # カスタムフック
│   ├── lib/                # ユーティリティ
│   └── types/              # TypeScript型定義
├── wrangler.toml           # Cloudflare設定
└── next.config.ts          # Next.js設定
```
