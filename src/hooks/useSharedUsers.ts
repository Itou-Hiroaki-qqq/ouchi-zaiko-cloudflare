"use client";

import { useEffect, useState, useCallback } from "react";
import type { SharedUser } from "@/types";

export const useSharedUsers = () => {
  const [sharedUsers, setSharedUsers] = useState<SharedUser[]>([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);

  const fetchUsers = useCallback(async () => {
    setLoading(true);
    setError(null);
    try {
      const res = await fetch("/api/shared-users");
      if (!res.ok) throw new Error("共有ユーザーの取得に失敗しました");
      setSharedUsers(await res.json());
    } catch (e) {
      setError(e instanceof Error ? e.message : "エラーが発生しました");
      setSharedUsers([]);
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => { fetchUsers(); }, [fetchUsers]);

  const addSharedUser = async (email: string) => {
    const res = await fetch("/api/shared-users", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ email }),
    });
    if (!res.ok) {
      const data = await res.json() as { error?: string };
      throw new Error(data.error ?? "ユーザーの追加に失敗しました");
    }
    await fetchUsers();
  };

  const removeSharedUser = async (uid: string) => {
    const res = await fetch(`/api/shared-users/${uid}`, { method: "DELETE" });
    if (!res.ok) {
      const data = await res.json() as { error?: string };
      throw new Error(data.error ?? "ユーザーの削除に失敗しました");
    }
    await fetchUsers();
  };

  return { sharedUsers, loading, error, refetch: fetchUsers, addSharedUser, removeSharedUser };
};
