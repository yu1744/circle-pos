import { test } from "node:test";
import assert from "node:assert/strict";
import { readRequestText, RequestBodyTooLarge } from "../src/lib/request-body";
import { surveySubmissionSchema } from "../src/lib/surveys/domain";
import { orderIdFromQr } from "../src/lib/devices/domain";
import { loginUserSchema } from "../scripts/lib/create-user";
import { TERMINAL_SCREENS } from "../src/lib/screens";

const response = { requestId: "00000000-0000-4000-8000-000000000001", department: "it", rating: 5, comment: "" };
test("実回答は番号札が必須で、不正な番号札と未知の項目を拒否する", () => {
  for (const ticket of [undefined, "", "A-01", "../../orders/other"]) assert.equal(surveySubmissionSchema.safeParse({ ...response, ticket }).success, false);
  assert.equal(surveySubmissionSchema.safeParse({ ...response, ticket: "KRCorder1", extra: true }).success, false);
  const ids = ["KRCorder1", "A-01-KRCorder1", "https://example.com/wait/A-01-KRCorder1"].map(ticket => orderIdFromQr(surveySubmissionSchema.parse({ ...response, ticket }).ticket!));
  assert.deepEqual(ids, ["order1", "order1", "order1"]);
});
test("お客様表示と決済待機は会計と別のロールで登録・表示する", () => {
  for (const [href, role] of [["/customer-display", "customerDisplay"], ["/pay", "payment"]]) {
    assert.equal(TERMINAL_SCREENS.find(screen => screen.href === href)?.role, role);
    assert.equal(loginUserSchema.safeParse({ email: "terminal@example.com", password: "secret123", role }).success, true);
  }
});
test("本文の上限はUTF-8のバイト数で判定し、分割された日本語も正しく読む", async () => {
  const bytes = new TextEncoder().encode("あいう");
  const stream = new ReadableStream({ start(c) { c.enqueue(bytes.slice(0, 2)); c.enqueue(bytes.slice(2)); c.close(); } });
  const request = new Request("https://example.com", { method: "POST", body: stream, duplex: "half" } as RequestInit);
  assert.equal(await readRequestText(request, 9), "あいう");
  await assert.rejects(readRequestText(new Request("https://example.com", { method: "POST", body: "あいう" }), 8), RequestBodyTooLarge);
});
test("Content-Lengthが偽装・省略されても上限を超えたストリームを中断する", async () => {
  let cancelled = false;
  const stream = new ReadableStream({ pull(c) { c.enqueue(new Uint8Array(8)); }, cancel() { cancelled = true; } });
  const request = new Request("https://example.com", { method: "POST", body: stream, headers: { "Content-Length": "1" }, duplex: "half" } as RequestInit);
  await assert.rejects(readRequestText(request, 10), RequestBodyTooLarge);
  assert.equal(cancelled, true);
});
test("宣言された本文が上限を超える場合は読み始めない", async () => {
  const request = new Request("https://example.com", { method: "POST", body: "abc", headers: { "Content-Length": "100" } });
  await assert.rejects(readRequestText(request, 10), RequestBodyTooLarge);
  assert.equal(request.bodyUsed, false);
});
