"use client";

import { useState, useEffect, useMemo } from "react";
import { useAuth } from "../../context/AuthContext";
import { useNextItems } from "../../hooks/useNextItems";
import Link from "next/link";
import { AuthRequired } from "@/components/AuthRequired";

export default function NextPage() {
  const { homeId, loading: authLoading, user } = useAuth();
  const { items, loading: nextLoading, refetch } = useNextItems();

  const [message, setMessage] = useState("");
  const [activeGenreId, setActiveGenreId] = useState<string | null>(null);

  // items から genre を導出（genre_id + genre_name が ItemWithGenre に含まれる）
  const visibleGenres = useMemo(() => {
    const genreMap = new Map<string, { id: string; name: string }>();
    for (const item of items) {
      if (!genreMap.has(item.genre_id)) {
        genreMap.set(item.genre_id, { id: item.genre_id, name: item.genre_name });
      }
    }
    return Array.from(genreMap.values());
  }, [items]);

  useEffect(() => {
    if (!activeGenreId && visibleGenres.length > 0) {
      setActiveGenreId(visibleGenres[0].id);
    }
  }, [activeGenreId, visibleGenres]);

  if (authLoading) return <div className="p-4">読み込み中...</div>;
  if (!user) return <AuthRequired />;

  if (!homeId) {
    return (
      <div className="p-4">
        <h2 className="text-lg font-bold mb-2">最初に共有設定が必要です</h2>
        <p className="mb-4">共有設定ページでオーナー登録をするか、オーナーユーザーから共有設定を受けてください。</p>
        <Link href="/sharing" className="btn btn-primary">共有設定へ</Link>
      </div>
    );
  }

  if (nextLoading) return <div className="p-4">読み込み中...</div>;

  if (visibleGenres.length === 0) {
    return (
      <div className="p-4">
        <h1 className="text-xl font-bold mb-4">次回購入リスト</h1>
        <p>次回購入リストは空です。</p>
      </div>
    );
  }

  const handlePurchased = async (itemId: string, currentQty: number) => {
    await fetch(`/api/items/${itemId}`, {
      method: "PUT",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ quantity: currentQty + 1, purchase_count: 0 }),
    });
    await refetch();
    setMessage("購入済みにしました");
    setTimeout(() => setMessage(""), 5000);
  };

  const handleCancel = async (itemId: string) => {
    await fetch(`/api/items/${itemId}`, {
      method: "PUT",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ purchase_count: 0 }),
    });
    await refetch();
    setMessage("購入リストから削除しました");
    setTimeout(() => setMessage(""), 5000);
  };

  const currentGenreItems = items.filter((item) => item.genre_id === activeGenreId);

  return (
    <div className="p-4">
      <h1 className="text-xl font-bold mb-2">次回購入リスト</h1>

      {message && <p className="text-green-600 mb-3 font-semibold">{message}</p>}

      <div role="tablist" className="tabs tabs-bordered mb-4">
        {visibleGenres.map((genre) => (
          <button
            key={genre.id}
            role="tab"
            className={`tab ${activeGenreId === genre.id ? "tab-active" : ""}`}
            onClick={() => setActiveGenreId(genre.id)}
          >
            {genre.name}
          </button>
        ))}
      </div>

      {currentGenreItems.length > 0 ? (
        <div className="space-y-3">
          {currentGenreItems.map((item) => (
            <div
              key={item.id}
              className="card bg-base-100 shadow p-4 flex flex-row justify-between items-center"
            >
              <Link href={`/items/${item.id}`} className="flex-1">{item.name}</Link>
              <button
                className="btn btn-sm btn-success ml-4"
                onClick={() => handlePurchased(item.id, item.quantity)}
              >
                購入済み
              </button>
              <button
                className="btn btn-sm btn-warning ml-2"
                onClick={() => handleCancel(item.id)}
              >
                購入やめ
              </button>
            </div>
          ))}
        </div>
      ) : (
        <p>このジャンルには次回購入予定の商品がありません。</p>
      )}
    </div>
  );
}
