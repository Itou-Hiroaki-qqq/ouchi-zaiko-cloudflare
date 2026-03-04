"use client";

import { useEffect, useState } from "react";
import { useAuth } from "../../../../context/AuthContext";
import { useGenres } from "../../../../hooks/useGenres";
import { useRouter, useParams } from "next/navigation";
import Link from "next/link";
import { AuthRequired } from "../../../../components/AuthRequired";

export default function GenreEditPage() {
  const router = useRouter();
  const params = useParams();
  const genreId = params.id as string;

  const { homeId, user, loading: authLoading } = useAuth();
  const { genres, loading: genresLoading, updateGenre } = useGenres();

  const [name, setName] = useState("");
  const [initialized, setInitialized] = useState(false);

  useEffect(() => {
    if (!genresLoading && !initialized) {
      const genre = genres.find((g) => g.id === genreId);
      if (genre) setName(genre.name);
      setInitialized(true);
    }
  }, [genres, genresLoading, genreId, initialized]);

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

  if (genresLoading) return <div className="p-4">読み込み中...</div>;

  const handleUpdate = async () => {
    if (!name.trim()) return;
    await updateGenre(genreId, { name: name.trim() });
    router.push("/genres");
  };

  return (
    <div className="p-4 max-w-md mx-auto">
      <h1 className="text-xl font-bold mb-4">ジャンル編集</h1>

      <label className="form-control w-full mb-4">
        <span className="label-text">ジャンル名</span>
        <input
          type="text"
          className="input input-bordered w-full"
          value={name}
          onChange={(e) => setName(e.target.value)}
        />
      </label>

      <div className="flex justify-between mt-4">
        <button className="btn btn-secondary" onClick={() => router.push("/genres")}>
          戻る
        </button>
        <button className="btn btn-primary" onClick={handleUpdate}>
          更新
        </button>
      </div>
    </div>
  );
}
