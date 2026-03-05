"use client";

import { useEffect, useState } from "react";
import { useRouter } from "next/navigation";
import { useAuth } from "../../context/AuthContext";
import { useSharedUsers } from "../../hooks/useSharedUsers";
import { AuthRequired } from "@/components/AuthRequired";

export default function SharingPage() {
  const router = useRouter();
  const { homeId, user, loading: authLoading, refreshHomeId } = useAuth();
  const { sharedUsers, loading: sharedLoading, addSharedUser, removeSharedUser } = useSharedUsers();

  const [inputEmail, setInputEmail] = useState("");
  const [infoMessage, setInfoMessage] = useState("");
  const [errorMessage, setErrorMessage] = useState("");

  const showInfo = (msg: string) => { setInfoMessage(msg); setErrorMessage(""); setTimeout(() => setInfoMessage(""), 5000); };
  const showError = (msg: string) => { setErrorMessage(msg); setInfoMessage(""); };

  // オーナー判定・オーナー情報をメンバーリストから取得
  const owner = sharedUsers.find((u) => u.role === "owner");
  const isOwner = owner ? user?.uid === owner.uid : null;
  const sharedOnly = sharedUsers.filter((u) => u.role === "shared");

  // homeId=null の場合は pageLoading 相当は不要（sharedLoading で制御）
  const pageLoading = sharedLoading && homeId !== null;

  // 新しいホームを作成（homeId=null ユーザー向け）
  const handleCreateHome = async () => {
    if (!user) return;
    try {
      const res = await fetch("/api/homes", { method: "POST" });
      if (!res.ok) {
        const data = await res.json() as { error?: string };
        showError(data.error ?? "作成に失敗しました");
        return;
      }
      await refreshHomeId();
      router.push("/");
    } catch (err) {
      console.error(err);
      showError("おうちの作成に失敗しました");
    }
  };

  const handleAddSharedUser = async () => {
    const email = inputEmail.trim();
    if (!email) return;
    try {
      await addSharedUser(email);
      setInputEmail("");
      showInfo("共有ユーザーを追加しました");
    } catch (err) {
      showError(err instanceof Error ? err.message : "追加に失敗しました");
    }
  };

  const handleRemoveSharedUser = async (uid: string) => {
    if (!confirm("この共有を解除しますか？")) return;
    try {
      await removeSharedUser(uid);
      showInfo("共有を解除しました");
    } catch (err) {
      showError(err instanceof Error ? err.message : "解除に失敗しました");
    }
  };

  if (authLoading) return <div className="p-4">読み込み中...</div>;
  if (!user) return <AuthRequired />;

  // homeId=null の場合
  if (!homeId) {
    return (
      <div className="p-4 max-w-2xl mx-auto">
        <h2 className="text-lg font-bold mb-2">共有設定ページ</h2>
        <p className="mb-4">
          自分をオーナーに設定する場合は、以下のオーナー登録ボタンを押してください<br />
          他のユーザーの共有に入る場合は、オーナーユーザーから共有設定を受けてください。
        </p>
        {infoMessage && <p className="text-green-600 mb-2">{infoMessage}</p>}
        {errorMessage && <p className="text-red-600 mb-2">{errorMessage}</p>}
        <button className="btn btn-primary" onClick={handleCreateHome}>
          オーナー登録
        </button>
      </div>
    );
  }

  if (pageLoading || isOwner === null) return <div className="p-4">読み込み中...</div>;

  // オーナー画面
  if (isOwner) {
    return (
      <div className="p-4 max-w-xl mx-auto">
        <h1 className="text-xl font-bold mb-4">共有ユーザー管理</h1>

        {infoMessage && <p className="text-green-600 mb-2">{infoMessage}</p>}
        {errorMessage && <p className="text-red-600 mb-2">{errorMessage}</p>}

        <div className="flex gap-2 mb-4">
          <input
            type="email"
            className="input input-bordered w-full"
            placeholder="共有するユーザーのメールアドレス"
            value={inputEmail}
            onChange={(e) => setInputEmail(e.target.value)}
            onKeyDown={(e) => e.key === "Enter" && handleAddSharedUser()}
          />
          <button className="btn btn-primary" onClick={handleAddSharedUser}>追加</button>
        </div>

        {sharedOnly.length === 0 ? (
          <p>現在、共有ユーザーはいません。</p>
        ) : (
          <ul className="space-y-3">
            {sharedOnly.map((u) => (
              <li key={u.uid} className="card bg-base-100 shadow p-3 flex justify-between items-center">
                <div>
                  <p className="font-semibold">{u.name || "(未設定)"}</p>
                  <p className="text-sm text-gray-600">{u.email}</p>
                </div>
                <button
                  className="btn btn-sm btn-outline btn-error"
                  onClick={() => handleRemoveSharedUser(u.uid)}
                >
                  解除
                </button>
              </li>
            ))}
          </ul>
        )}
      </div>
    );
  }

  // 共有ユーザー画面
  return (
    <div className="p-4 max-w-xl mx-auto">
      <h1 className="text-xl font-bold mb-4">あなたを共有しているオーナー</h1>
      {owner ? (
        <div className="card bg-base-100 shadow p-4">
          <p className="font-semibold mb-1">{owner.name}</p>
          <p className="text-sm text-gray-600">{owner.email}</p>
        </div>
      ) : (
        <p>オーナー情報を取得できませんでした。</p>
      )}
    </div>
  );
}
