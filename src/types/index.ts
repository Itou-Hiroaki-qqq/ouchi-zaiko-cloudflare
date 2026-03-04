// ジャンル
export interface Genre {
  id: string;
  home_id: string;
  name: string;
  sort_order: number;
  created_at: string;
  updated_at: string | null;
}

// 商品
export interface Item {
  id: string;
  home_id: string;
  genre_id: string;
  name: string;
  quantity: number;
  standard_quantity: number | null;
  memo: string;
  purchase_count: number;
  sort_order: number;
  created_at: string;
  updated_at: string | null;
}

// 次回購入リスト（next_items VIEW）
export interface ItemWithGenre extends Item {
  genre_name: string;
}

// ホーム
export interface Home {
  id: string;
  owner_id: string;
  owner_name: string;
  owner_email: string;
  created_at: string;
}

// ユーザー
export interface User {
  uid: string;
  name: string;
  email: string;
  home_id: string | null;
  created_at: string;
}

// 共有ユーザー
export interface SharedUser {
  uid: string;
  name: string;
  email: string;
  role: "owner" | "shared";
}
