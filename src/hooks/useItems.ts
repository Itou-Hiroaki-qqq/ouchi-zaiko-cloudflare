"use client";

import { useEffect, useState, useCallback } from "react";
import type { Item } from "@/types";

export const useItems = (genreId: string | null) => {
  const [items, setItems] = useState<Item[]>([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);

  const fetchItems = useCallback(async (silent = false) => {
    if (!genreId) {
      setItems([]);
      setLoading(false);
      return;
    }
    if (!silent) {
      setLoading(true);
    }
    setError(null);
    try {
      const res = await fetch(`/api/items?genreId=${genreId}`);
      if (!res.ok) throw new Error("商品の取得に失敗しました");
      setItems(await res.json());
    } catch (e) {
      setError(e instanceof Error ? e.message : "エラーが発生しました");
      setItems([]);
    } finally {
      setLoading(false);
    }
  }, [genreId]);

  useEffect(() => { fetchItems(); }, [fetchItems]);

  const addItem = async (data: {
    genre_id: string;
    name: string;
    quantity: number;
    standard_quantity?: number | null;
    memo?: string;
  }) => {
    const res = await fetch("/api/items", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify(data),
    });
    if (!res.ok) {
      const d = await res.json() as { error?: string };
      throw new Error(d.error ?? "商品の追加に失敗しました");
    }
    await fetchItems();
  };

  const updateItem = async (id: string, data: Partial<Item>) => {
    const res = await fetch(`/api/items/${id}`, {
      method: "PUT",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify(data),
    });
    if (!res.ok) {
      const d = await res.json() as { error?: string };
      throw new Error(d.error ?? "商品の更新に失敗しました");
    }
    await fetchItems(true);
  };

  const deleteItem = async (id: string) => {
    const res = await fetch(`/api/items/${id}`, { method: "DELETE" });
    if (!res.ok) {
      const d = await res.json() as { error?: string };
      throw new Error(d.error ?? "商品の削除に失敗しました");
    }
    await fetchItems();
  };

  return { items, loading, error, refetch: fetchItems, addItem, updateItem, deleteItem };
};
