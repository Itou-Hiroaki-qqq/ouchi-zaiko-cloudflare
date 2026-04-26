"use client";

import { useEffect, useState, useRef } from "react";
import { useAuth } from "../context/AuthContext";
import { useGenres } from "../hooks/useGenres";
import { useItems } from "../hooks/useItems";
import Link from "next/link";
import { AuthRequired } from "@/components/AuthRequired";
import type { Item } from "../types";

// 不足量（standard_quantity - quantity）。定数未設定 or 数量 >= 定数 のときは null。
const getShortage = (item: Item): number | null => {
  const std = item.standard_quantity;
  if (std === null || std === undefined) return null;
  const qty = item.quantity ?? 0;
  if (qty >= std) return null;
  return std - qty;
};

// 0: 不足あり / 1: 在庫切れ（qty=0 かつ不足計算不可） / 2: 通常
const getTier = (item: Item): 0 | 1 | 2 => {
  if (getShortage(item) !== null) return 0;
  if ((item.quantity ?? 0) === 0) return 1;
  return 2;
};

const compareItems = (a: Item, b: Item): number => {
  const tierA = getTier(a);
  const tierB = getTier(b);
  if (tierA !== tierB) return tierA - tierB;

  if (tierA === 0) {
    const sA = getShortage(a) as number;
    const sB = getShortage(b) as number;
    if (sA !== sB) return sB - sA; // 不足量降順
  } else if (tierA === 2) {
    if (a.quantity !== b.quantity) return a.quantity - b.quantity; // 数量昇順
  }
  return a.sort_order - b.sort_order;
};

export default function HomePage() {
  const { homeId, loading: authLoading, user } = useAuth();

  const [activeGenreId, setActiveGenreId] = useState<string | null>(null);
  const [newItem, setNewItem] = useState("");
  const [isAddingItem, setIsAddingItem] = useState(false);
  const [sortedItems, setSortedItems] = useState<Item[]>([]);
  const prevGenreIdRef = useRef<string | null>(null);
  const sortInitializedRef = useRef(false);

  const { genres, loading: genreLoading } = useGenres();
  const { items, loading: itemLoading, updateItem, addItem } = useItems(activeGenreId);

  // 初期ジャンル設定
  useEffect(() => {
    if (genres.length > 0 && !activeGenreId) {
      setActiveGenreId(genres[0].id);
    }
  }, [genres, activeGenreId]);

  // 並び替え（ジャンル変更・初回ロード時のみソート、数量更新時は順序を維持）
  useEffect(() => {
    const genreChanged = prevGenreIdRef.current !== activeGenreId;

    if (genreChanged) {
      prevGenreIdRef.current = activeGenreId;
      sortInitializedRef.current = false;
    }

    if (itemLoading) return;

    if (!sortInitializedRef.current) {
      // ジャンル切替・初回ロード時のみソート
      sortInitializedRef.current = true;
      setSortedItems([...items].sort(compareItems));
      return;
    }

    // 数量更新など、以降の変更は順序を維持して値だけ更新
    setSortedItems((prevSorted) => {
      const prevItemIds = new Set(prevSorted.map((item) => item.id));
      const currentItemIds = new Set(items.map((item) => item.id));
      const hasNewItems = items.some((item) => !prevItemIds.has(item.id));
      const hasRemovedItems = prevSorted.some((item) => !currentItemIds.has(item.id));

      if (hasNewItems || hasRemovedItems) {
        // アイテムの追加・削除時はソートし直す
        return [...items].sort(compareItems);
      }
      // 数量・定数変更のみ → 順序を変えずに値だけ更新
      return prevSorted.map((sorted) => {
        const updated = items.find((i) => i.id === sorted.id);
        return updated
          ? { ...sorted, quantity: updated.quantity, standard_quantity: updated.standard_quantity }
          : sorted;
      });
    });
  }, [activeGenreId, itemLoading, items]);

  // 商品追加
  const handleAddItem = async () => {
    if (!activeGenreId || !newItem.trim() || isAddingItem) return;
    setIsAddingItem(true);
    try {
      await addItem({ genre_id: activeGenreId, name: newItem.trim(), quantity: 0 });
      setNewItem("");
    } catch (e) {
      alert("商品の追加に失敗しました。もう一度お試しください。");
      console.error(e);
    } finally {
      setIsAddingItem(false);
    }
  };

  // 数量更新
  const updateQuantity = async (itemId: string, newQty: number) => {
    const safeQty = Math.max(0, newQty);
    await updateItem(itemId, { quantity: safeQty });
  };

  // 定数更新
  const handleStandardQuantityChange = async (itemId: string, value: string) => {
    if (value === "") {
      await updateItem(itemId, { standard_quantity: null });
      return;
    }
    if (!/^\d+$/.test(value)) return;
    const num = Number(value);
    if (num < 0) return;
    await updateItem(itemId, { standard_quantity: num });
  };

  // 次回購入リストへ追加
  const handleAddToNext = async (itemId: string, currentCount: number) => {
    const nextCount = currentCount > 0 ? currentCount : 1;
    await updateItem(itemId, { purchase_count: nextCount });
    alert("次回購入リストに追加しました");
  };

  // UI 分岐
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

  if (genreLoading) return <div className="p-4">読み込み中...</div>;

  if (genres.length === 0) {
    return (
      <div className="p-4">
        <h1 className="text-xl font-bold mb-4">在庫リスト</h1>
        <p>ジャンルが登録されていません。まずは「ジャンル設定」からジャンルを追加してください。</p>
      </div>
    );
  }

  if (!activeGenreId) return <div className="p-4">読み込み中...</div>;

  return (
    <div className="p-4">
      <h1 className="text-xl font-bold mb-4">在庫リスト</h1>

      <div role="tablist" className="tabs tabs-bordered mb-4">
        {genres.map((genre) => (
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

      <div className="flex gap-2 mb-4">
        <input
          type="text"
          placeholder="商品名を入力"
          className="input input-bordered w-full"
          value={newItem}
          onChange={(e) => setNewItem(e.target.value)}
          onKeyDown={(e) => e.key === "Enter" && handleAddItem()}
        />
        <button className="btn btn-primary" onClick={handleAddItem} disabled={isAddingItem}>
          {isAddingItem ? "登録中..." : "登録"}
        </button>
      </div>

      {itemLoading ? (
        <p>読み込み中...</p>
      ) : sortedItems.length === 0 ? (
        <p>登録されている商品はありません。</p>
      ) : (
        <div className="space-y-3">
          {sortedItems.map((item) => {
            const qty = item.quantity ?? 0;
            const isZero = qty === 0;
            return (
              <div
                key={item.id}
                className={
                  "card shadow p-2 flex flex-row justify-between items-center " +
                  (isZero ? "bg-base-200 text-gray-400" : "bg-base-100")
                }
              >
                <button
                  className="btn bg-accent text-white min-h-6 h-auto px-1.5 py-0.5 flex flex-col leading-tight text-[10px]"
                  onClick={() => handleAddToNext(item.id, item.purchase_count)}
                >
                  <span>次回</span>
                  <span>購入</span>
                </button>

                <Link
                  href={`/items/${item.id}`}
                  className={`flex-1 mx-4 underline-offset-2 ${
                    isZero ? "text-gray-400 hover:text-gray-600 hover:underline" : "hover:underline"
                  }`}
                >
                  {item.name}
                </Link>

                <div className="flex items-center gap-2">
                  <div className="flex flex-col items-center">
                    <span className="text-[10px] text-gray-500 mb-0.5">定数</span>
                    <input
                      type="text"
                      inputMode="numeric"
                      pattern="[0-9]*"
                      className="input input-bordered w-10 h-7 text-center text-xs p-0"
                      value={item.standard_quantity ?? ""}
                      onChange={(e) => handleStandardQuantityChange(item.id, e.target.value)}
                    />
                  </div>
                  <div className="flex items-center gap-1">
                    <button className="btn btn-xs" onClick={() => updateQuantity(item.id, qty - 1)}>-</button>
                    <input
                      type="number"
                      min={0}
                      className={"input input-bordered w-10 text-center " + (isZero ? "text-gray-400" : "")}
                      value={qty}
                      onChange={(e) => {
                        const n = Number(e.target.value);
                        if (!isNaN(n) && Number.isInteger(n) && n >= 0) updateQuantity(item.id, n);
                      }}
                    />
                    <button className="btn btn-xs" onClick={() => updateQuantity(item.id, qty + 1)}>+</button>
                  </div>
                </div>
              </div>
            );
          })}
        </div>
      )}
    </div>
  );
}
