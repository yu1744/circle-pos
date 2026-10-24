/**
 * Epson Server Direct Print（プリンタがサーバーに定期的に問い合わせて印刷する方式）のやり取り。
 * プリンタは GetRequest で印刷するものを取りに来て、印刷後に SetResponse で結果を送ってくる。
 * ここはサーバー・テストの両方から使う純粋な関数だけを置く。
 */
import type { StoreSettings } from "@/lib/store/domain";
import type { RasterImage } from "./raster";
export type { RasterImage } from "./raster";
/**
 * 番号札。price は単価（以前の印刷予約にはないので省略できる）。total を渡すと、品目の金額と合計（お受け取り時に払う額）を印字する。
 * discount は割引額（再印刷で割引を設定していたとき）。reference は問い合わせ用の注文番号、taxes は税率ごとの対象額と内消費税。
 */
export type TicketData = { callNumber: string; createdAt: number; items: { name: string; quantity: number; price?: number }[]; total?: number; discount?: number; waitMinutes: number | null; ready?: boolean; storeName?: string; qr?: string; reference?: string; taxes?: { rate: number; amount: number; tax: number }[]; exclusive?: boolean; subtotal?: number };
/** お客様に渡す紙（番号札・領収書・クーポン券）の末尾に入れる店舗の情報。 */
export type StoreInfo = { name: string; seller?: string; address: string[]; url: string; tel?: string; email?: string; contact?: string; receiptMessage?: string };
/** 領収書。金額や税額はサーバーで計算した値をそのまま印字する。 */
export type ReceiptData = {
  /** landscape は横向きの領収書（レシート紙に90度回して印字する）。なしはふつうのレシートの形。 */
  layout?: "landscape";
  /** 店名と登録番号は、印刷するときに店舗の情報（settings/store）から入れる（withStore）。 */
  storeName?: string; registrationNumber?: string; to: string; note: string; reissue: boolean;
  items: { name: string; quantity: number; amount: number; reduced: boolean }[];
  subtotal: number; discount: number; discountReason: string; total: number;
  /** 外税の注文（小計は税抜、合計に消費税を足している）。 */
  exclusive?: boolean;
  taxes: { rate: number; amount: number; tax: number }[];
  paidAt: number; method: string; reference: string; staffCode?: string;
};
/** 精算レポート。画面のレポートと同じ「項目・値」の並びを印字する。 */
export type ReportData = { storeName?: string; title: string; rows: [string, string][]; printedAt: number };
/** クーポン券。発行した枚数を1回の印刷で出し、1枚ごとに切る。 */
/** nextVisit … 購入時に自動で発券した券。発券した注文のお会計には使えないので、次回以降に使える旨を入れる。 */
export type CouponPrintData = { storeName?: string; label: string; note: string; validUntil: string; condition?: string; nextVisit?: boolean; immediate?: boolean; codes: string[] };
/** レシート（お買上げ明細）。received はお預かり（現金で受け取った額が分かるときだけ）。店名・登録番号は印刷するときに入れる。 */
export type SaleReceiptData = {
  storeName?: string; registrationNumber?: string; reissue: boolean;
  items: { name: string; quantity: number; amount: number; reduced: boolean }[];
  subtotal: number; discount: number; discountReason: string; total: number;
  exclusive?: boolean;
  taxes: { rate: number; amount: number; tax: number }[];
  paidAt: number; method: string; received?: number; reference: string; staffCode?: string;
};
/** 担当者カード（QR）。badge は QR に入れる合言葉。 */
export type StaffBadgeData = { storeName?: string; name: string; code: string; badge: string; issuedAt: number; reissue: boolean };
export type PrintJob = { kind: "ticket"; data: TicketData } | { kind: "receipt"; data: ReceiptData } | { kind: "report"; data: ReportData } | { kind: "coupons"; data: CouponPrintData } | { kind: "test"; data: { storeName?: string; requestedAt: number } } | { kind: "staffBadge"; data: StaffBadgeData } | { kind: "sale"; data: SaleReceiptData };

const escape = (text: string) => text.replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;").replace(/"/g, "&quot;");
const NEWLINE = "&#10;";
const yen = (amount: number) => `${amount < 0 ? "−" : ""}¥${Math.abs(amount).toLocaleString("ja-JP")}`;
const jst = (at: number) => new Intl.DateTimeFormat("ja-JP", { timeZone: "Asia/Tokyo", year: "numeric", month: "2-digit", day: "2-digit", hour: "2-digit", minute: "2-digit" }).format(at);

const document = (lines: string[]) => `<epos-print xmlns="http://www.epson-pos.com/schemas/2011/03/epos-print">${lines.join("")}</epos-print>`;
/** 80mm 紙・フォントAの1行の幅（半角48文字）。半角（ASCII・¥・半角カナ）以外は、×なども含めて全角の2文字分として数える。 */
export const LINE_WIDTH = 48;
/**
 * 紙の幅ごとの1行の文字数（フォントA）。80mm 紙は576ドットで48文字（既定）、58mm 紙は印字幅 420 ドットで35文字。
 * プリンタ本体の用紙幅の設定と合わせる（80mm 紙を入れていても、プリンタが 58mm の設定だと35文字で折り返す）。
 */
export function paperColumns(mm: string | undefined) { return mm?.trim() === "58" ? 35 : 48; }
const widthOf = (value: string) => [...value].reduce((sum, c) => sum + (/[\u0020-\u007e\u00a5\uff61-\uff9f]/.test(c) ? 1 : 2), 0);
/**
 * 1行に収まらない文を折り返す。プリンタに任せると「…くださ／い」のように1文字だけ次の行に残るので、
 * 行の長さがそろうように分け、句読点や閉じかっこは行の先頭に来ないよう前の行に付ける。
 */
export function wrapText(value: string, width: number) {
  const total = widthOf(value);
  if (total <= width) return [value];
  const target = Math.ceil(total / Math.ceil(total / width));
  const lines: string[] = []; let line = "";
  for (const c of value) {
    const closing = /[、。，．」』）)！？]/.test(c);
    if (line && widthOf(line + c) > target && !(closing && widthOf(line + c) <= width)) { lines.push(line); line = ""; }
    line += c;
  }
  if (line) lines.push(line);
  return lines.map(l => l.trimEnd());
}
/** 左に項目、右に値。収まらないときは値を次の行の右端に送る。 */
export function columns(label: string, value: string, width = LINE_WIDTH) {
  const gap = width - widthOf(label) - widthOf(value);
  return gap >= 1 ? label + " ".repeat(gap) + value : label + "\n" + " ".repeat(Math.max(0, width - widthOf(value))) + value;
}
/**
 * 印刷のオプション。columns は1行の文字数（紙の幅。paperColumns）。logo はプリンタに登録した NV ロゴのキー（key1, key2）、image はアプリに入れたロゴ画像（src/lib/printer/logo.ts）。
 * どのレシートも先頭にロゴを出す。優先はプリンタに登録したロゴ（送る量が少ない）→ ロゴ画像 → 店名。
 * store はお客様に渡す紙の末尾に入れる店舗の名前・住所・URL・電話。
 * poweredBy は末尾に小さく入れる「Powered by」とシステムの提供元（SoLaLabs）のロゴ・URL。
 * payments は番号札に出すお支払い方法のマーク。選択したものを用紙幅に合わせた画像列で渡す。
 */
export type PrintOptions = { logo?: [number, number] | null; image?: RasterImage | null; columns?: number; payments?: RasterImage[] | null; poweredBy?: { logo: RasterImage; address: string[]; url: string; message?: string } | null; store?: StoreInfo | null };
/** 白黒の点の画像（1ドット1ビット・左から右・1が黒、1行は幅/8バイト）。data は Base64。 */
/** 環境変数 EPSON_LOGO_KEY（例「48,48」）からロゴのキーを読む。キーは 32〜126 の数字2つ。 */
export function logoKeyOf(value: string | undefined): [number, number] | null {
  const match = value?.trim().match(/^(\d{2,3})\s*,\s*(\d{2,3})$/);
  if (!match) return null;
  const keys = [Number(match[1]), Number(match[2])] as [number, number];
  return keys.every(k => k >= 32 && k <= 126) ? keys : null;
}

/**
 * レシートの共通の型。上から「ロゴ（なければ店名）→ 白黒反転の帯に文書の名前 → 本文 → 店名と日時」の順にそろえる。
 * 帯は画面上部の藍の帯（暖簾）と対になるもので、どの紙かを遠目にも分かるようにする。
 * 区切りは「=」で文書の始まり・終わり、「-」で本文の中の区切りに使い分ける。
 */
function writer(options: PrintOptions = {}) {
  const lines: string[] = [];
  const width = options.columns ?? LINE_WIDTH;
  const raw = (value: string) => lines.push(value);
  // 横倍角の行は、1行に入る文字数が半分になる。
  const text = (value: string, attrs = "") => { for (const line of value.split("\n")) for (const part of wrapText(line, /dw="true"/.test(attrs) ? Math.floor(width / 2) : width)) lines.push(`<text lang="ja" smooth="true"${attrs}>${escape(part)}${NEWLINE}</text>`); };
  const cols = (label: string, value: string) => columns(label, value, width);
  const reset = () => raw('<text reverse="false" ul="false" em="false" dw="false" dh="false"/>');
  const align = (value: "left" | "center" | "right") => raw(`<text align="${value}"/>`);
  const rule = (char: "-" | "=" = "-") => text(char.repeat(width));
  const feed = (count = 1) => raw(`<feed line="${count}"/>`);
  const image = (value: RasterImage) => raw(`<image width="${value.width}" height="${value.height}" color="color_1" mode="mono">${value.data}</image>`);
  return {
    lines, raw, text, cols, rule, align, feed, reset, image,
    /** ロゴ（プリンタに登録したもの、なければロゴ画像）か店名。 */
    header(storeName = "") {
      align("center");
      if (options.logo) { raw(`<logo key1="${options.logo[0]}" key2="${options.logo[1]}"/>`); feed(); }
      else if (options.image) { image(options.image); feed(); }
      else if (storeName) { text(storeName, ' em="true" dw="true" dh="true"'); reset(); feed(); }
    },
    /** 白黒反転の帯。横倍角なので、1行の文字数の半分まで左右を空白で埋めて紙の幅いっぱいにする。 */
    band(title: string) {
      align("center");
      const pad = Math.max(0, Math.floor(width / 2) - widthOf(title));
      text(" ".repeat(Math.floor(pad / 2)) + title + " ".repeat(Math.ceil(pad / 2)), ' reverse="true" em="true" dw="true" dh="true"');
      reset(); feed();
    },
    /** 本文の小見出し。前に1行あけ、太字で区切る。 */
    section(title: string) { align("left"); feed(); text(`■ ${title}`, ' em="true"'); reset(); },
    /** 合計など、いちばん大事な金額。縦倍角・太字で、項目と金額を左右に並べる。 */
    total(label: string, value: string) { align("left"); text(cols(label, value), ' em="true" dh="true"'); reset(); },
    /**
     * 小計・割引・合計と、税率ごとの対象額・消費税。内税は合計の下に税率ごとの内税を出す。外税は「小計（税抜）」と「消費税」を
     * 合計の前に出し、税率ごとの行は税抜の対象額と消費税にする（amount は税込なので、外税は税を引いて対象額にする）。
     */
    amounts(r: { subtotal: number; discount: number; discountReason: string; total: number; taxes: { rate: number; amount: number; tax: number }[]; exclusive?: boolean }, totalLabel = "合計") {
      if (r.discount > 0 || r.exclusive) text(cols(r.exclusive ? "小計（税抜）" : "小計", yen(r.subtotal)));
      if (r.discount > 0) text(cols(`割引${r.discountReason ? `（${r.discountReason}）` : ""}`, yen(-r.discount)));
      if (r.exclusive) text(cols("消費税", yen(r.taxes.reduce((sum, t) => sum + t.tax, 0))));
      align("left"); text(cols(totalLabel, yen(r.total)), ' em="true" dh="true"'); reset();
      for (const t of r.taxes) if (t.amount) text(cols(`${t.rate}%対象${t.rate === 8 ? "（軽減）" : ""}`, r.exclusive ? `${yen(t.amount - t.tax)}（消費税 ${yen(t.tax)}）` : `${yen(t.amount)}（内税 ${yen(t.tax)}）`));
    },
    /** 下部。店名と日時をそろえる（ロゴを出したときも、発行元が分かるよう店名を入れる）。 */
    footer(storeName = "", label: string, at: number) {
      align("left"); rule("=");
      text(cols(label, jst(at)));
      if (storeName) { align("center"); text(storeName); }
    },
    /** 店舗の名前・住所・電話・メール・URL・担当（どの紙も末尾にそろえて入れる。一般的なレシートと同じく発行元を示す）。 */
    storeInfo() {
      const store = options.store;
      if (!store) return;
      align("left"); rule("="); align("center");
      if (store.name) { text(store.name, ' em="true"'); reset(); }
      if (store.seller) text(store.seller);
      for (const line of store.address) text(line);
      if (store.tel) text(`TEL ${store.tel}`);
      if (store.email) text(store.email);
      if (store.url) text(store.url);
      if (store.contact) text(`担当 ${store.contact}`);
    },
    /** 末尾に小さく「Powered by」と提供元のロゴ・住所・URL を入れる（フォントBの小さな字）。 */
    poweredBy() {
      if (options.store?.receiptMessage) { feed(); align("center"); text(options.store.receiptMessage); }
      if (!options.poweredBy) return;
      feed(); align("center");
      raw('<text font="font_b"/>'); text("Powered by");
      image(options.poweredBy.logo);
      // 店舗情報で入れた Powered by のメッセージは、ロゴのすぐ下に入れる（SoLaLabs の枠の中の文として）。
      if (options.poweredBy.message) text(options.poweredBy.message);
      for (const line of options.poweredBy.address) text(line);
      // 店舗の URL と同じなら、すぐ上に出ているので省く。
      if (!options.store?.url.includes(options.poweredBy.url)) text(options.poweredBy.url);
      raw('<text font="font_a"/>');
    },
    end() { feed(3); raw('<cut type="feed"/>'); return document(lines); },
  };
}

/** 番号札。呼出番号を大きく、品目・金額・合計と待ち時間の目安を添え、最後に待ち状況ページの QR を印字してカットする。 */
export function ticketXml(ticket: TicketData, options: PrintOptions = {}) {
  const w = writer(options);
  w.header(ticket.storeName);
  w.band("呼出番号");
  w.raw(`<text width="5" height="5" em="true">${escape(ticket.callNumber)}${NEWLINE}</text>`);
  w.raw('<text width="1" height="1" em="false"/>');
  w.text(`ご注文 ${jst(ticket.createdAt)}`);
  if (ticket.reference) w.text(`注文番号 ${ticket.reference}`);
  w.align("left"); w.rule("=");
  if (ticket.total === undefined) for (const item of ticket.items) w.text(`${item.name}  ×${item.quantity}`);
  else {
    // 品目ごとに数量と金額、最後にお受け取り時に払う合計。
    for (const item of ticket.items) w.text(w.cols(`${item.name} ×${item.quantity}`, item.price === undefined ? "" : yen(item.price * item.quantity)));
    w.rule();
    if (ticket.exclusive) w.amounts({ subtotal: ticket.subtotal ?? ticket.total + (ticket.discount ?? 0), discount: ticket.discount ?? 0, discountReason: "", total: ticket.total, taxes: ticket.taxes ?? [], exclusive: true }, "合計（税込）");
    else {
      if (ticket.discount) { w.text(w.cols("小計", yen(ticket.total + ticket.discount))); w.text(w.cols("割引", yen(-ticket.discount))); }
      w.total("合計（税込）", yen(ticket.total));
      for (const t of ticket.taxes ?? []) if (t.amount) w.text(w.cols(`${t.rate}%対象`, `${yen(t.amount)}（内消費税 ${yen(t.tax)}）`));
    }
  }
  w.rule("=");
  w.align("center");
  if (!ticket.ready && ticket.waitMinutes !== null) w.text(`調理完了まで 約${ticket.waitMinutes}分（目安）`);
  w.text(ticket.ready ? "商品をお渡しできます。レジへお越しください" : "番号が呼ばれたら受付へお越しください");
  w.text("お会計は商品のお受け取り時です", ' em="true"');
  w.reset();
  // 待っている間にお支払い方法を確かめられるよう、使えるカード・電子マネーを出す。
  if (options.payments?.length && options.payments.every(image => image.width <= (options.columns ?? LINE_WIDTH) * 12)) {
    w.feed();
    for (const image of options.payments) w.image(image);
  }
  // お客様のスマートフォンで読むと待ち状況のページが開き、受付の QR リーダーで読むとその注文が選ばれる。
  if (ticket.qr) { w.feed(); w.text("スマートフォンで読み取ると待ち状況の確認・アンケートへの回答ができます"); w.raw(`<symbol type="qrcode_model_2" level="level_m" width="5">${escape(ticket.qr)}</symbol>`); }
  w.storeInfo();
  w.poweredBy();
  return w.end();
}

/** 領収書（適格簡易請求書の記載事項：発行者名・登録番号・取引日・品目・税率ごとの対象額と税額）。 */
export function receiptXml(r: ReceiptData, options: PrintOptions = {}) {
  const w = writer(options);
  w.header(r.storeName);
  w.band(r.reissue ? "領収書（再発行）" : "領収書");
  w.align("left");
  // 宛名を空けたときは、お客様が手で書けるよう下線だけを引いて空ける（「上様」にはしない）。
  if (r.to.trim()) w.text(`${r.to} 様`, ' dw="true" dh="false"');
  else w.text(`${"　".repeat(Math.max(4, Math.floor((options.columns ?? LINE_WIDTH) / 4) - 2))}様`, ' dw="true" dh="false" ul="true"');
  w.reset();
  w.align("center");
  w.raw(`<text width="2" height="2" em="true">${escape(yen(r.total))}${NEWLINE}</text>`);
  w.raw('<text width="1" height="1" em="false"/>');
  w.text("（税込）");
  w.align("left");
  w.text(`但し ${r.note}`);
  w.text("上記正に領収いたしました");
  w.rule("=");
  for (const item of r.items) w.text(w.cols(`${item.name}${item.reduced ? " ※" : ""} ×${item.quantity}`, yen(item.amount)));
  w.rule();
  w.amounts(r);
  if (r.items.some(i => i.reduced)) w.text("※は軽減税率（8%）対象です。");
  w.rule();
  if (r.method) w.text(w.cols("お支払い", r.method));
  w.text(w.cols("番号", r.reference));
  if (r.staffCode) w.text(w.cols("担当", r.staffCode));
  w.footer("", "日時", r.paidAt);
  if (options.store) w.storeInfo();
  else { w.align("center"); w.text(r.storeName || "（店舗名未設定）", ' em="true"'); w.reset(); }
  // 登録番号は、適格請求書発行事業者として登録しているときだけ入れる（登録していない事業者は番号を書けない）。
  if (r.registrationNumber) { w.align("center"); w.text(`登録番号 ${r.registrationNumber}`); }
  w.poweredBy();
  return w.end();
}

/** 収入印紙が要る目安（受取書は、記載した税抜の金額が5万円以上のとき）。横向きの領収書に印紙を貼る枠を出す。 */
export const STAMP_THRESHOLD = 50_000;
/** 横向きの領収書の長さ（ドット。約150mm）。紙の幅（576ドット）が領収書の高さになる。 */
const LANDSCAPE_LENGTH = 1200;
const LANDSCAPE_HEIGHT = 576;
/**
 * 横向きの領収書（一般的な横長の領収書の形）。ページモードで印字の向きを90度回し、レシート紙を横にして読む形に組む。
 * 座標は回したあとの向き（x：紙の長さの方向 0〜1199、y：紙の幅の方向 0〜575。文字の y は文字の下端）。80mm 紙だけで使う。
 */
export function receiptLandscapeXml(r: ReceiptData, options: PrintOptions = {}) {
  const M = 40, H = LANDSCAPE_HEIGHT;
  // 用紙の幅は変えず、メッセージがある場合だけ送り方向に欄を追加する。
  const footerMessage = options.store?.receiptMessage ?? "";
  const message = footerMessage.split("\n").flatMap(line => wrapText(line, 48));
  const W = LANDSCAPE_LENGTH + (footerMessage ? 660 * Math.ceil(message.length / 20) : 0);
  const out: string[] = [];
  const dots = (value: string, scale = 1) => widthOf(value) * 12 * scale;
  const put = (x: number, y: number, value: string, attrs = "") => {
    out.push(`<position x="${Math.max(0, Math.round(x))}" y="${Math.round(y)}"/><text lang="ja" smooth="true"${attrs}>${escape(value)}</text>`);
    if (attrs) out.push('<text width="1" height="1" em="false" ul="false"/>');
  };
  const right = (y: number, value: string, attrs = "", scale = 1) => put(LANDSCAPE_LENGTH - M - dots(value, scale), y, value, attrs);
  const box = (x1: number, y1: number, x2: number, y2: number, style = "thin") => out.push(`<rectangle x1="${x1}" y1="${y1}" x2="${x2}" y2="${y2}" style="${style}"/>`);
  out.push(`<page><area x="0" y="0" width="${H}" height="${W}"/><direction dir="bottom_to_top"/>`);
  box(8, 8, W - 9, H - 9, "medium");
  // 上：表題と、番号・日付。
  put(M, 84, "領 収 書", ' width="2" height="2" em="true"');
  if (r.reissue) put(M + dots("領 収 書", 2) + 16, 84, "（再発行）");
  right(56, `No. ${r.reference}`);
  right(86, `日付 ${jst(r.paidAt)}`);
  // 宛名。空けたときは、お客様が手で書けるよう下線だけを引く（「上様」にはしない）。
  const to = r.to.trim(), big = dots(to, 2) <= 700;
  if (to) put(M, 168, to, big ? ' width="2" height="2"' : "");
  put(800, 168, "様", ' width="2" height="2"');
  out.push(`<line x1="${M}" y1="178" x2="860" y2="178" style="thin"/>`);
  // 金額は大きく、枠で囲む。
  const amount = `${yen(r.total)}-`;
  box(260, 200, 940, 300);
  put(284, 266, "金額");
  put(600 - dots(amount, 3) / 2, 280, amount, ' width="3" height="3" em="true"');
  put(940 - dots("（税込）") - 12, 290, "（税込）");
  put(M, 344, `但し ${r.note || "お品代として"}`);
  put(M, 374, "上記正に領収いたしました");
  // 下：収入印紙の枠（税抜5万円以上）・税率ごとの内訳・発行者。
  const taxSum = r.taxes.reduce((sum, t) => sum + t.tax, 0);
  let left = M;
  if (r.total - taxSum >= STAMP_THRESHOLD) { box(M, 406, M + 100, 546, "thin"); put(M + 26, 466, "収入"); put(M + 26, 496, "印紙"); left = M + 130; }
  let y = 430;
  put(left, y, "内訳");
  for (const t of r.taxes) if (t.amount) { y += 28; put(left, y, `${t.rate}%対象 ${yen(r.exclusive ? t.amount - t.tax : t.amount)}  消費税 ${yen(t.tax)}`); }
  if (r.method) { y += 28; put(left, y, `お支払い ${r.method}`); }
  const store = options.store;
  const issuer = [store?.name || r.storeName || "（店舗名未設定）", ...(store?.seller ? [store.seller] : []), ...(store?.address ?? []), ...(store?.tel ? [`TEL ${store.tel}`] : []), ...(r.registrationNumber ? [`登録番号 ${r.registrationNumber}`] : []), ...(r.staffCode ? [`担当 ${r.staffCode}`] : [])];
  issuer.forEach((line, index) => right(LANDSCAPE_HEIGHT - 24 - (issuer.length - 1 - index) * 28, line, index === 0 ? ' em="true"' : ""));
  if (footerMessage) message.forEach((line, index) => put(LANDSCAPE_LENGTH + 24 + Math.floor(index / 20) * 660, 48 + (index % 20) * 24, line));
  out.push("</page>", '<feed line="2"/>', '<cut type="feed"/>');
  return document(out);
}

/**
 * レシート（お買上げ明細）。宛名・但し書きのない、ふつうのお店のレシートの形。品目・小計・割引・合計・税率ごとの内消費税・
 * お支払い方法（現金はお預かり・お釣り）を入れる。登録番号を設定していれば、適格簡易請求書の記載事項もそろう。
 */
export function saleReceiptXml(r: SaleReceiptData, options: PrintOptions = {}) {
  const w = writer(options);
  w.header(r.storeName);
  w.band(r.reissue ? "レシート（再発行）" : "レシート");
  w.align("left");
  w.text(w.cols(jst(r.paidAt), `番号 ${r.reference}`));
  w.rule("=");
  for (const item of r.items) w.text(w.cols(`${item.name}${item.reduced ? " ※" : ""} ×${item.quantity}`, yen(item.amount)));
  w.rule();
  w.amounts(r);
  if (r.items.some(i => i.reduced)) w.text("※は軽減税率（8%）対象です。");
  w.rule();
  if (r.method) w.text(w.cols("お支払い", r.method));
  if (typeof r.received === "number" && r.received >= r.total) { w.text(w.cols("お預かり", yen(r.received))); w.text(w.cols("お釣り", yen(r.received - r.total))); }
  if (r.staffCode) w.text(w.cols("担当", r.staffCode));
  w.footer(options.store ? "" : r.storeName, "印刷日時", r.paidAt);
  w.storeInfo();
  if (r.registrationNumber) { w.align("center"); w.text(`登録番号 ${r.registrationNumber}`); }
  w.poweredBy();
  return w.end();
}

/**
 * 点検・精算・売上のレポート。項目と値を1行ずつ左右に並べる。
 * 値が空の行は小見出し（【税率別】・数えた金種など）として、前に1行あけて太字で出す。
 */
export function reportXml(r: ReportData, options: PrintOptions = {}) {
  const w = writer(options);
  w.header(r.storeName);
  w.band(r.title);
  w.align("left"); w.rule("=");
  // 画面用に作った値は全角の「￥」なので、桁をそろえるため半角の「¥」にする。
  const half = (value: string) => value.replace(/￥/g, "¥");
  for (const [label, value] of r.rows) {
    if (value === "") w.section(half(label).replace(/^【(.*)】$/, "$1"));
    else w.text(w.cols(half(label), half(value)));
  }
  // 店舗の情報を出すときは、店名はそこに入るので日時の下には重ねない。
  w.footer(options.store ? "" : r.storeName, "印刷日時", r.printedAt);
  w.storeInfo();
  w.poweredBy();
  return w.end();
}

/** テスト印刷。機器設定の画面から、つながっているか・ロゴや帯の見た目を確かめるのに使う。 */
export function testXml({ storeName, requestedAt }: { storeName?: string; requestedAt: number }, options: PrintOptions = {}) {
  const w = writer(options);
  w.header(storeName);
  w.band("テスト印刷");
  w.align("center");
  w.text("この紙が出ていれば、プリンタはつながっています。");
  w.footer(options.store ? "" : storeName, "印刷日時", requestedAt);
  w.storeInfo();
  w.poweredBy();
  return w.end();
}

/** クーポン券。割引を大きく、有効期限・使い方・QR とコードを入れ、1枚ごとにカットする。 */
export function couponsXml(c: CouponPrintData, options: PrintOptions = {}) {
  const w = writer(options);
  c.codes.forEach((code, index) => {
    w.header(c.storeName);
    w.band("クーポン");
    w.raw(`<text width="3" height="3" em="true">${escape(c.label)}${NEWLINE}</text>`);
    w.raw('<text width="1" height="1" em="false"/>');
    if (c.note) w.text(c.note);
    if (c.condition) w.text(c.condition, ' em="true"');
    if (c.nextVisit || c.immediate) {
      w.raw(`<text width="2" height="2" em="true">${c.immediate ? "この会計で" : "この会計では"}${NEWLINE}${c.immediate ? "使用できます" : "使用できません"}${NEWLINE}</text>`);
      w.raw('<text width="1" height="1" em="false"/>'); w.reset();
      if (c.nextVisit) w.text("次回以降のお買い上げでご利用ください。", ' em="true"');
    }
    w.text(`有効期限 ${c.validUntil.replace(/-/g, "/")} まで`, ' em="true"');
    w.reset();
    w.align("left"); w.rule("=");
    w.text("お会計のときに、番号札と一緒に\nスタッフへお渡しください。");
    w.text("1枚につき1回・1注文に限り使えます。\nほかの割引とは併用できません。");
    w.rule("=");
    w.align("center");
    w.raw(`<symbol type="qrcode_model_2" level="level_m" width="6">${escape(code)}</symbol>`);
    w.text(code);
    w.text(`${index + 1} / ${c.codes.length}`);
    w.storeInfo();
    w.poweredBy();
    if (index < c.codes.length - 1) { w.feed(3); w.raw('<cut type="feed"/>'); }
  });
  return w.end();
}

/** 担当者カード。名前とIDを大きく、会計の QR リーダーで読む QR を入れる。合言葉そのものは字では出さない（写し取られないように）。 */
/** 名札の1面の大きさ（ドット）。幅は紙いっぱい（約72mm）、高さは約55mm（一般的な名札の大きさ）。 */
export const BADGE_PANEL = { width: 576, height: 440 };
/**
 * 担当者カード（名札の形）。紙を真ん中で山折りにして、表に店名と名前、裏に切り替え用の QR が出るようにする。
 * 1面ずつページモードで組み、裏の面は180度回して印字する（山折りにして裏返したとき、上下が正しく読めるように）。
 * 合言葉は QR の中だけに入れ、字では出さない。名札として人に見えるので ID も出さない。
 */
export function staffBadgeXml(b: StaffBadgeData, options: PrintOptions = {}) {
  const { width: W, height: H } = BADGE_PANEL;
  const store = options.store?.name || b.storeName || "";
  const out: string[] = [];
  const dots = (value: string, scale = 1) => widthOf(value) * 12 * scale;
  const center = (y: number, value: string, scale = 1, attrs = "") => {
    out.push(`<position x="${Math.max(0, Math.round((W - dots(value, scale)) / 2))}" y="${y}"/><text lang="ja" smooth="true" width="${scale}" height="${scale}"${attrs}>${escape(value)}</text>`);
    out.push('<text width="1" height="1" em="false"/>');
  };
  // 名前は、幅に収まるいちばん大きい倍率で出す。
  const nameScale = [3, 2].find(scale => dots(b.name, scale) <= W - 48) ?? 1;
  // 表：店名・「スタッフ」・名前。下の辺が折り目。
  out.push(`<page><area x="0" y="0" width="${W}" height="${H}"/><direction dir="left_to_right"/>`);
  out.push(`<rectangle x1="8" y1="8" x2="${W - 9}" y2="${H - 1}" style="medium"/>`);
  if (store) center(76, store, dots(store, 2) <= W - 64 ? 2 : 1, ' em="true"');
  out.push(`<line x1="40" y1="104" x2="${W - 41}" y2="104" style="thin"/>`);
  center(150, "ス タ ッ フ");
  center(290, b.name, nameScale, ' em="true"');
  center(H - 32, b.reissue ? "担当者カード（再発行）" : "担当者カード");
  out.push("</page>");
  // 裏：QR。180度回して組む（折り目の側が、裏返したときの下になる）。
  out.push(`<page><area x="0" y="0" width="${W}" height="${H}"/><direction dir="right_to_left"/>`);
  out.push(`<rectangle x1="8" y1="1" x2="${W - 9}" y2="${H - 9}" style="medium"/>`);
  out.push(`<position x="${Math.round(W / 2 - 115)}" y="290"/><symbol type="qrcode_model_2" level="level_m" width="6">${escape(b.badge)}</symbol>`);
  center(340, "会計の画面で QR リーダーに読ませると、");
  center(370, "この担当者に切り替わります。");
  center(410, `${jst(b.issuedAt)} 発行・なくしたら責任者へ`);
  out.push("</page>", '<feed line="3"/>', '<cut type="feed"/>');
  return document(out);
}

/**
 * 印刷予約を Firestore に保存する形と、印刷するときの形の変換。Firestore は配列の中に配列を入れられないので、
 * レポートの行（[項目, 値]）は { label, value } にして保存し、印刷するときに戻す。
 */
export function storedJobData(job: PrintJob) {
  return job.kind === "report" ? { ...job.data, rows: job.data.rows.map(([label, value]) => ({ label, value })) } : job.data;
}
export function jobFromStored(kind: PrintJob["kind"], data: Record<string, unknown>): PrintJob {
  if (kind === "report" && Array.isArray(data.rows)) {
    const rows = (data.rows as unknown[]).map(row => Array.isArray(row) ? row as [string, string] : [String((row as { label?: unknown }).label ?? ""), String((row as { value?: unknown }).value ?? "")] as [string, string]);
    return { kind, data: { ...(data as ReportData), rows } };
  }
  return { kind, data } as PrintJob;
}

/** 店舗の情報（settings/store）を、レシートの末尾に入れる形にする。何も設定していなければ null（末尾の店舗の欄を出さない）。 */
export function toStoreInfo(store: StoreSettings): StoreInfo | null {
  if (!store.name && !store.seller && !store.address.length && !store.url && !store.tel && !store.email && !store.contact && !store.receiptMessage) return null;
  return { name: store.name, ...(store.seller ? { seller: store.seller } : {}), address: store.address, url: store.url, ...(store.tel ? { tel: store.tel } : {}), ...(store.email ? { email: store.email } : {}), ...(store.contact ? { contact: store.contact } : {}), ...(store.receiptMessage ? { receiptMessage: store.receiptMessage } : {}) };
}
/**
 * 印刷する直前に、店名と登録番号を今の店舗の情報で入れる（予約したときの値は使わない。店舗の情報を直したら、待っている分にも効く）。
 * 登録番号は領収書だけに入れる（登録していなければ空で、印字しない）。
 */
export function withStore(job: PrintJob, store: StoreSettings): PrintJob {
  if (job.kind === "receipt") return { kind: "receipt", data: { ...job.data, storeName: store.name, registrationNumber: store.registrationNumber } };
  if (job.kind === "sale") return { kind: "sale", data: { ...job.data, storeName: store.name, registrationNumber: store.registrationNumber } };
  return { ...job, data: { ...job.data, storeName: store.name } } as PrintJob;
}

export function jobXml(job: PrintJob, options: PrintOptions = {}) {
  if (job.kind === "coupons") return couponsXml(job.data, options);
  // 横向きは 80mm 紙のときだけ（58mm 紙は幅が足りないので、ふつうのレシートの形で出す）。
  if (job.kind === "receipt") return job.data.layout === "landscape" && (options.columns ?? LINE_WIDTH) >= LINE_WIDTH ? receiptLandscapeXml(job.data, options) : receiptXml(job.data, options);
  if (job.kind === "report") return reportXml(job.data, options);
  if (job.kind === "test") return testXml(job.data, options);
  if (job.kind === "staffBadge") return staffBadgeXml(job.data, options);
  if (job.kind === "sale") return saleReceiptXml(job.data, options);
  return ticketXml(job.data, options);
}

/** GetRequest への応答。印刷ジョブの ID を printjobid に入れ、結果の照合に使う。 */
export function printRequestXml(jobId: string, eposPrint: string) {
  return `<?xml version="1.0" encoding="utf-8"?>
<PrintRequestInfo Version="2.00"><ePOSPrint><Parameter><devid>local_printer</devid><timeout>10000</timeout><printjobid>${escape(jobId)}</printjobid></Parameter><PrintData>${eposPrint}</PrintData></ePOSPrint></PrintRequestInfo>`;
}

/**
 * SetResponse の ResponseFile から、ジョブごとの印刷結果を取り出す。
 * printjobid は <Parameter> 側、成否は <response success="..."> 側にあるので、<ePOSPrint> のまとまりごとに両方を探す。
 */
export function parsePrintResponse(xml: string) {
  const blocks = xml.match(/<ePOSPrint\b[\s\S]*?<\/ePOSPrint>/g) ?? [xml];
  return blocks.flatMap(block => {
    const jobId = block.match(/<printjobid>([^<]*)<\/printjobid>/)?.[1]?.trim() ?? "";
    const response = block.match(/<response\b[^>]*>/)?.[0] ?? "";
    return jobId ? [{ jobId, success: /success="true"/.test(response), code: response.match(/code="([^"]*)"/)?.[1] ?? "" }] : [];
  });
}

/** 送ったのに結果が返らないジョブを、この時間で送り直す（電源断・通信断のあと）。 */
export const PRINT_RETRY_MS = 60_000;
/** プリンタからの問い合わせがこの時間途絶えたら、画面に警告を出す。 */
export const PRINTER_STALE_MS = 60_000;
/**
 * 短い間隔で続くことを間引く。プリンタの問い合わせ間隔が1秒の設定でも、データベースを読む・書くのはこの間隔までにする
 * （問い合わせのたびに読み書きすると、1日で十数万回になって費用がかかる）。key（プリンタ）ごとに、前に通した時刻を覚える。
 */
export function createThrottle(intervalMs: number) {
  const last = new Map<string, number>();
  return (key: string, now: number) => {
    if (now - (last.get(key) ?? -Infinity) < intervalMs) return false;
    last.set(key, now);
    return true;
  };
}
/** 送り直しの上限。超えたら失敗として残す（無限に紙を出し続けないため）。 */
export const PRINT_MAX_ATTEMPTS = 3;
/** エラーをこの時間だけ画面に出し続ける（用紙を足したあとも残り続けないように）。 */
export const PRINTER_ERROR_SHOW_MS = 10 * 60_000;
/**
 * 画面に出すプリンタの状態。off は機器設定でオフ、none は一度も問い合わせてきていない（未設定・未接続）。
 * 複数台あるときは、いちばん悪い状態を返す。
 */
export function printerState(printers: { lastSeenAt: number; lastError?: string; lastErrorAt?: number }[], enabled: boolean, now: number): "off" | "none" | "stale" | "error" | "ok" {
  if (!enabled) return "off";
  if (!printers.length) return "none";
  if (printers.some(p => now - p.lastSeenAt > PRINTER_STALE_MS)) return "stale";
  if (printers.some(p => p.lastError && p.lastErrorAt && now - p.lastErrorAt < PRINTER_ERROR_SHOW_MS)) return "error";
  return "ok";
}
