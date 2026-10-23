import { test, expect } from "@playwright/experimental-ct-react";
import Home from "../src/app/page";
import type { Fixtures } from "./mocks/fixtures";
import { closedState, openState, orders, session } from "./data";

/** 端末メニューの上に、本日の営業（営業中かどうか・売上・件数・待ち時間）を出す。受付・会計アカウントの端末だけ。 */
test("本日の営業：受付・会計の端末では、営業中かどうかと売上・件数を出す", async ({ mount, page }) => {
  await mount(<Home/>, { hooksConfig: { role: "cashier", registerState: openState, session, orders, waitMinutes: 12 } satisfies Fixtures });
  const today = page.getByRole("region", { name: "本日の営業" });
  await expect(today).toContainText("営業中");
  await expect(today).toContainText(`￥${(session.cashSales - session.cashRefunds + session.squareSales).toLocaleString("ja-JP")}`);
  await expect(today).toContainText("約12分");
  await expect(page.locator(".terminal-card").first()).toBeVisible();
});

test("本日の営業：レジ開け前は準備中。セルフ注文など、売上を読めない端末には出さない", async ({ mount, page }) => {
  const component = await mount(<Home/>, { hooksConfig: { role: "cashier", registerState: closedState } satisfies Fixtures });
  await expect(page.getByRole("region", { name: "本日の営業" })).toContainText("準備中");
  await component.unmount();
  await mount(<Home/>, { hooksConfig: { role: "kiosk" } satisfies Fixtures });
  await expect(page.getByRole("region", { name: "本日の営業" })).toHaveCount(0);
});
