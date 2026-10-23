import { test, expect } from "@playwright/experimental-ct-react";
import { LoadingIndicator } from "../src/components/loading-indicator";
import { LiveStatus } from "../src/components/ui";

test("ローディングの下に説明を表示し、動きを減らす設定に対応する", async ({ mount, page }) => {
  await mount(<LoadingIndicator description="認証を確認しています…" fullPage/>);
  const status = page.getByRole("status");
  await expect(status).toHaveText("認証を確認しています…");
  const scene = status.locator('[aria-hidden="true"]');
  const spinner = scene.locator('[class*="ticket_"]');
  await expect(spinner).toHaveCSS("animation-duration", "2.8s");
  const icon = await scene.boundingBox();
  const description = await status.locator("p").boundingBox();
  expect(description!.y).toBeGreaterThan(icon!.y + icon!.height);
  await page.emulateMedia({ reducedMotion: "reduce" });
  await expect(spinner).toHaveCSS("animation-name", "none");
  await page.screenshot({ path: test.info().outputPath("loading.png") });
});

test("データ取得完了で消え、取得失敗はエラー表示になる", async ({ mount, page }) => {
  const component = await mount(<LiveStatus loading error="" fresh={false} loadingMessage="商品データを読み込んでいます…"/>);
  await expect(page.getByRole("status")).toHaveText("商品データを読み込んでいます…");
  await component.update(<LiveStatus loading={false} error="" fresh/>);
  await expect(page.getByRole("status")).toHaveCount(0);
  await component.update(<LiveStatus loading error="通信できません" fresh={false}/>);
  await expect(page.getByRole("alert")).toContainText("通信できません");
  await expect(page.locator('[aria-hidden="true"]')).toHaveCount(0);
});


test("オーバーレイが親の変形に影響されず画面を覆い、元の配置を動かさない", async ({ mount, page }) => {
  const component = await mount(<div style={{ transform: "translateY(20px)", height: 300, overflow: "hidden" }}><div data-testid="content" style={{ height: 200 }}>注文一覧</div></div>);
  const before = await page.getByTestId("content").boundingBox();
  await component.update(<div style={{ transform: "translateY(20px)", height: 300, overflow: "hidden" }}><LoadingIndicator description="注文データを読み込んでいます…"/><div data-testid="content" style={{ height: 200 }}>注文一覧</div></div>);
  const status = page.getByRole("status");
  await expect(status).toBeVisible();
  expect(await page.getByTestId("content").boundingBox()).toEqual(before);
  const bounds = await status.boundingBox();
  expect(bounds).toEqual({ x: 0, y: 0, ...page.viewportSize()! });
  await expect(status).toHaveCSS("position", "fixed");
  await page.screenshot({ path: test.info().outputPath("loading-overlay.png") });
});
