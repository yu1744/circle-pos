import { test, expect } from "@playwright/experimental-ct-react";
import type { Page } from "@playwright/test";
import Home from "../src/app/page";
import { Shell } from "../src/components/ui";
import { Cashier } from "../src/components/cashier";
import { RegisterManager } from "../src/components/register";
import { MenuManager } from "../src/components/menu-manager";
import { StaffManager } from "../src/components/staff";
import { StoreManager } from "../src/components/store-manager";
import { DeviceSettingsManager } from "../src/components/devices";
import { ReceiptIssuer } from "../src/components/receipts";
import { CouponManager } from "../src/components/coupons";
import { PermissionsManager } from "../src/components/permissions";
import { Kitchen } from "../src/components/kitchen";
import { Kiosk } from "../src/components/kiosk";
import { PickupMonitor } from "../src/components/monitor";
import { CustomerDisplay } from "../src/components/customer-display";
import { SurveyForm } from "../src/components/survey";
import { SurveyManager } from "../src/components/survey-manager";
import { TicketTrouble } from "../src/components/kiosk-ticket";
import type { Fixtures } from "./mocks/fixtures";
import { calls, events, manager, openState, orders, products, session, staff } from "./data";

const sizes = [
  [320, 568], [390, 844], [667, 375], [768, 1024], [1024, 768],
  [1180, 820], [1280, 720], [1440, 900], [1920, 1080],
] as const;

/** 横スクロールするタブは許可し、通常のボタンや入力欄が枠で切れていないか調べる。 */
async function horizontalClipping(page: Page) {
  return page.locator("button, input:not([type=hidden]), select, textarea, .terminal-card, .keypad").evaluateAll(elements => elements.flatMap(element => {
    const box = element.getBoundingClientRect();
    if (!box.width || !box.height || getComputedStyle(element).visibility === "hidden") return [];
    let left = 0, right = innerWidth;
    for (let parent = element.parentElement; parent; parent = parent.parentElement) {
      const style = getComputedStyle(parent);
      if (["auto", "scroll"].includes(style.overflowX) && parent.scrollWidth > parent.clientWidth + 1) return [];
      if (["hidden", "clip", "auto", "scroll"].includes(style.overflowX)) {
        const rect = parent.getBoundingClientRect();
        left = Math.max(left, rect.left); right = Math.min(right, rect.right);
      }
    }
    return box.left < left - 2 || box.right > right + 2
      ? [{ element: element.tagName, label: (element.getAttribute("aria-label") || element.textContent || element.getAttribute("name") || "").trim().slice(0, 65), left: Math.round(box.left), right: Math.round(box.right), available: [Math.round(left), Math.round(right)] }]
      : [];
  }));
}

const screens = [
  { name: "home", component: <Home/>, path: "/" },
  { name: "cashier", component: <Shell tabbed fill manual="cashier" title="受付・会計" subtitle=""><Cashier/></Shell>, path: "/cashier", prepare: async (page: Page) => { await page.locator(".order-row").first().click(); } },
  { name: "menu", component: <Shell tabbed fill manual="menu" title="メニュー管理" subtitle=""><MenuManager/></Shell>, path: "/menu", prepare: async (page: Page) => { await page.locator(".management-product").first().click(); } },
  { name: "register", component: <Shell tabbed fill manual="register" title="レジ点検・精算" subtitle=""><RegisterManager/></Shell>, path: "/register", prepare: async (page: Page) => { await page.getByRole("tab", { name: "点検", exact: true }).click(); } },
  { name: "staff", component: <Shell tabbed fill manual="staff" title="担当者管理" subtitle=""><StaffManager/></Shell>, path: "/staff" },
  { name: "store", component: <Shell tabbed fill manual="store" title="店舗情報" subtitle=""><StoreManager/></Shell>, path: "/store", prepare: async (page: Page) => { await page.getByLabel("見本の種類").selectOption("ticket"); } },
  { name: "devices", component: <Shell tabbed fill manual="devices" title="機器設定" subtitle=""><DeviceSettingsManager/></Shell>, path: "/devices" },
  { name: "receipts", component: <Shell tabbed fill manual="receipts" title="領収書" subtitle=""><ReceiptIssuer/></Shell>, path: "/receipts" },
  { name: "coupons", component: <Shell tabbed fill manual="coupons" title="クーポン" subtitle=""><CouponManager/></Shell>, path: "/coupons" },
  { name: "permissions", component: <Shell tabbed fill manual="permissions" title="権限" subtitle=""><PermissionsManager/></Shell>, path: "/permissions" },
  { name: "kitchen", component: <Shell fill manual="kitchen" title="調理管理" subtitle=""><Kitchen/></Shell>, path: "/kitchen" },
  { name: "kiosk", component: <Shell fill manual="kiosk" customerFacing title="セルフ注文" subtitle=""><Kiosk/></Shell>, path: "/kiosk" },
  { name: "monitor", component: <Shell monitor fill manual="monitor" title="呼出表示" subtitle=""><PickupMonitor/></Shell>, path: "/monitor" },
  { name: "customer-display", component: <Shell monitor fill manual="customerDisplay" title="お会計" subtitle=""><CustomerDisplay/></Shell>, path: "/customer-display" },
  { name: "kiosk-options", component: <Shell fill manual="kiosk" customerFacing title="セルフ注文" subtitle=""><Kiosk/></Shell>, path: "/kiosk", prepare: async (page: Page) => { await page.locator(".product-card").first().click(); await expect(page.getByRole("dialog")).toBeVisible(); } },
  { name: "staff-sign-in", component: <Shell monitor fill title="呼出表示" subtitle=""><PickupMonitor/></Shell>, path: "/monitor", prepare: async (page: Page) => { await page.getByRole("button", { name: "従業員", exact: true }).click(); } },
  { name: "printer-trouble", component: <Shell fill customerFacing manual="kiosk" title="セルフ注文" subtitle=""><TicketTrouble order={{ id: "o", callNumber: "A-01" }} problem="offline" onFinished={() => {}} onReprinted={() => {}}/></Shell>, path: "/kiosk", prepare: async (page: Page) => {
    await page.getByRole("button", { name: /スタッフ用/ }).click(); await page.getByRole("textbox", { name: "ID", exact: true }).fill("0001"); await page.getByRole("textbox", { name: "パス", exact: true }).fill("2468"); await page.getByRole("button", { name: "操作を選ぶ" }).click(); await expect(page.getByLabel("プリンタの状態", { exact: true })).toContainText("最終問い合わせ");
  } },
  { name: "survey", component: <Shell customerFacing title="ご利用アンケート" subtitle=""><SurveyForm/></Shell>, path: "/survey" },
  { name: "survey-results", component: <Shell tabbed manual="overview" title="アンケート" subtitle=""><SurveyManager/></Shell>, path: "/surveys" },
];

for (const [width, height] of sizes) for (const screen of screens) {
  test(`${screen.name} ${width}x${height}`, async ({ mount, page }, testInfo) => {
    await page.setViewportSize({ width, height });
    await page.emulateMedia({ reducedMotion: "reduce" });
    await mount(screen.component, { hooksConfig: {
      role: "admin", path: screen.path, products: products.map((product, index) => index === 0 ? { ...product, salePrice: 300, couponExcluded: true, options: [{ id: "choco", name: "チョコレート", price: 0 }, { id: "cream", name: "ホイップ", price: 50 }] } : product), orders, calls, staff, currentStaff: manager,
      registerState: openState, session, events,
      responses: { "/api/coupons": { coupons: [] }, "/api/surveys": { responses: [] }, "/api/staff/sign-in": { token: "a".repeat(64), staffName: "相澤" }, "/api/printer/status": { enabled: true, printers: [{ id: "default", lastSeenAt: Date.now() - 60000, waiting: 2, lastError: "EX_TIMEOUT", lastErrorAt: Date.now() - 60000 }] } },
      store: { name: "KRC 4A 模擬店", receiptMessage: "ご来店ありがとうございます。\nまたのお越しをお待ちしております。" },
      customerDisplay: { phase: "idle", updatedAt: Date.now() },
    } satisfies Fixtures });
    await page.evaluate(() => document.fonts.ready);
    if (screen.prepare) await screen.prepare(page);
    await expect(page.locator(".app")).toBeVisible();
    // ResizeObserverとページ送りが新しい表示枠に追従するのを待つ。
    await page.waitForTimeout(150);
    const issues = await horizontalClipping(page);
    await testInfo.attach("layout", { body: JSON.stringify({ width, height, issues }, null, 2), contentType: "application/json" });
    await page.screenshot({ path: testInfo.outputPath("layout.png") });
    expect.soft(issues, "通常のボタン・入力欄が横方向に切れていない").toEqual([]);
    const body = page.locator(".page-body");
    const bounds = await body.boundingBox();
    expect.soft(bounds!.height, "本文の操作領域が残っている").toBeGreaterThan(80);
    if (screen.name === "store") {
      const save = page.getByRole("button", { name: "店舗の情報を保存" });
      await save.scrollIntoViewIfNeeded();
      await expect.soft(save).toBeInViewport({ ratio: 1 });
    }
    if (screen.name === "menu") {
      const save = page.getByRole("button", { name: "商品を保存", exact: true });
      await save.scrollIntoViewIfNeeded();
      await expect.soft(save).toBeInViewport({ ratio: 1 });
    }
  });
}
