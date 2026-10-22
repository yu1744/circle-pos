import { test, expect } from "@playwright/experimental-ct-react";
import type { Page } from "@playwright/test";
import { Shell } from "../src/components/ui";
import { Cashier } from "../src/components/cashier";
import { PickupMonitor } from "../src/components/monitor";
import { PaymentTerminal } from "../src/components/payment-terminal";
import { Kiosk } from "../src/components/kiosk";
import type { Fixtures } from "./mocks/fixtures";
import { calls, clerk, openState, orders, products, staff } from "./data";

/**
 * 効果音を確かめる。音を作る AudioContext に記録用の仕掛けを入れ、鳴らした音の高さ（Hz）を window.__tones に残す。
 * ブラウザは画面に触れるまで音を出させないので、最初に画面を1回クリックしてから確かめる。
 */
async function recordTones(page: Page) {
  await page.evaluate(() => {
    const w = window as unknown as { __tones: number[] };
    w.__tones = [];
    const original = AudioContext.prototype.createOscillator;
    AudioContext.prototype.createOscillator = function (this: AudioContext) {
      const oscillator = original.call(this);
      const start = oscillator.start.bind(oscillator);
      oscillator.start = (when?: number) => { w.__tones.push(Math.round(oscillator.frequency.value)); start(when); };
      return oscillator;
    };
  });
}
const tones = (page: Page) => page.evaluate(() => (window as unknown as { __tones: number[] }).__tones);
/** QR リーダーと同じ速さで文字を送る。 */
async function scan(page: Page, text: string) {
  await page.evaluate(value => { for (const key of [...value, "Enter"]) window.dispatchEvent(new KeyboardEvent("keydown", { key, code: key === "Enter" ? "Enter" : "", bubbles: true, cancelable: true })); }, text);
}

test("受付・会計：番号札の QR は「ピッ」、クーポンが使えたら2音、先にクーポンを読むと低い音", async ({ mount, page }) => {
  const scanned = orders.map(o => o.id === "o1" ? { ...o, id: "order1abcdef" } : o);
  await mount(<Shell tabbed title="受付・会計" subtitle="商品受取時のお会計" fill manual="cashier"><Cashier/></Shell>, { hooksConfig: { path: "/cashier", orders: scanned, staff, currentStaff: clerk, registerState: openState, responses: { "/api/orders/order1abcdef/coupon": { ok: true, label: "¥100引き", discount: 100, totalAmount: 700 } } } satisfies Fixtures });
  await recordTones(page);
  await page.locator("body").click({ position: { x: 5, y: 5 } });
  await scan(page, "CPN-ABCD-EFGH-JKMN");
  await expect.poll(() => tones(page)).toEqual([311, 233]);
  await scan(page, "https://pos.example.com/wait/A-01-KRCorder1abcdef");
  await expect.poll(() => tones(page)).toEqual([311, 233, 1760]);
  await scan(page, "CPN-ABCD-EFGH-JKMN");
  await expect.poll(() => tones(page)).toEqual([311, 233, 1760, 1047, 1568]);
});
test("呼出表示：読み上げではなく「お知らせ音」。オンにするとチャイムを鳴らす", async ({ mount, page }) => {
  await mount(<Shell manual="monitor" title="お受け取り番号" subtitle="受付へお越しください" monitor fill><PickupMonitor/></Shell>, { hooksConfig: { role: "monitor", calls } satisfies Fixtures });
  await recordTones(page);
  await expect(page.getByText(/音声案内/)).toHaveCount(0);
  await page.getByRole("button", { name: /お知らせ音 オフ/ }).click();
  await expect(page.getByRole("button", { name: /お知らせ音 オン/ })).toBeVisible();
  await expect.poll(() => tones(page)).toEqual([659, 523]);
});
test("決済待機：依頼が届いたら3音で知らせる", async ({ mount, page }) => {
  // 依頼のない状態で開いて画面に触れておき、あとから依頼が届く状況をつくる。
  const component = await mount(<Shell manual="cashier" title="決済待機" subtitle="PCから送られたSquare決済" fill><PaymentTerminal/></Shell>, { hooksConfig: { role: "cashier", relays: [] } satisfies Fixtures });
  await recordTones(page);
  await page.locator("body").click({ position: { x: 5, y: 5 } });
  await component.unmount();
  await mount(<Shell manual="cashier" title="決済待機" subtitle="PCから送られたSquare決済" fill><PaymentTerminal/></Shell>, { hooksConfig: { role: "cashier", relays: [{ id: "r1", orderId: "o2", callNumber: "A-02", amount: 400, items: [], status: "waiting", createdAt: Date.now() }] } satisfies Fixtures });
  await expect(page.getByRole("heading", { name: "A-02" })).toBeVisible();
  await expect.poll(() => tones(page)).toEqual([880, 1175, 1568]);
});
test("セルフ注文：注文が確定したら明るい3音を鳴らす", async ({ mount, page }) => {
  await mount(<Shell title="商品を選択してください" subtitle="セルフ注文" fill customerFacing manual="kiosk"><Kiosk/></Shell>, { hooksConfig: { role: "kiosk", products, registerState: openState, responses: { "/api/orders": { id: "o99", callNumber: "A-25", printing: false } } } satisfies Fixtures });
  await recordTones(page);
  await page.getByRole("button", { name: /焼きそば/ }).first().click();
  await page.getByRole("button", { name: /注文内容を確認する/ }).click();
  await page.getByRole("button", { name: "注文を確定する" }).click();
  await expect(page.getByText("A-25")).toBeVisible();
  await expect.poll(() => tones(page)).toEqual([523, 659, 784]);
});
