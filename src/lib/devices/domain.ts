import { z } from "zod";
import { staffTokenSchema } from "@/lib/staff/domain";

/**
 * 周辺機器を使うかどうか（全端末共通。settings/devices に置く）。
 * printer  … レシートプリンタ。オフのときは番号札を印刷せず、領収書・精算レポートは端末の印刷（AirPrint など）を使う。
 * qrReader … レジの QR リーダー。オフのときは会計画面で読み取りを受け付けない（番号札の QR はお客様の待ち状況の確認にも使うので、印刷は続ける）。
 * 設定がまだないときは、どちらも使う。
 */
export type DeviceSettings = { printer: boolean; qrReader: boolean };
export const DEFAULT_DEVICE_SETTINGS: DeviceSettings = { printer: true, qrReader: true };
export const deviceSettingsOf = (data: Partial<DeviceSettings> | undefined): DeviceSettings => ({ printer: data?.printer !== false, qrReader: data?.qrReader !== false });
export const deviceSettingsSchema = z.object({ printer: z.boolean(), qrReader: z.boolean(), staffToken: staffTokenSchema });

/**
 * 番号札の QR の中身。お客様がスマートフォンで読むと待ち状況のページ（/wait/A-09-KRC<注文ID>）が開き、
 * レジの QR リーダーで読むと、呼出番号（A-09）と注文IDを取り出してその注文を選ぶ。
 * リーダーはキーボードとして文字を送るので、配列の違い（JIS／US）で「:」などが変わっても読めるよう、
 * 末尾の「呼出番号-KRC＋英数字の注文ID」だけを使う（英数字と「-」は配列が違っても変わらない）。
 * APP_ORIGIN がないときは URL にせず「A-09-KRC＋注文ID」だけにする。呼出番号を渡さないときは以前の形（KRC＋注文ID）。
 */
export const ticketQr = (orderId: string, origin = "", callNumber = "") => {
  const ticket = `${callNumber ? `${callNumber}-` : ""}KRC${orderId}`;
  return origin ? `${origin.replace(/\/$/, "")}/wait/${ticket}` : ticket;
};
export function orderIdFromQr(text: string) {
  const match = text.trim().match(/KRC([A-Za-z0-9]{1,128})$/i);
  return match ? match[1] : null;
}

/**
 * QR から呼出番号の数字を取り出す（A-09 なら 9）。番号札の QR（URL）と、呼出番号だけの QR（「A-01」「A01」「01」）を読む。
 * 以前の番号札（KRC＋注文IDだけ）やほかの文字は null。
 */
export function callNumberFromQr(text: string) {
  const value = text.trim();
  // 番号札の QR（…/wait/A-09-KRC<注文ID>）からは、末尾の呼出番号を取り出す。
  const ticket = value.match(/(?:^|[^A-Za-z0-9])[A-Za-z]-?(\d{1,4})-KRC[A-Za-z0-9]{1,128}$/);
  if (ticket) return Number(ticket[1]);
  const match = value.match(/^(?:[A-Za-z]-?)?(\d{1,4})$/);
  return match ? Number(match[1]) : null;
}
/**
 * QR リーダーが送ったキーの文字。リーダーはキーボードとして1文字ずつ送ってくる。
 * Windows で日本語入力（IME）がオンだと、key が "Process" になって文字が分からないので、押されたキーの位置（code）から戻す。
 * 呼出番号と「KRC＋注文ID」が読めればよいので、英数字と「-」「/」「.」だけを扱う。
 */
export function scannedChar(event: { key: string; code: string; shiftKey: boolean }) {
  if (event.key.length === 1) return event.key;
  const digit = /^(?:Digit|Numpad)(\d)$/.exec(event.code);
  if (digit) return digit[1];
  const letter = /^Key([A-Z])$/.exec(event.code);
  if (letter) return event.shiftKey ? letter[1] : letter[1].toLowerCase();
  return ({ Minus: "-", NumpadSubtract: "-", Slash: "/", NumpadDivide: "/", Period: ".", NumpadDecimal: "." } as Record<string, string>)[event.code] ?? null;
}
