"use client";

import { useEffect, useState, useCallback } from "react";
import type { Item } from "@/types";

export const useItem = (itemId: string | null) => {
  const [item, setItem] = useState<Item | null>(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);

  const fetchItem = useCallback(async () => {
    if (!itemId) {
      setItem(null);
      setLoading(false);
      return;
    }
    setLoading(true);
    setError(null);
    try {
      const res = await fetch(`/api/items/${itemId}`);
      if (res.status === 404) { setItem(null); return; }
      if (!res.ok) throw new Error("商品の取得に失敗しました");
      setItem(await res.json());
    } catch (e) {
      setError(e instanceof Error ? e.message : "エラーが発生しました");
      setItem(null);
    } finally {
      setLoading(false);
    }
  }, [itemId]);

  useEffect(() => { fetchItem(); }, [fetchItem]);

  const updateItem = async (data: Partial<Item>) => {
    if (!itemId) return;
    const res = await fetch(`/api/items/${itemId}`, {
      method: "PUT",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify(data),
    });
    if (!res.ok) {
      const d = await res.json() as { error?: string };
      throw new Error(d.error ?? "商品の更新に失敗しました");
    }
    await fetchItem();
  };

  return { item, loading, error, refetch: fetchItem, updateItem };
};
