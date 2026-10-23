import type { NextConfig } from "next";
import { firebaseWebEnv } from "./src/lib/firebase/web-config";

const config: NextConfig = {
  poweredByHeader: false,
  // Firebase の接続先。App Hosting ではデプロイ先のプロジェクトの値を自動で使う（src/lib/firebase/web-config.ts）。
  env: firebaseWebEnv(process.env),
  async headers() {
    return [{ source: "/:path*", headers: [
      { key: "Referrer-Policy", value: "no-referrer" },
      { key: "X-Content-Type-Options", value: "nosniff" },
      { key: "X-Frame-Options", value: "DENY" },
    ] }];
  },
};
export default config;
