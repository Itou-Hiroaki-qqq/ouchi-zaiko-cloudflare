"use client";

import { useEffect, useState, useCallback } from "react";
import type { Genre } from "@/types";

export const useGenres = () => {
  const [genres, setGenres] = useState<Genre[]>([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);

  const fetchGenres = useCallback(async () => {
    setLoading(true);
    setError(null);
    try {
      const res = await fetch("/api/genres");
      if (!res.ok) throw new Error("ジャンルの取得に失敗しました");
      setGenres(await res.json());
    } catch (e) {
      setError(e instanceof Error ? e.message : "エラーが発生しました");
      setGenres([]);
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => { fetchGenres(); }, [fetchGenres]);

  const addGenre = async (name: string) => {
    const res = await fetch("/api/genres", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ name }),
    });
    if (!res.ok) {
      const data = await res.json() as { error?: string };
      throw new Error(data.error ?? "ジャンルの追加に失敗しました");
    }
    await fetchGenres();
  };

  const updateGenre = async (id: string, data: { name?: string; sort_order?: number }) => {
    const res = await fetch(`/api/genres/${id}`, {
      method: "PUT",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify(data),
    });
    if (!res.ok) {
      const d = await res.json() as { error?: string };
      throw new Error(d.error ?? "ジャンルの更新に失敗しました");
    }
    await fetchGenres();
  };

  const deleteGenre = async (id: string) => {
    const res = await fetch(`/api/genres/${id}`, { method: "DELETE" });
    if (!res.ok) {
      const data = await res.json() as { error?: string };
      throw new Error(data.error ?? "ジャンルの削除に失敗しました");
    }
    await fetchGenres();
  };

  return { genres, loading, error, refetch: fetchGenres, addGenre, updateGenre, deleteGenre };
};
