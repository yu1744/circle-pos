import { test, expect } from "@playwright/experimental-ct-react";
import { StaffExit } from "../src/components/staff-exit";
import { StaffBar } from "../src/components/staff-bar";
import { clerk, staff } from "./data";
import { CouponCameraQrButton } from "../src/components/camera-qr";
import { couponCodeFromQr } from "../src/lib/coupons/domain";
import type { Fixtures } from "./mocks/fixtures";

async function mockCamera(page: import("@playwright/test").Page, code = "") {
  await page.evaluate(code => {
    const w = window as unknown as { __cameraCode: string; __cameraStopped: number; BarcodeDetector: unknown; __coupon?: string };
    w.__cameraCode = code; w.__cameraStopped = 0;
    Object.defineProperty(navigator.mediaDevices, "getUserMedia", { configurable: true, value: async (constraints: MediaStreamConstraints) => {
      (window as unknown as { __cameraConstraints: MediaStreamConstraints }).__cameraConstraints = constraints;
      const stream = new MediaStream();
      Object.defineProperty(stream, "getTracks", { value: () => [{ stop: () => w.__cameraStopped++ }] });
      return stream;
    } });
    Object.defineProperty(HTMLVideoElement.prototype, "readyState", { configurable: true, get: () => 4 });
    Object.defineProperty(HTMLVideoElement.prototype, "videoWidth", { configurable: true, get: () => 640 });
    HTMLMediaElement.prototype.play = async () => {};
    w.BarcodeDetector = class { async detect() { return w.__cameraCode ? [{ rawValue: w.__cameraCode }] : []; } };
  }, code);
}
test("担当者カードをカメラで確認し、読み取り後にカメラを止める", async ({ mount, page }) => {
  const badge = `KRCSTAFF-${"A".repeat(24)}`;
  await mockCamera(page, badge);
  await mount(<StaffExit/>, { hooksConfig: { role: "kiosk", responses: { "/api/staff/verify": { staffName: "相澤" } } } satisfies Fixtures });
  await page.getByRole("button", { name: "従業員", exact: true }).click();
  await page.getByRole("button", { name: "担当者QRをカメラで読み取る" }).click();
  await expect(page.getByRole("heading", { name: "相澤さん、操作を選んでください" })).toBeVisible();
  const posts = await page.evaluate(() => (window as unknown as { __posts: { path: string; body: unknown }[] }).__posts);
  expect(posts.find(post => post.path === "/api/staff/verify")?.body).toEqual({ badge });
  expect(await page.evaluate(() => (window as unknown as { __cameraStopped: number }).__cameraStopped)).toBeGreaterThan(0);
});
test("会計以外の担当者ダイアログでも内側カメラから登録できる", async ({ mount, page }) => {
  const badge = `KRCSTAFF-${"A".repeat(24)}`;
  await mockCamera(page, badge);
  await mount(<StaffBar/>, { hooksConfig: { path: "/register", role: "cashier", staff, currentStaff: null, responses: { "/api/staff/sign-in-badge": clerk } } satisfies Fixtures });
  await page.getByRole("button", { name: "担当者QRをカメラで読み取る" }).click();
  await expect(page.getByRole("status").filter({ hasText: `担当者カードで${clerk.staffName}さんに切り替えました。` })).toBeVisible();
  const recorded = await page.evaluate(() => ({
    posts: (window as unknown as { __posts: { path: string; body: unknown }[] }).__posts,
    constraints: (window as unknown as { __cameraConstraints: MediaStreamConstraints }).__cameraConstraints,
    stopped: (window as unknown as { __cameraStopped: number }).__cameraStopped,
  }));
  expect(recorded.posts.find(post => post.path === "/api/staff/sign-in-badge")?.body).toEqual({ badge });
  expect(recorded.constraints.video).toMatchObject({ facingMode: { ideal: "user" } });
  expect(recorded.stopped).toBeGreaterThan(0);
  await expect(page.getByRole("heading", { name: "担当者カードを読み取る" })).toHaveCount(0);
});
test("違うQRでは確定せず、閉じるとカメラを止め、再度開ける", async ({ mount, page }) => {
  await mockCamera(page, "wrong-code");
  await mount(<CouponCameraQrButton onRead={() => {}}/>);
  await page.getByRole("button", { name: "クーポンQRをカメラで読み取る" }).click();
  await expect(page.getByRole("alert")).toContainText("対象のQRコードではありません");
  await page.getByRole("button", { name: "カメラを閉じる" }).click();
  expect(await page.evaluate(() => (window as unknown as { __cameraStopped: number }).__cameraStopped)).toBeGreaterThan(0);
  await page.getByRole("button", { name: "クーポンQRをカメラで読み取る" }).click();
  await expect(page.getByRole("heading", { name: "クーポン券を読み取る" })).toBeVisible();
});
test("カメラを拒否した場合は案内を表示し、手入力に戻れる", async ({ mount, page }) => {
  await page.evaluate(() => { Object.defineProperty(navigator.mediaDevices, "getUserMedia", { configurable: true, value: async () => { throw new DOMException("denied", "NotAllowedError"); } }); });
  await mount(<StaffExit/>, { hooksConfig: { role: "kiosk" } satisfies Fixtures });
  await page.getByRole("button", { name: "従業員", exact: true }).click();
  await page.getByRole("button", { name: "担当者QRをカメラで読み取る" }).click();
  await expect(page.getByRole("alert")).toContainText("許可されていません");
  await page.getByRole("button", { name: "カメラを閉じる" }).click();
  await expect(page.getByRole("textbox", { name: "ID", exact: true })).toBeVisible();
});
