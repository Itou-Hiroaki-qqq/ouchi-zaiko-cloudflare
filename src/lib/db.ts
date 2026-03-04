// D1 アクセス層
// API Routes から呼び出すサーバーサイド専用モジュール

import type { Genre, Item, ItemWithGenre, SharedUser } from "@/types";

// ============================================================
// ユーザー
// ============================================================

export async function getUserHomeId(
  db: D1Database,
  uid: string
): Promise<string | null> {
  const result = await db
    .prepare("SELECT home_id FROM users WHERE uid = ?")
    .bind(uid)
    .first<{ home_id: string | null }>();
  return result?.home_id ?? null;
}

// ============================================================
// ジャンル
// ============================================================

export async function getGenres(db: D1Database, homeId: string): Promise<Genre[]> {
  const { results } = await db
    .prepare("SELECT * FROM genres WHERE home_id = ? ORDER BY sort_order ASC")
    .bind(homeId)
    .all<Genre>();
  return results;
}

export async function createGenre(
  db: D1Database,
  homeId: string,
  name: string
): Promise<Genre> {
  const id = crypto.randomUUID();
  const now = new Date().toISOString();
  const maxResult = await db
    .prepare("SELECT MAX(sort_order) as max_order FROM genres WHERE home_id = ?")
    .bind(homeId)
    .first<{ max_order: number | null }>();
  const sortOrder = (maxResult?.max_order ?? -1) + 1;

  await db
    .prepare(
      "INSERT INTO genres (id, home_id, name, sort_order, created_at) VALUES (?, ?, ?, ?, ?)"
    )
    .bind(id, homeId, name, sortOrder, now)
    .run();

  return { id, home_id: homeId, name, sort_order: sortOrder, created_at: now, updated_at: null };
}

export async function updateGenre(
  db: D1Database,
  id: string,
  homeId: string,
  data: { name?: string; sort_order?: number }
): Promise<void> {
  const now = new Date().toISOString();
  const sets: string[] = ["updated_at = ?"];
  const values: (string | number)[] = [now];

  if (data.name !== undefined) { sets.push("name = ?"); values.push(data.name); }
  if (data.sort_order !== undefined) { sets.push("sort_order = ?"); values.push(data.sort_order); }

  values.push(id, homeId);
  await db
    .prepare(`UPDATE genres SET ${sets.join(", ")} WHERE id = ? AND home_id = ?`)
    .bind(...values)
    .run();
}

export async function deleteGenre(
  db: D1Database,
  id: string,
  homeId: string
): Promise<void> {
  await db
    .prepare("DELETE FROM genres WHERE id = ? AND home_id = ?")
    .bind(id, homeId)
    .run();
}

// ============================================================
// 商品
// ============================================================

export async function getItemsByGenre(
  db: D1Database,
  homeId: string,
  genreId: string
): Promise<Item[]> {
  const { results } = await db
    .prepare(
      "SELECT * FROM items WHERE home_id = ? AND genre_id = ? ORDER BY sort_order ASC"
    )
    .bind(homeId, genreId)
    .all<Item>();
  return results;
}

export async function getItem(
  db: D1Database,
  homeId: string,
  itemId: string
): Promise<Item | null> {
  return db
    .prepare("SELECT * FROM items WHERE id = ? AND home_id = ?")
    .bind(itemId, homeId)
    .first<Item>();
}

export async function getNextItems(
  db: D1Database,
  homeId: string
): Promise<ItemWithGenre[]> {
  const { results } = await db
    .prepare("SELECT * FROM next_items WHERE home_id = ?")
    .bind(homeId)
    .all<ItemWithGenre>();
  return results;
}

export async function createItem(
  db: D1Database,
  homeId: string,
  data: {
    genre_id: string;
    name: string;
    quantity: number;
    standard_quantity?: number | null;
    memo?: string;
  }
): Promise<Item> {
  const id = crypto.randomUUID();
  const now = new Date().toISOString();
  const maxResult = await db
    .prepare(
      "SELECT MAX(sort_order) as max_order FROM items WHERE home_id = ? AND genre_id = ?"
    )
    .bind(homeId, data.genre_id)
    .first<{ max_order: number | null }>();
  const sortOrder = (maxResult?.max_order ?? -1) + 1;

  await db
    .prepare(
      `INSERT INTO items
       (id, home_id, genre_id, name, quantity, standard_quantity, memo, purchase_count, total_purchased, sort_order, created_at)
       VALUES (?, ?, ?, ?, ?, ?, ?, 0, 0, ?, ?)`
    )
    .bind(
      id, homeId, data.genre_id, data.name,
      data.quantity, data.standard_quantity ?? null,
      data.memo ?? "", sortOrder, now
    )
    .run();

  return {
    id, home_id: homeId, genre_id: data.genre_id, name: data.name,
    quantity: data.quantity, standard_quantity: data.standard_quantity ?? null,
    memo: data.memo ?? "", purchase_count: 0, sort_order: sortOrder,
    created_at: now, updated_at: null,
  };
}

export async function updateItem(
  db: D1Database,
  id: string,
  homeId: string,
  data: Partial<{
    name: string;
    quantity: number;
    standard_quantity: number | null;
    memo: string;
    purchase_count: number;
    sort_order: number;
    genre_id: string;
  }>
): Promise<void> {
  const now = new Date().toISOString();
  const sets: string[] = ["updated_at = ?"];
  const values: (string | number | null)[] = [now];

  const fields = [
    "name", "quantity", "standard_quantity", "memo",
    "purchase_count", "sort_order", "genre_id",
  ] as const;
  for (const field of fields) {
    if (data[field] !== undefined) {
      sets.push(`${field} = ?`);
      values.push(data[field] as string | number | null);
    }
  }

  values.push(id, homeId);
  await db
    .prepare(`UPDATE items SET ${sets.join(", ")} WHERE id = ? AND home_id = ?`)
    .bind(...values)
    .run();
}

export async function deleteItem(
  db: D1Database,
  id: string,
  homeId: string
): Promise<void> {
  await db
    .prepare("DELETE FROM items WHERE id = ? AND home_id = ?")
    .bind(id, homeId)
    .run();
}

// ============================================================
// 共有ユーザー
// ============================================================

export async function getSharedUsers(
  db: D1Database,
  homeId: string
): Promise<SharedUser[]> {
  const { results } = await db
    .prepare(
      "SELECT user_id as uid, name, email, role FROM home_members WHERE home_id = ? ORDER BY joined_at ASC"
    )
    .bind(homeId)
    .all<SharedUser>();
  return results;
}

export async function findUserByEmail(
  db: D1Database,
  email: string
): Promise<{ uid: string; name: string; email: string } | null> {
  return db
    .prepare("SELECT uid, name, email FROM users WHERE email = ?")
    .bind(email)
    .first<{ uid: string; name: string; email: string }>();
}

export async function addSharedUser(
  db: D1Database,
  homeId: string,
  uid: string,
  name: string,
  email: string
): Promise<void> {
  const now = new Date().toISOString();
  await db.batch([
    db.prepare(
      "INSERT OR IGNORE INTO home_members (home_id, user_id, role, name, email, joined_at) VALUES (?, ?, 'shared', ?, ?, ?)"
    ).bind(homeId, uid, name, email, now),
    // users.home_id キャッシュを更新
    db.prepare("UPDATE users SET home_id = ? WHERE uid = ?").bind(homeId, uid),
  ]);
}

export async function removeSharedUser(
  db: D1Database,
  homeId: string,
  uid: string
): Promise<void> {
  await db.batch([
    db.prepare(
      "DELETE FROM home_members WHERE home_id = ? AND user_id = ? AND role = 'shared'"
    ).bind(homeId, uid),
    // users.home_id キャッシュをクリア
    db.prepare(
      "UPDATE users SET home_id = NULL WHERE uid = ? AND home_id = ?"
    ).bind(uid, homeId),
  ]);
}
