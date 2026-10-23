import { test, expect } from "@playwright/experimental-ct-react";
import { Shell } from "../src/components/ui";
import type { Fixtures } from "./mocks/fixtures";

test("通知音の待機・有効を表示し、ブラウザが停止したときも追従する", async ({ mount, page }) => {
  await page.evaluate(() => {
    class TestAudio extends EventTarget {
      state = "suspended";
      constructor() { super(); (window as unknown as { __statusAudio: TestAudio }).__statusAudio = this; }
      async resume() { this.state = "running"; this.dispatchEvent(new Event("statechange")); }
    }
    Object.defineProperty(window, "AudioContext", { configurable: true, value: TestAudio });
  });
  await mount(<Shell title="音の状態" subtitle="" manual="register"><p>画面内容</p></Shell>, { hooksConfig: { role: "cashier" } satisfies Fixtures });
  await expect(page.getByLabel("通知音：待機", { exact: true })).toBeVisible();
  await page.getByText("画面内容", { exact: true }).click();
  await expect(page.getByLabel("通知音：有効", { exact: true })).toBeVisible();
  await page.evaluate(() => {
    const audio = (window as unknown as { __statusAudio: EventTarget & { state: string } }).__statusAudio;
    audio.state = "suspended"; audio.dispatchEvent(new Event("statechange"));
  });
  await expect(page.getByLabel("通知音：待機", { exact: true })).toBeVisible();
  await page.keyboard.press("Shift");
  await expect(page.getByLabel("通知音：有効", { exact: true })).toBeVisible();
  expect(await page.evaluate(() => document.documentElement.scrollWidth > innerWidth)).toBe(false);
});

test("通知音に対応しないブラウザは非対応と表示する", async ({ mount, page }) => {
  await page.evaluate(() => {
    Object.defineProperty(window, "AudioContext", { configurable: true, value: undefined });
    Object.defineProperty(window, "webkitAudioContext", { configurable: true, value: undefined });
  });
  await mount(<Shell title="音の状態" subtitle="" manual="register"><p>画面内容</p></Shell>, { hooksConfig: { role: "cashier" } satisfies Fixtures });
  await expect(page.getByLabel("通知音：非対応", { exact: true })).toBeVisible();
});
