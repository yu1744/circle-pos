import { test } from "node:test";
import assert from "node:assert/strict";
import { columns, jobXml, parsePrintResponse, printerState, printRequestXml, receiptXml, reportXml, ticketXml } from "../src/lib/printer/epson";
import { callNumberFromQr, deviceSettingsOf, orderIdFromQr, scannedChar, ticketQr } from "../src/lib/devices/domain";

const ticket = { callNumber: "A-25", createdAt: Date.parse("2026-10-19T12:00:00+09:00"), items: [{ name: "焼きそば", quantity: 2 }, { name: "ラムネ", quantity: 1 }], waitMinutes: 12, storeName: "模擬店<A&B>" };
test("番号札には呼出番号を大きく、品目・待ち時間・注意書きを入れて最後にカットする", () => {
  const xml = ticketXml(ticket);
  assert.match(xml, /<epos-print xmlns="http:\/\/www\.epson-pos\.com\/schemas\/2011\/03\/epos-print">/);
  assert.match(xml, /<text width="5" height="5" em="true">A-25&#10;<\/text>/);
  assert.match(xml, /焼きそば  ×2/);
  assert.match(xml, /約12分/);
  assert.match(xml, /2026\/10\/19 12:00/);
  assert.ok(xml.endsWith('<cut type="feed"/></epos-print>'));
  assert.ok(xml.includes("模擬店&lt;A&amp;B&gt;"), "記号はXMLとして変換する");
  assert.ok(!ticketXml({ ...ticket, waitMinutes: null }).includes("目安"), "目安がないときは出さない");
});
test("印刷要求にはジョブIDを入れて、結果と照合できるようにする", () => {
  const xml = printRequestXml("job-1", "<epos-print/>");
  assert.match(xml, /^<\?xml version="1\.0" encoding="utf-8"\?>/);
  assert.match(xml, /<printjobid>job-1<\/printjobid>/);
  assert.match(xml, /<PrintData><epos-print\/><\/PrintData>/);
});
test("印刷結果からジョブごとの成否を取り出す", () => {
  const response = `<?xml version="1.0" encoding="utf-8"?><PrintResponseInfo Version="2.00">
    <ePOSPrint><Parameter><devid>local_printer</devid><printjobid>job-1</printjobid></Parameter><PrintResponse><response success="true" code="" status="251658262" battery="0" xmlns="http://www.epson-pos.com/schemas/2011/03/epos-print"></response></PrintResponse></ePOSPrint>
    <ePOSPrint><Parameter><devid>local_printer</devid><printjobid>job-2</printjobid></Parameter><PrintResponse><response success="false" code="EPTR_REC_EMPTY" status="0"/></PrintResponse></ePOSPrint>
  </PrintResponseInfo>`;
  assert.deepEqual(parsePrintResponse(response), [{ jobId: "job-1", success: true, code: "" }, { jobId: "job-2", success: false, code: "EPTR_REC_EMPTY" }]);
  assert.deepEqual(parsePrintResponse(""), []);
});

test("番号札に QR を入れるときは、カットの前に QR を印字する", () => {
  const xml = ticketXml({ ...ticket, qr: "KRCabc123" });
  assert.match(xml, /<symbol type="qrcode_model_2" level="level_m" width="5">KRCabc123<\/symbol><feed line="3"\/><cut type="feed"\/>/);
  assert.ok(!ticketXml(ticket).includes("<symbol"), "QR を使わないときは入れない");
});
test("左右に並べる行は、全角を2文字分として48桁にそろえ、収まらなければ値を次の行の右端に送る", () => {
  assert.equal(columns("合計", "¥700"), "合計" + " ".repeat(48 - 4 - 4) + "¥700");
  assert.equal(columns("焼きそば ×2", "¥800").length, 48 - 6 + 1, "×は全角として数える");
  const long = columns("あ".repeat(23), "¥10,000");
  assert.equal(long, "あ".repeat(23) + "\n" + " ".repeat(48 - 7) + "¥10,000");
});
test("領収書には宛名・金額・税率ごとの内訳・登録番号を入れ、再発行はわかるようにする", () => {
  const receipt = { storeName: "模擬店", registrationNumber: "T1234567890123", to: "上様", note: "お品代として", reissue: true,
    items: [{ name: "焼きそば", quantity: 2, amount: 800, reduced: true }], subtotal: 800, discount: 100, discountReason: "クーポン", total: 700,
    taxes: [{ rate: 8, amount: 700, tax: 51 }], paidAt: Date.parse("2026-10-19T12:00:00+09:00"), method: "現金", reference: "A-25／abcdefghij", staffName: "相澤" };
  const xml = receiptXml(receipt);
  assert.match(xml, /領収書（再発行）/);
  assert.match(xml, /上様 様/);
  assert.match(xml, /¥700&#10;/);
  assert.match(xml, /焼きそば ※ ×2 +¥800/);
  assert.match(xml, /割引（クーポン） +−¥100/);
  assert.match(xml, /8%対象（軽減） +¥700（内税 ¥51）/);
  assert.match(xml, /登録番号 T1234567890123/);
  assert.ok(xml.endsWith('<cut type="feed"/></epos-print>'));
  assert.ok(!receiptXml({ ...receipt, reissue: false, discount: 0 }).includes("割引"), "割引がなければ小計・割引の行は出さない");
});
test("精算レポートとテスト印刷は、どちらも項目を並べて最後にカットする", () => {
  const report = reportXml({ storeName: "", title: "精算レポート", rows: [["過不足", "−¥100"]], printedAt: Date.parse("2026-10-19T21:00:00+09:00") });
  assert.match(report, /過不足 +−¥100/);
  assert.match(report, /印刷日時/);
  assert.ok(report.endsWith('<cut type="feed"/></epos-print>'));
  assert.match(jobXml({ kind: "test", data: { storeName: "", requestedAt: 0 } }), /テスト印刷/);
  assert.match(jobXml({ kind: "ticket", data: ticket }), /A-25/);
});
test("プリンタの状態は、オフ・未接続・途絶え・エラー・接続中の順に決める", () => {
  const now = 1_000_000;
  assert.equal(printerState([{ lastSeenAt: now }], false, now), "off");
  assert.equal(printerState([], true, now), "none");
  assert.equal(printerState([{ lastSeenAt: now - 120_000 }], true, now), "stale");
  assert.equal(printerState([{ lastSeenAt: now, lastError: "EPTR_REC_EMPTY", lastErrorAt: now - 60_000 }], true, now), "error");
  assert.equal(printerState([{ lastSeenAt: now, lastError: "EPTR_REC_EMPTY", lastErrorAt: now - 20 * 60_000 }], true, now), "ok", "古いエラーは出し続けない");
});
test("番号札の QR から注文IDを取り出す。ほかの QR は受け付けない", () => {
  const id = "0123456789abcdef";
  assert.equal(orderIdFromQr(ticketQr(id)), id);
  assert.equal(orderIdFromQr(" KRC" + id + "\n"), id);
  assert.equal(orderIdFromQr("https://example.com"), null);
  assert.equal(orderIdFromQr("KRC"), null);
  assert.equal(ticketQr(id, "https://pos.example.com/"), `https://pos.example.com/wait/KRC${id}`, "待ち状況ページの URL にする");
  assert.equal(orderIdFromQr(ticketQr(id, "https://krc-pos.example.com")), id, "URL でも末尾の KRC＋注文ID を読む");
  assert.equal(orderIdFromQr(`https*//krc-pos.example.com/wait/KRC${id}`), id, "配列の違いで記号が変わっても読める");
  assert.deepEqual(deviceSettingsOf(undefined), { printer: true, qrReader: true }, "設定がなければどちらも使う");
  assert.deepEqual(deviceSettingsOf({ printer: false }), { printer: false, qrReader: true });
});
test("呼出番号だけの QR（A-01・A01・01）から番号を取り出す。番号札の QR やほかの文字は受け付けない", () => {
  assert.equal(callNumberFromQr("01"), 1);
  assert.equal(callNumberFromQr("A-20"), 20);
  assert.equal(callNumberFromQr("a20\n"), 20);
  assert.equal(callNumberFromQr("A-100"), 100);
  assert.equal(callNumberFromQr("KRC0123456789abcdef"), null);
  assert.equal(callNumberFromQr("https://example.com"), null);
  assert.equal(callNumberFromQr("A-"), null);
  assert.equal(callNumberFromQr("12345"), null, "5桁以上は呼出番号ではない");
});
test("QR リーダーのキーは、日本語入力がオン（key が Process）でも押されたキーの位置から文字を戻す", () => {
  assert.equal(scannedChar({ key: "5", code: "Digit5", shiftKey: false }), "5");
  assert.equal(scannedChar({ key: "Process", code: "Digit0", shiftKey: false }), "0");
  assert.equal(scannedChar({ key: "Process", code: "Numpad7", shiftKey: false }), "7");
  assert.equal(scannedChar({ key: "Process", code: "KeyK", shiftKey: true }), "K");
  assert.equal(scannedChar({ key: "Process", code: "KeyA", shiftKey: false }), "a");
  assert.equal(scannedChar({ key: "Process", code: "Minus", shiftKey: false }), "-");
  assert.equal(scannedChar({ key: "Shift", code: "ShiftLeft", shiftKey: true }), null, "Shift だけでは文字にしない");
  assert.equal(scannedChar({ key: "Enter", code: "Enter", shiftKey: false }), null);
});
