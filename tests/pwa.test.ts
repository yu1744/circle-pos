import { test } from "node:test";
import assert from "node:assert/strict";
import { PWA_APPS, manifestOf } from "../src/lib/pwa";

test("端末ごとに別のアプリとしてホーム画面に追加でき、全画面で開く", () => {
  assert.deepEqual(PWA_APPS.map(a => a.startUrl), ["/", "/kiosk", "/kitchen", "/monitor", "/pay", "/customer-display", "/cashier"]);
  assert.equal(new Set(PWA_APPS.map(a => manifestOf(a).id)).size, PWA_APPS.length, "id が重なると同じアプリとして扱われる");
  for (const app of PWA_APPS) {
    const manifest = manifestOf(app);
    assert.equal(manifest.display, "standalone");
    assert.equal(manifest.start_url, app.startUrl);
    assert.ok(manifest.icons.some(i => i.sizes === "192x192") && manifest.icons.some(i => i.sizes === "512x512"), "インストールに要る192と512のアイコン");
    assert.ok(manifest.icons.some(i => i.purpose === "maskable"));
    assert.ok(manifest.short_name.length <= 12, "ホーム画面で切れない長さ");
  }
  assert.equal(manifestOf(PWA_APPS.find(a => a.key === "monitor")!).orientation, "landscape", "呼出表示は横向き");
  assert.equal(manifestOf(PWA_APPS.find(a => a.key === "customer-display")!).orientation, "landscape", "お客様表示は横向き");
});
