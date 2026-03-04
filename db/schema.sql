-- ============================================================
-- Cloudflare D1 (SQLite) Schema
-- おうちで在庫くん
-- ============================================================
-- ============================================================
-- homes テーブル
-- おうち単位の共有グループ。全データのルート。
-- Firestore: homes/{homeId}
-- ============================================================
CREATE TABLE IF NOT EXISTS homes (
    id          TEXT    PRIMARY KEY,        -- UUID（アプリ側で生成）
    owner_id    TEXT    NOT NULL,           -- オーナーの Firebase Auth UID
    owner_name  TEXT    NOT NULL,
    owner_email TEXT    NOT NULL,
    created_at  TEXT    NOT NULL DEFAULT (datetime('now'))
    -- owner_id の FK は home_members 経由で整合性を保つ
    -- users との循環参照を避けるため、ここでは FK 宣言しない
);


-- ============================================================
-- users テーブル
-- Firebase Auth のユーザー情報を保持する。
-- Firestore: users/{uid}
-- ============================================================
CREATE TABLE IF NOT EXISTS users (
    uid         TEXT    PRIMARY KEY,        -- Firebase Auth UID（そのまま使用）
    name        TEXT    NOT NULL,
    email       TEXT    NOT NULL UNIQUE,
    -- home_id は home_members テーブルの非正規化キャッシュ。
    -- 正規の所属情報は home_members が持つ。
    -- FK 制約なし（homes との循環参照回避 + NULL許容の運用を簡潔にするため）
    home_id       TEXT,
    password_hash TEXT NOT NULL DEFAULT '',
    created_at    TEXT NOT NULL DEFAULT (datetime('now'))
);


-- ============================================================
-- home_members テーブル
-- ホームへの所属・ロール管理。users と homes の中間テーブル。
-- Firestore: homes/{homeId}/members/{uid}
-- ============================================================
CREATE TABLE IF NOT EXISTS home_members (
    home_id     TEXT    NOT NULL,
    user_id     TEXT    NOT NULL,           -- Firebase Auth UID
    role        TEXT    NOT NULL CHECK (role IN ('owner', 'shared')),
    name        TEXT    NOT NULL DEFAULT '',
    email       TEXT    NOT NULL DEFAULT '',
    joined_at   TEXT    NOT NULL DEFAULT (datetime('now')),

    PRIMARY KEY (home_id, user_id),
    FOREIGN KEY (home_id)   REFERENCES homes(id)    ON DELETE CASCADE,
    FOREIGN KEY (user_id)   REFERENCES users(uid)   ON DELETE CASCADE
);


-- ============================================================
-- genres テーブル
-- アイテムのジャンル（カテゴリ）。
-- Firestore: homes/{homeId}/genres/{genreId}
-- ============================================================
CREATE TABLE IF NOT EXISTS genres (
    id          TEXT    PRIMARY KEY,        -- UUID（アプリ側で生成）
    home_id     TEXT    NOT NULL,
    name        TEXT    NOT NULL,
    sort_order  INTEGER NOT NULL DEFAULT 0, -- 表示順（Firestore の order フィールド）
    created_at  TEXT    NOT NULL DEFAULT (datetime('now')),
    updated_at  TEXT,

    FOREIGN KEY (home_id) REFERENCES homes(id) ON DELETE CASCADE
);


-- ============================================================
-- items テーブル
-- 在庫アイテム。
-- Firestore: homes/{homeId}/items/{itemId}
-- ============================================================
CREATE TABLE IF NOT EXISTS items (
    id                TEXT    PRIMARY KEY,          -- UUID（アプリ側で生成）
    home_id           TEXT    NOT NULL,
    genre_id          TEXT    NOT NULL,
    name              TEXT    NOT NULL,
    quantity          INTEGER NOT NULL DEFAULT 0,   -- 現在の在庫数
    standard_quantity INTEGER,                      -- 目標在庫数（NULL = 未設定）
    memo              TEXT    NOT NULL DEFAULT '',
    purchase_count    INTEGER NOT NULL DEFAULT 0,   -- 次回購入予定数（> 0 で次回購入リスト対象）
    total_purchased   INTEGER NOT NULL DEFAULT 0,   -- 累計購入数
    sort_order        INTEGER NOT NULL DEFAULT 0,   -- 表示順（Firestore の order フィールド）
    created_at        TEXT    NOT NULL DEFAULT (datetime('now')),
    updated_at        TEXT,

    FOREIGN KEY (home_id)  REFERENCES homes(id)    ON DELETE CASCADE,
    FOREIGN KEY (genre_id) REFERENCES genres(id)   ON DELETE CASCADE
);


-- ============================================================
-- next_items ビュー
-- 「次回購入リスト」= purchase_count > 0 のアイテム。
-- Firestore では useNextItems フックが where("purchaseCount", ">", 0) で取得していた。
-- 別テーブルではなく VIEW として実装（データの二重管理を避ける）。
-- ============================================================
CREATE VIEW IF NOT EXISTS next_items AS
SELECT
    i.id,
    i.home_id,
    i.genre_id,
    i.name,
    i.quantity,
    i.standard_quantity,
    i.memo,
    i.purchase_count,
    i.total_purchased,
    i.sort_order,
    i.created_at,
    i.updated_at,
    g.name  AS genre_name
FROM
    items   i
    JOIN genres g ON i.genre_id = g.id
WHERE
    i.purchase_count > 0
ORDER BY
    i.purchase_count DESC;


-- ============================================================
-- インデックス
-- ============================================================

-- users
-- メール検索（共有ユーザー追加時に where("email", "==", email) で検索）
CREATE UNIQUE INDEX IF NOT EXISTS idx_users_email
    ON users(email);

-- ユーザーの home_id 検索（AuthContext での homeId 取得）
CREATE INDEX IF NOT EXISTS idx_users_home_id
    ON users(home_id);

-- homes
-- オーナーからホームを検索
CREATE INDEX IF NOT EXISTS idx_homes_owner_id
    ON homes(owner_id);

-- home_members
-- ホームのメンバー一覧（useSharedUsers フック）
CREATE INDEX IF NOT EXISTS idx_home_members_home
    ON home_members(home_id);

-- ユーザーが所属するホームを検索
CREATE INDEX IF NOT EXISTS idx_home_members_user
    ON home_members(user_id);

-- genres
-- ホームのジャンル一覧（表示順）（useGenres フック）
CREATE INDEX IF NOT EXISTS idx_genres_home_order
    ON genres(home_id, sort_order);

-- items
-- ジャンル別アイテム一覧（表示順）（useItems フック）
CREATE INDEX IF NOT EXISTS idx_items_genre_order
    ON items(home_id, genre_id, sort_order);

-- 次回購入リスト取得（useNextItems フック）
CREATE INDEX IF NOT EXISTS idx_items_purchase
    ON items(home_id, purchase_count);

-- ホーム内の全アイテム（表示順）
CREATE INDEX IF NOT EXISTS idx_items_home_order
    ON items(home_id, sort_order);
