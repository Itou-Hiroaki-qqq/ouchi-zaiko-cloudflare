"use client";

import { useEffect, useState, useCallback } from "react";
import type { ItemWithGenre } from "@/types";

export const useNextItems = () => {
  const [items, setItems] = useState<ItemWithGenre[]>([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);

  const fetchItems = useCallback(async () => {
    setLoading(true);
    setError(null);
    try {
      const res = await fetch("/api/next-items");
      if (!res.ok) throw new Error("次回購入リストの取得に失敗しました");
      setItems(await res.json());
    } catch (e) {
      setError(e instanceof Error ? e.message : "エラーが発生しました");
      setItems([]);
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => { fetchItems(); }, [fetchItems]);

  // 購入済み処理：purchase_count を 1 減らす
  const markPurchased = async (id: string, currentCount: number) => {
    const newCount = Math.max(0, currentCount - 1);
    const res = await fetch(`/api/items/${id}`, {
      method: "PUT",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ purchase_count: newCount }),
    });
    if (!res.ok) {
      const d = await res.json() as { error?: string };
      throw new Error(d.error ?? "更新に失敗しました");
    }
    await fetchItems();
  };

  return { items, loading, error, refetch: fetchItems, markPurchased };
};
