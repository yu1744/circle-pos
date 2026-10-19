import { test } from "node:test";
import assert from "node:assert/strict";
import { parsePrintResponse, printRequestXml, ticketXml } from "../src/lib/printer/epson";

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
