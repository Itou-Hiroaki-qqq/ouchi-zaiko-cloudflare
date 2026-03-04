# D1 スキーマ設計ドキュメント

> 対象: Cloudflare D1 (SQLite)
> 移行元: Firestore（おうちで在庫くん）
> 作成日: 2026-03-04

---

## テーブル一覧

| テーブル名 | Firestore の対応 | 概要 |
|-----------|----------------|------|
| `homes` | `homes/{homeId}` | おうち（共有グループ）|
| `users` | `users/{uid}` | ユーザー情報 |
| `home_members` | `homes/{homeId}/members/{uid}` | ホームへの所属とロール |
| `genres` | `homes/{homeId}/genres/{genreId}` | ジャンル（カテゴリ） |
| `items` | `homes/{homeId}/items/{itemId}` | 在庫アイテム |
| `next_items` | ―（items のフィルタ VIEW） | 次回購入リスト |

---

## ER図

```
users ─────────────────────────────────┐
│ uid (PK)                              │
│ email (UNIQUE)                        │
│ name                                  │
│ home_id ──────────────── (cache)      │
└──────────────────────────────────────┘
         │                  │
         │ (user_id FK)     │ (owner_id / soft)
         ▼                  ▼
home_members          homes
│ home_id (PK,FK) ───► │ id (PK)
│ user_id (PK,FK)      │ owner_id
│ role                 │ owner_name
│ joined_at            │ created_at
└──────────────────────└──────┬──────┬
                               │      │
                      (home_id FK)   (home_id FK)
                               ▼      ▼
                           genres   items
                           │ id      │ id
                           │ name    │ genre_id ──► genres.id
                           │ order   │ quantity
                           └─────    │ purchase_count
                                     └──────────────

                    next_items (VIEW)
                    └─ items WHERE purchase_count > 0
                       JOIN genres
```

---

## 各テーブルの設計詳細

### `homes`

```sql
CREATE TABLE homes (
    id          TEXT PRIMARY KEY,   -- UUID
    owner_id    TEXT NOT NULL,
    owner_name  TEXT NOT NULL,
    owner_email TEXT NOT NULL,
    created_at  TEXT NOT NULL DEFAULT (datetime('now'))
);
```

**設計判断:**
- Firestore の `homeId` は自動生成の文字列 ID。D1 では UUID を TEXT として格納する。
- `owner_id` は `users.uid` を参照するが、FK 制約は付けない（後述の循環参照問題のため）。整合性は `home_members` テーブルで保証する。

---

### `users`

```sql
CREATE TABLE users (
    uid         TEXT PRIMARY KEY,   -- Firebase Auth UID
    name        TEXT NOT NULL,
    email       TEXT NOT NULL UNIQUE,
    home_id     TEXT,               -- 非正規化キャッシュ（FK なし）
    created_at  TEXT NOT NULL DEFAULT (datetime('now'))
);
```

**設計判断:**

- `uid` は Firebase Auth の UID をそのまま使用（移行コストを最小化）。
- `home_id` は **非正規化されたキャッシュフィールド**。正規の所属情報は `home_members` が保持する。
  - 存在理由: Firestore の `AuthContext.tsx` では `users/{uid}` を直接参照して `homeId` を取得していた。同じアクセスパターンを維持するため。
  - FK 制約なし: `users` と `homes` の循環参照を避けるため（ユーザー登録 → home 作成 → `users.home_id` 更新、の順序の問題）。アプリ側で整合性を管理する。

**`home_id` の更新タイミング:**
1. 新規登録時: home 作成後に `UPDATE users SET home_id = ? WHERE uid = ?`
2. 共有ユーザー追加時: `UPDATE users SET home_id = ? WHERE uid = ?`
3. 共有解除時: `UPDATE users SET home_id = NULL WHERE uid = ?`

---

### `home_members`

```sql
CREATE TABLE home_members (
    home_id     TEXT NOT NULL,
    user_id     TEXT NOT NULL,
    role        TEXT NOT NULL CHECK (role IN ('owner', 'shared')),
    name        TEXT NOT NULL DEFAULT '',
    email       TEXT NOT NULL DEFAULT '',
    joined_at   TEXT NOT NULL DEFAULT (datetime('now')),

    PRIMARY KEY (home_id, user_id),
    FOREIGN KEY (home_id) REFERENCES homes(id) ON DELETE CASCADE,
    FOREIGN KEY (user_id) REFERENCES users(uid) ON DELETE CASCADE
);
```

**設計判断:**
- Firestore では `homes/{homeId}/members/{uid}` サブコレクション。D1 では `(home_id, user_id)` の複合主キーを持つ独立テーブルに変換。
- `name`, `email` は `users` テーブルと重複するが、Firestore の元データ構造を踏襲する（共有ユーザーの表示名が登録後に変わっても招待時の情報を保持できる）。
- `role` は `CHECK` 制約で `'owner'` または `'shared'` のみ許可。

---

### `genres`

```sql
CREATE TABLE genres (
    id          TEXT    PRIMARY KEY,
    home_id     TEXT    NOT NULL,
    name        TEXT    NOT NULL,
    sort_order  INTEGER NOT NULL DEFAULT 0,
    created_at  TEXT    NOT NULL DEFAULT (datetime('now')),
    updated_at  TEXT,

    FOREIGN KEY (home_id) REFERENCES homes(id) ON DELETE CASCADE
);
```

**設計判断:**
- Firestore の `order` フィールドは SQLite の予約語と競合するため `sort_order` に変更。
- `home_id` への `ON DELETE CASCADE` により、ホーム削除時にジャンルも自動削除。

---

### `items`

```sql
CREATE TABLE items (
    id                TEXT    PRIMARY KEY,
    home_id           TEXT    NOT NULL,
    genre_id          TEXT    NOT NULL,
    name              TEXT    NOT NULL,
    quantity          INTEGER NOT NULL DEFAULT 0,
    standard_quantity INTEGER,                      -- NULL = 未設定
    memo              TEXT    NOT NULL DEFAULT '',
    purchase_count    INTEGER NOT NULL DEFAULT 0,
    total_purchased   INTEGER NOT NULL DEFAULT 0,
    sort_order        INTEGER NOT NULL DEFAULT 0,
    created_at        TEXT    NOT NULL DEFAULT (datetime('now')),
    updated_at        TEXT,

    FOREIGN KEY (home_id)  REFERENCES homes(id)  ON DELETE CASCADE,
    FOREIGN KEY (genre_id) REFERENCES genres(id) ON DELETE CASCADE
);
```

**設計判断:**
- `standard_quantity` は `NULL` で「未設定」を表現（Firestore のオプショナルフィールドと同等）。
- `genre_id` への `ON DELETE CASCADE`：ジャンル削除時にアイテムも削除（Firestore の実装 `genres/page.tsx` が手動で関連アイテムを削除していた処理をDBレベルで保証）。
- `home_id` は `genre_id` から間接的に辿れるが、直接 FK を持つことでホームの権限チェッククエリを簡略化できる。

---

### `next_items`（VIEW）

```sql
CREATE VIEW next_items AS
SELECT
    i.*,
    g.name AS genre_name
FROM items i
JOIN genres g ON i.genre_id = g.id
WHERE i.purchase_count > 0
ORDER BY i.purchase_count DESC;
```

**設計判断:**
- 要件では「コレクション」として記載されていたが、Firestore でも実態は `items` への条件付きクエリだった（`useNextItems.ts` の `where("purchaseCount", ">", 0)`）。
- 別テーブルにするとデータの二重管理が発生するため、VIEW で実装する。
- `genre_name` を JOIN で付加することで、フロントエンドの表示に対応（Firestore では `genreId` からジャンル名を別途取得していた）。
- **注意:** SQLite の VIEW は読み取り専用。更新操作は `items` テーブルに対して行う。

---

## インデックス設計

| インデックス名 | 対象 | 対応する Firestore クエリ |
|--------------|------|------------------------|
| `idx_users_email` | `users(email)` UNIQUE | `where("email", "==", email)` 共有ユーザー検索 |
| `idx_users_home_id` | `users(home_id)` | AuthContext での homeId 引き当て |
| `idx_homes_owner_id` | `homes(owner_id)` | オーナーのホーム検索 |
| `idx_home_members_home` | `home_members(home_id)` | `collection("homes", homeId, "members")` |
| `idx_home_members_user` | `home_members(user_id)` | ユーザーの所属ホーム検索 |
| `idx_genres_home_order` | `genres(home_id, sort_order)` | `orderBy("order")` ジャンル一覧 |
| `idx_items_genre_order` | `items(home_id, genre_id, sort_order)` | `where("genreId", "==") + orderBy("order")` |
| `idx_items_purchase` | `items(home_id, purchase_count)` | `where("purchaseCount", ">", 0)` |
| `idx_items_home_order` | `items(home_id, sort_order)` | ホーム内全アイテム取得 |

---

## Firestore → D1 型変換表

| Firestore 型 | D1 / SQLite 型 | 備考 |
|-------------|---------------|------|
| `string` | `TEXT` | |
| `number` | `INTEGER` | 小数が必要な場合は `REAL` |
| `boolean` | `INTEGER` | `0` = false, `1` = true |
| `Timestamp` | `TEXT` | ISO 8601 形式（`datetime('now')` で生成） |
| `null` / オプショナル | `NULL` | SQLite は NULL をサポート |
| ドキュメント ID | `TEXT` | UUID 文字列（アプリ側で `crypto.randomUUID()` 生成） |
| Firebase Auth UID | `TEXT` | そのまま PK として使用 |

---

## アプリ側で管理する整合性ルール

SQLite の FK と CASCADE では賄えない部分はアプリ側（Cloudflare Workers API）で処理する。

| 操作 | 必要なアプリ側処理 |
|------|-----------------|
| 新規ユーザー登録 | `users` INSERT → `homes` INSERT → `home_members` INSERT (role='owner') → `users.home_id` UPDATE |
| 共有ユーザー追加 | `home_members` INSERT (role='shared') → `users.home_id` UPDATE |
| 共有ユーザー削除 | `home_members` DELETE → `users.home_id` = NULL UPDATE |
| `users.home_id` | `home_members` テーブルから派生する非正規化キャッシュ。常に同期を保つこと。 |
| ジャンル削除 | `genres` DELETE（`items` は CASCADE で自動削除） |
| `sort_order` の付け替え | アイテム・ジャンルの並び替え時、一括 UPDATE が必要 |

---

## 主要クエリ例

### ジャンル一覧取得（`useGenres` 相当）

```sql
SELECT id, name, sort_order, created_at
FROM genres
WHERE home_id = ?
ORDER BY sort_order ASC;
```

### ジャンル別アイテム取得（`useItems` 相当）

```sql
SELECT id, name, quantity, standard_quantity, memo, purchase_count, sort_order
FROM items
WHERE home_id = ? AND genre_id = ?
ORDER BY sort_order ASC;
```

### 次回購入リスト取得（`useNextItems` 相当）

```sql
-- VIEW 使用
SELECT * FROM next_items WHERE home_id = ?;

-- または直接クエリ
SELECT i.*, g.name AS genre_name
FROM items i
JOIN genres g ON i.genre_id = g.id
WHERE i.home_id = ? AND i.purchase_count > 0
ORDER BY i.purchase_count DESC;
```

### 共有メンバー取得（`useSharedUsers` 相当）

```sql
SELECT hm.user_id, hm.role, hm.name, hm.email, hm.joined_at
FROM home_members hm
WHERE hm.home_id = ?;
```

### メールでユーザー検索（sharing/page 相当）

```sql
SELECT uid, name, email, home_id
FROM users
WHERE email = ?
LIMIT 1;
```

### 在庫数量の更新

```sql
UPDATE items
SET quantity = ?, updated_at = datetime('now')
WHERE id = ? AND home_id = ?;
```

---

## 注意事項・制約

### `PRAGMA foreign_keys = ON` について

SQLite は **デフォルトで外部キー制約が無効**。Cloudflare D1 で FK を有効にするには、接続ごとに以下を実行する必要がある。

```typescript
// Cloudflare Workers での例
await env.DB.prepare("PRAGMA foreign_keys = ON").run();
```

または Wrangler 設定で接続プールの初期化時に設定する。

### UUID の生成

テーブル ID（`homes.id`, `genres.id`, `items.id`）はアプリ側で生成する。

```typescript
// Cloudflare Workers / Edge Runtime での UUID 生成
const id = crypto.randomUUID(); // Web Crypto API（Edge で使用可能）
```

### タイムスタンプのタイムゾーン

SQLite の `datetime('now')` は **UTC** で出力される。フロントエンドでの表示時に JST（+09:00）への変換が必要。

### リアルタイム更新の非サポート

Firestore の `onSnapshot()` はリアルタイムリスナーだが、D1 はリアルタイム更新をサポートしない。移行後は **ポーリング（定期的な API フェッチ）** か、Cloudflare の **Durable Objects** を使った WebSocket 実装を検討する。
