"use client";
import { useEffect, useState } from "react";
import { squarePlatform } from "@/lib/square/protocol";

/** 画面幅ではなく、Square POS アプリを開ける端末かを判定する。 */
export function useSquarePlatform() {
  const [platform, setPlatform] = useState<ReturnType<typeof squarePlatform>>(null);
  useEffect(() => { setPlatform(squarePlatform()); }, []);
  return platform;
}
