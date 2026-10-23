import { defineConfig, devices } from "@playwright/experimental-ct-react";
import path from "node:path";
import { fileURLToPath } from "node:url";
import type { Plugin } from "vite";

/**
 * 画面の見た目を確認するためのコンポーネントテスト。
 * Firebase・認証・リアルタイム購読のモジュールを ui/mocks の差し替え版に置き換え、テストごとのデータで描画する。
 * アプリ本体のコードは変えない。
 */
const root = path.dirname(fileURLToPath(import.meta.url));
const src = path.resolve(root, "src");
const mocks = path.resolve(root, "ui/mocks");
const replaced: Record<string, string> = {
  [path.join(src, "hooks/use-live.ts")]: path.join(mocks, "use-live.ts"),
  [path.join(src, "hooks/use-register.ts")]: path.join(mocks, "use-register.ts"),
  [path.join(src, "hooks/use-staff.ts")]: path.join(mocks, "use-staff.ts"),
  [path.join(src, "hooks/use-wait.ts")]: path.join(mocks, "use-wait.ts"),
  [path.join(src, "hooks/use-printer.ts")]: path.join(mocks, "use-printer.ts"),
  [path.join(src, "hooks/use-payment-relay.ts")]: path.join(mocks, "use-payment-relay.ts"),
  [path.join(src, "hooks/use-store.ts")]: path.join(mocks, "use-store.ts"),
  [path.join(src, "hooks/use-coupon-campaign.ts")]: path.join(mocks, "use-coupon-campaign.ts"),
  [path.join(src, "hooks/use-customer-display.ts")]: path.join(mocks, "use-customer-display.ts"),
  [path.join(src, "hooks/use-permission-settings.ts")]: path.join(mocks, "use-permission-settings.ts"),
  [path.join(src, "components/session.tsx")]: path.join(mocks, "session.tsx"),
  [path.join(src, "lib/firebase/client.ts")]: path.join(mocks, "firebase-client.ts"),
};
/** 相対パスでの import も差し替えるため、解決後のファイルパスで置き換える。 */
function replaceModules(): Plugin {
  return {
    name: "replace-modules", enforce: "pre",
    async resolveId(source, importer, options) {
      if (source === "next/link") return path.join(mocks, "next-link.tsx");
      if (source === "next/navigation") return path.join(mocks, "next-navigation.ts");
      if (!importer || importer.startsWith(mocks)) return null;
      const resolved = await this.resolve(source, importer, { ...options, skipSelf: true });
      return resolved && replaced[resolved.id] ? replaced[resolved.id] : null;
    },
  };
}

export default defineConfig({
  testDir: "./ui",
  testMatch: /.*\.spec\.tsx/,
  snapshotDir: "./ui/__snapshots__",
  outputDir: "./test-results",
  fullyParallel: true,
  reporter: [["list"]],
  use: {
    ctPort: 3100,
    ctCacheDir: `./playwright/.cache/${process.env.NEXT_PUBLIC_APP_ENV === "dev" ? "dev" : "live"}`,
    trace: "off",
    ctViteConfig: {
      plugins: [replaceModules()], resolve: { alias: { "@": src } },
      define: { "process.env.NEXT_PUBLIC_APP_ENV": JSON.stringify(process.env.NEXT_PUBLIC_APP_ENV ?? "live") },
    },
  },
  projects: [
    { name: "pc", use: { ...devices["Desktop Chrome"], viewport: { width: 1440, height: 900 } } },
    { name: "ipad", use: { ...devices["Desktop Chrome"], viewport: { width: 1180, height: 820 }, hasTouch: true } },
    { name: "phone", use: { ...devices["Desktop Chrome"], viewport: { width: 390, height: 844 }, hasTouch: true, isMobile: true } },
  ],
});
