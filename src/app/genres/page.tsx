"use client";

import { useState } from "react";
import { useAuth } from "../../context/AuthContext";
import { useGenres } from "../../hooks/useGenres";
import Link from "next/link";
import { AuthRequired } from "../../components/AuthRequired";

export default function GenresPage() {
  const { homeId, loading: authLoading, user } = useAuth();
  const { genres, loading, deleteGenre, addGenre } = useGenres();

  const [newGenre, setNewGenre] = useState("");
  const [message, setMessage] = useState("");
  const [isSubmitting, setIsSubmitting] = useState(false);
  const [deletingId, setDeletingId] = useState<string | null>(null);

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

  const showMessage = (msg: string) => {
    setMessage(msg);
    setTimeout(() => setMessage(""), 5000);
  };

  const handleAdd = async () => {
    if (!newGenre.trim() || isSubmitting) return;
    setIsSubmitting(true);
    try {
      await addGenre(newGenre.trim());
      setNewGenre("");
      showMessage("ジャンルを追加しました");
    } catch (e) {
      console.error(e);
      showMessage("追加に失敗しました");
    } finally {
      setIsSubmitting(false);
    }
  };

  const handleDelete = async (id: string) => {
    const ok = confirm("削除してよろしいですか？\nこのジャンルに属する商品もすべて削除されます。");
    if (!ok || deletingId) return;
    setDeletingId(id);
    try {
      await deleteGenre(id);
      showMessage("ジャンルと関連する商品を削除しました");
    } catch (e) {
      console.error(e);
      showMessage("削除に失敗しました");
    } finally {
      setDeletingId(null);
    }
  };

  return (
    <div className="p-4">
      <h1 className="text-xl font-bold mb-4">ジャンル一覧</h1>

      {message && <p className="text-green-600 mb-3">{message}</p>}

      <div className="flex gap-2 mb-4">
        <input
          type="text"
          className="input input-bordered w-full"
          placeholder="新しいジャンル名"
          value={newGenre}
          onChange={(e) => setNewGenre(e.target.value)}
          onKeyDown={(e) => e.key === "Enter" && handleAdd()}
        />
        <button className="btn btn-primary" onClick={handleAdd} disabled={isSubmitting}>
          {isSubmitting ? "追加中..." : "追加"}
        </button>
      </div>

      {loading ? (
        <p>読み込み中...</p>
      ) : genres.length === 0 ? (
        <p>ジャンルがありません</p>
      ) : (
        <ul className="space-y-3">
          {genres.map((genre) => (
            <li key={genre.id} className="card bg-base-100 shadow p-3 flex justify-between items-center">
              <span>ジャンル名：{genre.name}</span>
              <div className="flex gap-3 mt-2.5">
                <Link href={`/genres/${genre.id}/edit`} className="btn btn-sm btn-neutral">
                  編集
                </Link>
                <button
                  className="btn btn-sm btn-outline btn-error"
                  onClick={() => handleDelete(genre.id)}
                  disabled={deletingId === genre.id}
                >
                  {deletingId === genre.id ? "削除中..." : "削除"}
                </button>
              </div>
            </li>
          ))}
        </ul>
      )}
    </div>
  );
}
