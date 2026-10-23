import { test, expect } from "@playwright/experimental-ct-react";
import type { Page } from "@playwright/test";
import { Shell } from "../src/components/ui";
import { Cashier } from "../src/components/cashier";
import { PickupMonitor } from "../src/components/monitor";
import { PaymentTerminal } from "../src/components/payment-terminal";
import { Kiosk } from "../src/components/kiosk";
import { Kitchen } from "../src/components/kitchen";
import { CustomerAlertNotices } from "../src/components/customer-alert-notices";
import { CashierNotices } from "../src/components/cashier-notices";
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

test("呼出表示：新規注文は電子音、調理完了はチャイム。起動時と再取得では鳴らさない", async ({ mount, page }) => {
  await mount(<Shell monitor fill title="呼出表示" subtitle=""><PickupMonitor/></Shell>, { hooksConfig: { role: "monitor", calls } satisfies Fixtures });
  await recordTones(page);
  expect(await tones(page)).toEqual([]);
  await page.locator("body").click({ position: { x: 5, y: 5 } });
  await expect(page.getByLabel("通知音：有効", { exact: true })).toBeVisible();
  await page.evaluate(() => { (window as unknown as { __tones: number[] }).__tones = []; });
  const added = { id: "new-order", callNumber: "A-99", status: "queued" as const, queuedAt: Date.now(), readyAt: null };
  await page.evaluate(calls => (window as unknown as { __updateFixtures: (value: unknown) => void }).__updateFixtures({ calls }), [...calls, added]);
  await expect.poll(() => tones(page)).toEqual([2093]);
  await page.evaluate(calls => (window as unknown as { __updateFixtures: (value: unknown) => void }).__updateFixtures({ calls }), [...calls, added]);
  expect(await tones(page)).toEqual([2093]);
  await page.evaluate(calls => (window as unknown as { __updateFixtures: (value: unknown) => void }).__updateFixtures({ calls }), [...calls, { ...added, status: "ready", readyAt: Date.now() }]);
  await expect.poll(() => tones(page)).toEqual([2093, 659, 523]);
});

test("重要な端末エラーは新しい通知だけ警告音を鳴らす", async ({ mount, page }) => {
  await page.clock.install();
  await mount(<CustomerAlertNotices/>, { hooksConfig: { role: "cashier", responses: { "/api/customer-alerts": { alerts: [] } } } satisfies Fixtures });
  await recordTones(page);
  await page.locator("body").click({ position: { x: 5, y: 5 } });
  await page.clock.runFor(100);
  const alerts = [{ id: "t", eventId: "error-1", source: "kiosk", message: "番号札の印刷に失敗しました", updatedAt: Date.now() }];
  await page.evaluate(alerts => (window as unknown as { __updateFixtures: (value: unknown) => void }).__updateFixtures({ responses: { "/api/customer-alerts": { alerts } } }), alerts);
  await page.clock.runFor(5500);
  await expect.poll(() => tones(page)).toEqual([880, 660, 880]);
  await page.clock.runFor(5500);
  expect(await tones(page)).toEqual([880, 660, 880]);
});

test("プリンタ未接続は警告音で知らせ、定期更新では繰り返さず、解消後の再発で鳴る", async ({ mount, page }) => {
  await page.clock.install();
  const props = { registerClosed: false, registerError: "", scanError: "", message: "", onDismissScan: () => {}, onDismissMessage: () => {}, onOpenOrder: () => {} };
  const printer = { id: "default", lastSeenAt: Date.now() - 300_000 };
  const component = await mount(<CashierNotices {...props} printers={[]}/>);
  await recordTones(page);
  expect(await tones(page)).toEqual([]);
  await page.locator("body").click({ position: { x: 5, y: 5 } });
  await page.clock.runFor(100);
  await component.update(<CashierNotices {...props} printers={[printer]}/>);
  await expect.poll(() => tones(page)).toEqual([880, 660, 880]);
  await page.clock.runFor(20_000);
  expect(await tones(page)).toEqual([880, 660, 880]);
  await component.update(<CashierNotices {...props} printers={[{ ...printer, lastSeenAt: Date.now() + 300_000 }]}/>);
  await component.update(<CashierNotices {...props} printers={[printer]}/>);
  await expect.poll(() => tones(page)).toEqual([880, 660, 880, 880, 660, 880]);
  await page.getByRole("button", { name: "お知らせを閉じる" }).click();
  await page.clock.runFor(20_000);
  expect(await tones(page)).toHaveLength(6);
});

test("読み取り音は大きな音量を保ち、コンプレッサーを通して出力する", async ({ mount, page }) => {
  await mount(<Shell tabbed fill title="受付・会計" subtitle="" manual="cashier"><Cashier/></Shell>, { hooksConfig: { path: "/cashier", orders, staff, currentStaff: clerk, registerState: openState } satisfies Fixtures });
  await page.evaluate(() => {
    const w = window as unknown as { __volumes: number[]; __compressors: number };
    w.__volumes = []; w.__compressors = 0;
    const gain = AudioContext.prototype.createGain, compressor = AudioContext.prototype.createDynamicsCompressor;
    AudioContext.prototype.createGain = function () { const node = gain.call(this); const set = node.gain.setValueAtTime.bind(node.gain); node.gain.setValueAtTime = (value, at) => { w.__volumes.push(value); return set(value, at); }; return node; };
    AudioContext.prototype.createDynamicsCompressor = function () { w.__compressors++; return compressor.call(this); };
  });
  await page.locator("body").click({ position: { x: 5, y: 5 } });
  await scan(page, "A-01");
  await expect.poll(() => page.evaluate(() => (window as unknown as { __volumes: number[] }).__volumes)).toContain(0.8);
  expect(await page.evaluate(() => (window as unknown as { __compressors: number }).__compressors)).toBe(1);
});
const tones = (page: Page) => page.evaluate(() => (window as unknown as { __tones: number[] }).__tones);
test("調理管理は新しい注文だけ音で知らせる", async ({ mount, page }) => {
  await mount(<Shell manual="kitchen" title="調理管理" subtitle="" fill><Kitchen/></Shell>, { hooksConfig: { role: "kitchen", orders } satisfies Fixtures });
  await recordTones(page);
  await page.locator("body").click({ position: { x: 5, y: 5 } });
  await expect(page.getByLabel("通知音：有効", { exact: true })).toBeVisible();
  expect(await tones(page)).toEqual([]);
  const next = [...orders, { ...orders[0], id: "new-kitchen", callNumber: "A-99", kitchenStatus: "queued" }];
  await page.evaluate(orders => (window as unknown as { __updateFixtures: (value: unknown) => void }).__updateFixtures({ orders }), next);
  await expect.poll(() => tones(page)).toEqual([2093]);
  await page.evaluate(orders => (window as unknown as { __updateFixtures: (value: unknown) => void }).__updateFixtures({ orders }), next);
  expect(await tones(page)).toEqual([2093]);
});
test("現金会計が成功したときに完了音を鳴らす", async ({ mount, page }) => {
  const order = orders.find(order => order.paymentStatus === "unpaid" && order.kitchenStatus === "queued")!;
  await mount(<Shell manual="cashier" title="受付・会計" subtitle="" fill><Cashier/></Shell>, { hooksConfig: { role: "cashier", path: "/cashier", orders: [order], staff, currentStaff: clerk, registerState: openState } satisfies Fixtures });
  await recordTones(page);
  await page.getByRole("button", { name: new RegExp(order.callNumber) }).first().click();
  await page.getByRole("button", { name: "現金でお会計", exact: true }).click();
  await page.getByRole("button", { name: "現金を受領・会計完了" }).click();
  await expect.poll(() => tones(page)).toEqual([523, 659, 784]);
});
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
  await expect.poll(() => tones(page)).toEqual([2093, 311, 233]);
  await scan(page, "https://pos.example.com/wait/A-01-KRCorder1abcdef");
  await expect.poll(() => tones(page)).toEqual([2093, 311, 233, 2093]);
  await scan(page, "CPN-ABCD-EFGH-JKMN");
  await expect.poll(() => tones(page)).toEqual([2093, 311, 233, 2093, 2093, 1047, 1568]);
});
test("呼出表示：通常操作で音が有効になり、専用のオンボタンは不要", async ({ mount, page }) => {
  await mount(<Shell manual="monitor" title="お受け取り番号" subtitle="受付へお越しください" monitor fill><PickupMonitor/></Shell>, { hooksConfig: { role: "monitor", calls } satisfies Fixtures });
  await recordTones(page);
  await expect(page.getByText(/音声案内/)).toHaveCount(0);
  await page.locator("body").click({ position: { x: 5, y: 5 } });
  await expect(page.getByLabel("通知音：有効", { exact: true })).toBeVisible();
  expect(await tones(page)).toEqual([]);
});
test("決済待機：依頼が届いたら3音で知らせる", async ({ mount, page }) => {
  await page.evaluate(() => Object.defineProperty(navigator, "userAgent", { configurable: true, value: "iPhone" }));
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
