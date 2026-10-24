"use client";
import { useEffect, useState } from "react";
import { doc, onSnapshot } from "firebase/firestore";
import { firebaseClient } from "@/lib/firebase/client";
import { recommendationRulesSchema, type RecommendationRule } from "@/lib/recommendations/domain";
export function useRecommendations() {
  const [state, setState] = useState<{ rules: RecommendationRule[]; loading: boolean; error: string }>({ rules: [], loading: true, error: "" });
  useEffect(() => onSnapshot(doc(firebaseClient().db, "settings", "recommendations"), snapshot => {
    const parsed = recommendationRulesSchema.safeParse(snapshot.get("rules") ?? []);
    setState({ rules: parsed.success ? parsed.data : [], loading: false, error: parsed.success ? "" : "おすすめ設定の内容を確認してください。" });
  }, () => setState({ rules: [], loading: false, error: "おすすめ設定を読み込めませんでした。" })), []);
  return state;
}
