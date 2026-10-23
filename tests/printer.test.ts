import { test } from "node:test";
import assert from "node:assert/strict";
import { columns, createThrottle, jobFromStored, jobXml, storedJobData, type PrintJob, logoKeyOf, paperColumns, wrapText, parsePrintResponse, printerState, printRequestXml, receiptXml, reportXml, ticketXml } from "../src/lib/printer/epson";
import { callNumberFromQr, deviceSettingsOf, orderIdFromQr, scannedChar, ticketQr } from "../src/lib/devices/domain";
import { RECEIPT_LOGOS } from "../src/lib/printer/logo";
import { POWERED_BY } from "../src/lib/printer/powered-by";
/** テスト用の店舗ロゴ（本物の店舗ロゴはリポジトリに置かず、店舗情報でアップロードする）。 */
const RECEIPT_LOGO = { width: 16, height: 2, data: "//8AAA==" };
import { checkRows, closeReceiptRows } from "../src/lib/register/domain";
import { salesRows, summarizeSales } from "../src/lib/sales/domain";
import { PAYMENT_BRANDS } from "../src/lib/printer/payments";
import { paymentRows } from "../src/lib/printer/payment-layout";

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
    taxes: [{ rate: 8, amount: 700, tax: 51 }], paidAt: Date.parse("2026-10-19T12:00:00+09:00"), method: "現金", reference: "A-25／abcdefghij", staffCode: "0001" };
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
test("番号札の QR は、待ち状況ページの URL に呼出番号と注文IDを入れ、レジでは両方を取り出せる", () => {
  const id = "0123456789abcdef";
  const qr = ticketQr(id, "https://pos.example.com/", "A-09");
  assert.equal(qr, `https://pos.example.com/wait/A-09-KRC${id}`);
  assert.equal(orderIdFromQr(qr), id);
  assert.equal(callNumberFromQr(qr), 9);
  assert.equal(callNumberFromQr(`https*//pos.example.com/wait/A-09-KRC${id}`), 9, "配列の違いで記号が変わっても番号を読める");
  assert.equal(callNumberFromQr(ticketQr(id, "", "A-123")), 123, "APP_ORIGIN がないときも読める");
  assert.equal(callNumberFromQr(ticketQr(id, "https://pos.example.com")), null, "以前の番号札（番号なし）は番号を持たない");
  assert.equal(orderIdFromQr(ticketQr(id, "https://pos.example.com")), id, "以前の番号札も注文IDで読める");
});
test("番号札に品目ごとの金額と合計（お受け取り時に払う額）を入れる", () => {
  const xml = ticketXml({ ...ticket, items: [{ name: "焼きそば", quantity: 2, price: 400 }, { name: "ラムネ", quantity: 1, price: 150 }], total: 950 });
  assert.match(xml, new RegExp(`焼きそば ×2 +¥800`));
  assert.match(xml, /ラムネ ×1 +¥150/);
  assert.match(xml, /合計（税込） +¥950/);
  assert.ok(!xml.includes("割引"), "割引がなければ出さない");
  const discounted = ticketXml({ ...ticket, items: [{ name: "焼きそば", quantity: 2, price: 400 }], total: 700, discount: 100 });
  assert.match(discounted, /小計 +¥800/);
  assert.match(discounted, /割引 +−¥100/);
  assert.match(discounted, /合計（税込） +¥700/);
  for (const line of discounted.match(/>[^<]*&#10;</g) ?? []) assert.ok([...line].length < 60, "1行に収める");
});
test("レシートは、ロゴ（登録していれば）か店名、白黒反転の帯、本文、店名と日時の順にそろえる", () => {
  const xml = reportXml({ storeName: "模擬店", title: "点検レポート", rows: [["過不足", "−¥100"], ["数えた金種", ""], ["¥1,000 × 3枚", "¥3,000"], ["【税率別】", ""]], printedAt: Date.parse("2026-10-19T21:00:00+09:00") });
  assert.match(xml, /<text lang="ja" smooth="true" em="true" dw="true" dh="true">模擬店&#10;/, "ロゴがなければ店名を大きく");
  assert.match(xml, /reverse="true"[^>]*> +点検レポート +&#10;/, "帯は反転して紙の幅いっぱい");
  assert.match(xml, /■ 数えた金種/, "値が空の行は小見出し");
  assert.match(xml, /■ 税率別&#10;/, "【】は外す");
  assert.ok(!xml.includes("<logo"));
  const withLogo = ticketXml({ ...ticket, total: 950 }, { logo: [48, 49] });
  assert.match(withLogo, /^<epos-print[^>]*><text align="center"\/><logo key1="48" key2="49"\/>/, "ロゴを先頭に出す");
  assert.match(withLogo, /合計（税込）/);
  assert.match(withLogo, /reverse="true"[^>]*> +呼出番号 +&#10;/);
});
test("ロゴのキーは「48,48」の形で、32〜126 の数字2つだけを受け付ける", () => {
  assert.deepEqual(logoKeyOf("48,48"), [48, 48]);
  assert.deepEqual(logoKeyOf(" 32 , 126 "), [32, 126]);
  for (const value of [undefined, "", "48", "31,48", "48,127", "a,b", "48,48,48"]) assert.equal(logoKeyOf(value), null, String(value));
});
test("レポートの全角の「￥」は半角にして、桁をそろえる", () => {
  const xml = reportXml({ storeName: "", title: "点検レポート", rows: [["釣銭準備金", "￥30,000"]], printedAt: 0 });
  assert.ok(xml.includes(columns("釣銭準備金", "¥30,000")));
  assert.ok(!xml.includes("￥"));
});
test("ロゴ画像は白黒の点の画像として先頭に印刷し、プリンタに登録したロゴがあればそちらを優先する", () => {
  assert.equal(RECEIPT_LOGO.width % 8, 0, "1行をバイト単位で送るため、幅は8の倍数");
  assert.equal(Buffer.from(RECEIPT_LOGO.data, "base64").length, RECEIPT_LOGO.width / 8 * RECEIPT_LOGO.height, "データの量が幅×高さと合う");
  const xml = reportXml({ storeName: "模擬店", title: "精算レポート", rows: [], printedAt: 0 }, { image: RECEIPT_LOGO });
  assert.match(xml, new RegExp(`^<epos-print[^>]*><text align="center"/><image width="${RECEIPT_LOGO.width}" height="${RECEIPT_LOGO.height}" color="color_1" mode="mono">[A-Za-z0-9+/=]+</image>`));
  assert.ok(!xml.includes('dw="true" dh="true">模擬店'), "ロゴがあれば先頭に店名を大きく出さない");
  assert.match(xml, /模擬店&#10;<\/text><feed line="3"\/>/, "店名は下部に出す");
  const nv = reportXml({ storeName: "", title: "精算レポート", rows: [], printedAt: 0 }, { logo: [48, 48], image: RECEIPT_LOGO });
  assert.ok(nv.includes('<logo key1="48" key2="48"/>') && !nv.includes("<image"), "登録したロゴを優先");
});
test("58mm の設定（35文字）では、区切り線・左右の行・帯をその幅に合わせ、収まらない文は行の長さをそろえて折り返す", () => {
  assert.equal(paperColumns(undefined), 48, "指定がなければ 80mm 紙");
  assert.equal(paperColumns("58"), 35);
  const xml = ticketXml({ ...ticket, items: [{ name: "NOBUYA DEBUG", quantity: 1, price: 47400 }], total: 47400 }, { columns: 35 });
  assert.ok(xml.includes(`>${"=".repeat(35)}&#10;`) && !xml.includes("=".repeat(36)), "区切り線は35文字");
  assert.ok(xml.includes(columns("NOBUYA DEBUG ×1", "¥47,400", 35)), "品目と金額を35文字に並べる");
  assert.match(xml, /reverse="true"[^>]*> {4,5}呼出番号 {4,5}&#10;/, "帯は横倍角で17文字分");
  const texts = [...xml.matchAll(/<text ([^>]*)>([^<]*)&#10;<\/text>/g)].filter(([, attrs]) => !/width="[2-9]"/.test(attrs));
  for (const [, attrs, body] of texts) {
    const width = [...body.replace(/&amp;/g, "&")].reduce((sum, c) => sum + (/[ -~¥｡-ﾟ]/.test(c) ? 1 : 2), 0) * (/dw="true"/.test(attrs) ? 2 : 1);
    assert.ok(width <= 35, `「${body}」が35文字を超えない（${width}）`);
  }
  const wrapped = wrapText("番号が呼ばれたら受付へお越しください", 35);
  assert.equal(wrapped.join(""), "番号が呼ばれたら受付へお越しください");
  assert.ok(wrapped.length === 2 && wrapped.every(line => [...line].length >= 8), `1文字だけ次の行に残さず、行の長さをそろえる（${wrapped.join("／")}）`);
  assert.deepEqual(wrapText("お会計のときに、番号札と一緒にスタッフへお渡しください。", 35).every(line => !/^[、。]/.test(line)), true, "句読点を行の先頭にしない");
});
test("番号札に、選択したお支払い方法のマークを用紙幅に合わせて入れる", () => {
  const payments = paymentRows();
  for (const image of payments) {
    assert.ok(image.width <= 576 && image.width % 8 === 0, "80mm 紙の幅（576ドット）に収まり、8の倍数");
    assert.equal(Buffer.from(image.data, "base64").length, image.width / 8 * image.height);
  }
  const xml = ticketXml({ ...ticket, total: 950 }, { columns: 48, payments });
  assert.equal(xml.match(/<image /g)?.length, payments.length);
  assert.ok(!xml.includes("PiTaPa"), "PiTaPa の注意書きは出さない");
  assert.ok(xml.indexOf("お会計は商品のお受け取り時です") < xml.indexOf("<image "), "お会計の案内のあとに出す");
  assert.ok(!ticketXml({ ...ticket, total: 950 }, { columns: 35, payments }).includes("<image "), "紙幅を超える画像は出さない");
  const narrow = paymentRows(["visa", "jcb", "suica"], 420);
  assert.ok(ticketXml(ticket, { columns: 35, payments: narrow }).includes("<image "), "58mm 紙も紙幅に合わせれば印字できる");
  assert.ok(!ticketXml({ ...ticket, total: 950 }, { columns: 48 }).includes("<image "), "渡さなければ出さない");
});

test("アクセプタンスマークの全解除・選択・順序・画像サイズ", () => {
  assert.deepEqual(paymentRows([]), []);
  assert.notDeepEqual(paymentRows(["visa"]), paymentRows(["jcb"]));
  assert.deepEqual(paymentRows(["suica", "visa"]), paymentRows(["visa", "suica"]));
  for (const image of Object.values(PAYMENT_BRANDS)) assert.equal(Buffer.from(image.data, "base64").length, image.width / 8 * image.height);
  for (const width of [420, 576]) for (const row of paymentRows(undefined, width)) {
    assert.equal(row.width, Math.floor(width / 8) * 8);
    assert.equal(Buffer.from(row.data, "base64").length, row.width / 8 * row.height);
    assert.ok(Buffer.from(row.data, "base64").some(byte => byte !== 0), "空白画像ではない");
  }
});
test("プリンタの問い合わせは、プリンタごとに間隔をあけて通す（データベースの読み書きを間引く）", () => {
  const allow = createThrottle(3_000);
  assert.equal(allow("a", 0), true);
  assert.equal(allow("a", 1_000), false, "1秒後は通さない");
  assert.equal(allow("b", 1_000), true, "別のプリンタは別に数える");
  assert.equal(allow("a", 2_999), false);
  assert.equal(allow("a", 3_000), true, "3秒たてば通す");
});
test("印刷予約は Firestore に保存できる形にする（配列の中に配列・undefined を入れない）。取り出して印刷すると元と同じ", () => {
  /** Firestore が受け付けない値を探す。 */
  const problems = (value: unknown, path = "data", inArray = false): string[] => {
    if (value === undefined) return [`${path} が undefined`];
    if (Array.isArray(value)) return inArray ? [`${path} は配列の中の配列`] : value.flatMap((v, i) => problems(v, `${path}[${i}]`, true));
    if (value && typeof value === "object") return Object.entries(value).flatMap(([k, v]) => problems(v, `${path}.${k}`, false));
    return [];
  };
  const session = { id: "r1", status: "closed" as const, openedAt: 0, openedBy: "u", openingFloat: 30000, cashSales: 1000, cashRefunds: 0, payIn: 0, payOut: 0, squareSales: 500, salesCount: 2, refundCount: 0, closedAt: 1, counted: 31000, expected: 31000, difference: 0, carryOver: 30000, deposit: 1000, denominations: { "10000": 3, "1000": 1 } };
  const report = { ...summarizeSales([], 0, 1), cancellations: [], from: "2026-10-22", to: "2026-10-22", generatedAt: 0 };
  const jobs: PrintJob[] = [
    { kind: "report", data: { storeName: "模擬店", title: "点検レポート", rows: checkRows(session, { createdAt: 0, amount: 31000, expected: 31000, difference: 0, staffName: "相澤", denominations: session.denominations }), printedAt: 0 } },
    { kind: "report", data: { storeName: "模擬店", title: "精算レポート", rows: closeReceiptRows(session), printedAt: 0 } },
    { kind: "report", data: { storeName: "模擬店", title: "売上レポート", rows: salesRows(report), printedAt: 0 } },
    { kind: "ticket", data: { ...ticket, items: [{ name: "焼きそば", quantity: 2, price: 400 }], total: 800, qr: "https://x/wait/A-25-KRCabc" } },
    { kind: "coupons", data: { storeName: "模擬店", label: "¥100引き", note: "", validUntil: "2026-10-25", condition: "", codes: ["CPN-AAAA-BBBB-CCCC"] } },
    { kind: "test", data: { storeName: "模擬店", requestedAt: 0 } },
  ];
  for (const job of jobs) {
    const stored = JSON.parse(JSON.stringify(storedJobData(job)));
    assert.deepEqual(problems(storedJobData(job)), [], `${job.kind}（${"title" in job.data ? job.data.title : ""}）を保存できる`);
    assert.equal(jobXml(jobFromStored(job.kind, stored)), jobXml(job), `${job.kind} は取り出して印刷しても同じ`);
  }
  // 以前の形（行が配列のまま）で残っている予約も印刷できる。
  assert.equal(jobXml(jobFromStored("report", { storeName: "", title: "精算レポート", rows: [["過不足", "¥0"]], printedAt: 0 })), jobXml({ kind: "report", data: { storeName: "", title: "精算レポート", rows: [["過不足", "¥0"]], printedAt: 0 } }));
});
test("どのレシートも末尾に小さく「Powered by」と SoLaLabs のロゴ・住所・URL を入れ、先頭は店舗のロゴにする", () => {
  const options = { image: RECEIPT_LOGO, poweredBy: POWERED_BY, columns: 48 };
  const xmls = [
    ticketXml({ ...ticket, total: 800, qr: "https://x/wait/A-25-KRCabc" }, options),
    reportXml({ storeName: "模擬店", title: "点検レポート", rows: [], printedAt: 0 }, options),
    jobXml({ kind: "test", data: { storeName: "", requestedAt: 0 } }, options),
    jobXml({ kind: "coupons", data: { storeName: "", label: "¥100引き", note: "", validUntil: "2026-10-25", codes: ["CPN-AAAA-BBBB-CCCC", "CPN-DDDD-EEEE-FFFF"] } }, options),
  ];
  for (const xml of xmls) {
    assert.match(xml, new RegExp(`^<epos-print[^>]*><text align="center"/><image width="${RECEIPT_LOGO.width}" height="${RECEIPT_LOGO.height}"`), "先頭は店舗のロゴ");
    assert.match(xml, new RegExp(`<text font="font_b"/><text [^>]*>Powered by&#10;</text><image width="${RECEIPT_LOGOS.poweredBy.width}"[^>]*>[^<]*</image><text [^>]*>〒150-0043 東京都渋谷区道玄坂1丁目10番8号&#10;</text><text [^>]*>渋谷道玄坂東急ビル2F−C&#10;</text><text [^>]*>solalabs\\.jp&#10;</text><text font="font_a"/>`));
    assert.ok(xml.lastIndexOf("Powered by") > xml.lastIndexOf("<symbol") , "QR より後（いちばん下）");
  }
  assert.equal(xmls[3].match(/Powered by/g)?.length, 2, "クーポン券は1枚ごとに入れる");
  assert.ok(!ticketXml(ticket).includes("Powered by"), "渡さなければ出さない");
});
test("お客様に渡す紙には、店舗の名前・住所・URL を入れ、番号札には注文番号と税率ごとの内消費税を入れる", () => {
  const store = { name: "サンプル店", address: ["〒000-0000 東京都架空区見本町1-2-3", "見本ビル2F"], url: "https://example.com" };
  const xml = ticketXml({ ...ticket, items: [{ name: "焼きそば", quantity: 2, price: 400 }], total: 800, reference: "abcdef0123", taxes: [{ rate: 8, amount: 800, tax: 59 }, { rate: 10, amount: 0, tax: 0 }] }, { columns: 48, store });
  assert.match(xml, /注文番号 abcdef0123/);
  assert.match(xml, /8%対象 +¥800（内消費税 ¥59）/);
  assert.ok(!xml.includes("10%対象"), "対象額のない税率は出さない");
  for (const text of ["サンプル店", "〒000-0000 東京都架空区見本町1-2-3", "見本ビル2F", "https://example.com"]) assert.ok(xml.includes(`${text}&#10;`), text);
  assert.ok(!xml.includes("TEL"), "電話は指定したときだけ");
  assert.match(ticketXml({ ...ticket, total: 800 }, { store: { ...store, tel: "03-0000-0000" } }), /TEL 03-0000-0000/);
  const receipt = receiptXml({ storeName: "サンプル店", registrationNumber: "T1234567890123", to: "上様", note: "お品代として", reissue: false, items: [], subtotal: 0, discount: 0, discountReason: "", total: 0, taxes: [], paidAt: 0, method: "現金", reference: "A-25", staffCode: "" }, { store });
  assert.ok(receipt.indexOf("見本ビル2F") < receipt.indexOf("登録番号"), "領収書は発行元の住所のあとに登録番号");
  // 点検・精算・売上のレポートとテスト印刷も、末尾をそろえて店舗の情報を入れる（店名は重ねない）。
  for (const paper of [reportXml({ storeName: "サンプル店", title: "点検レポート", rows: [], printedAt: 0 }, { store, image: RECEIPT_LOGO }), jobXml({ kind: "test", data: { storeName: "サンプル店", requestedAt: 0 } }, { store, image: RECEIPT_LOGO })]) {
    for (const text of ["〒000-0000 東京都架空区見本町1-2-3", "見本ビル2F", "https://example.com"]) assert.ok(paper.includes(`${text}&#10;`), text);
    assert.equal(paper.match(/サンプル店&#10;/g)?.length, 1, "店名は末尾の1回だけ（先頭はロゴ）");
  }
});
test("Powered by の URL は、店舗の URL と同じなら重ねて出さない", () => {
  const poweredBy = POWERED_BY;
  const same = ticketXml({ ...ticket, total: 800 }, { poweredBy, store: { name: "サンプル店", address: [], url: "https://solalabs.jp" } });
  assert.equal(same.match(/solalabs\.jp/g)?.length, 1);
  const other = ticketXml({ ...ticket, total: 800 }, { poweredBy, store: { name: "模擬店", address: [], url: "https://example.com" } });
  assert.match(other, />solalabs\.jp&#10;/);
});
