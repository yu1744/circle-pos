import { test } from "node:test";
import assert from "node:assert/strict";
import { STAFF_BADGE_LENGTH, STAFF_BADGE_PREFIX, staffBadgeCode, staffBadgeFromQr, staffBadgeSignInSchema } from "../src/lib/staff/domain";
import { couponCodeFromQr } from "../src/lib/coupons/domain";
import { callNumberFromQr, orderIdFromQr } from "../src/lib/devices/domain";
import { jobFromStored, jobXml, staffBadgeXml, storedJobData } from "../src/lib/printer/epson";

const badge = staffBadgeCode(Uint8Array.from({ length: 32 }, (_, i) => i * 7));

test("担当者カードの合言葉は KRCSTAFF- と、読み間違えやすい文字を除いた英大文字・数字24文字", () => {
  assert.match(badge, new RegExp(`^${STAFF_BADGE_PREFIX}[A-HJKMNP-Z2-9]{${STAFF_BADGE_LENGTH}}$`));
  assert.notEqual(staffBadgeCode(Uint8Array.from({ length: 32 }, (_, i) => i * 7 + 1)), badge);
});

test("QR リーダーが小文字にしたり前後に空白を付けたりしても読める。ほかの QR は担当者カードとみなさない", () => {
  assert.equal(staffBadgeFromQr(badge), badge);
  assert.equal(staffBadgeFromQr(` ${badge.toLowerCase()}\n`), badge);
  for (const other of ["CPN-AAAA-BBBB-CCCC", "https://x/wait/A-09-KRCabc", "A-09", "09", `${badge}X`, `X${badge}`, "KRCSTAFF-", badge.slice(0, -1)]) assert.equal(staffBadgeFromQr(other), null, other);
  // 担当者カードは番号札・クーポンと取り違えない。
  assert.equal(couponCodeFromQr(badge), null);
  assert.equal(orderIdFromQr(badge), null);
  assert.equal(callNumberFromQr(badge), null);
});

test("切り替えの入力は合言葉を大文字にそろえ、担当者カードでなければ断る", () => {
  assert.deepEqual(staffBadgeSignInSchema.parse({ badge: badge.toLowerCase() }), { badge });
  assert.equal(staffBadgeSignInSchema.safeParse({ badge: "A-09" }).success, false);
  assert.equal(staffBadgeSignInSchema.safeParse({ badge, staffId: "x" }).success, false);
});

test("担当者カードの印刷：山折りの名札。表に店名と名前、裏に180度回した QR。合言葉と ID は字では出さない", () => {
  const data = { storeName: "模擬店", name: "山田", code: "0001", badge, issuedAt: Date.parse("2026-10-22T10:00:00+09:00"), reissue: false };
  const xml = staffBadgeXml(data, { columns: 48 });
  assert.match(xml, /担当者カード/);
  assert.match(xml, />模擬店</);
  assert.match(xml, /width="3" height="3" em="true">山田</, "名前は大きく");
  assert.ok(!xml.includes("0001"), "名札として人に見えるので ID は出さない");
  // 表は普通の向き、裏は180度回す（山折りにして裏返したとき、上下が正しく読める）。QR は裏の面にある。
  const [front, back] = xml.split("</page>");
  assert.match(front, /<direction dir="left_to_right"\/>/);
  assert.match(back, /<direction dir="right_to_left"\/>/);
  assert.ok(front.includes("山田") && !front.includes("<symbol"));
  assert.ok(back.includes(`<symbol type="qrcode_model_2" level="level_m" width="6">${badge}</symbol>`));
  assert.match(staffBadgeXml({ ...data, name: "とても長い名前の担当者さん" }), /width="1" height="1" em="true">とても長い名前の担当者さん</, "幅に収まらない名前は小さくする");
  assert.equal(xml.split(badge).length - 1, 1, "合言葉は QR の中だけ");
  assert.match(staffBadgeXml({ ...data, reissue: true }), /担当者カード（再発行）/);
  const job = { kind: "staffBadge" as const, data };
  assert.equal(jobXml(jobFromStored(job.kind, storedJobData(job) as Record<string, unknown>)), jobXml(job), "保存して取り出しても同じ");
});
