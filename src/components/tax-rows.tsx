import { yen } from "./ui";

type Tax = { rate: number; amount: number; tax: number };
/**
 * レシート・領収書の税率ごとの行。内税は「8%対象 ¥432（内消費税 ¥32）」、外税は税抜の対象額と、足した消費税を
 * 「8%対象 ¥400（消費税 ¥32）」と出す（どちらも taxBreakdown の amount は税込なので、外税は税を引いて対象額にする）。
 */
export function TaxRows({ taxes, exclusive = false }: { taxes: Tax[]; exclusive?: boolean }) {
  return <>{taxes.map(t => <tr key={t.rate} className="receipt-tax"><th>{t.rate}%対象{t.rate === 8 && "（軽減税率）"}</th>
    <td>{exclusive ? <>{yen(t.amount - t.tax)}（消費税 {yen(t.tax)}）</> : <>{yen(t.amount)}（内消費税 {yen(t.tax)}）</>}</td></tr>)}</>;
}
/** 外税のときだけ、合計の前に足した消費税の行を出す。 */
export function ExclusiveTaxRow({ taxes, exclusive }: { taxes: Tax[]; exclusive: boolean }) {
  return exclusive ? <tr><th>消費税</th><td>{yen(taxes.reduce((sum, t) => sum + t.tax, 0))}</td></tr> : null;
}
