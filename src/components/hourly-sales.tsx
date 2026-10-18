"use client";
import { useState } from "react";
import type { SalesReport } from "@/lib/sales/domain";
import { yen } from "./ui";

export function HourlySales({ report }: { report: SalesReport }) {
  const [date, setDate] = useState(report.from);
  const [selectedHour, setSelectedHour] = useState(0);
  const validDate = date >= report.from && date <= report.to;
  const hours = Array.from({ length: 24 }, (_, hour) => report.hourly.find(row => row.date === date && row.hour === hour) ?? { date, hour, amount: 0, count: 0, cash: 0, square: 0 });
  const maximum = Math.max(1, ...hours.map(row => row.amount));
  const selected = hours[selectedHour];
  return <section className="management-panel">
    <div className="section-title"><h2>1時間ごとの売上</h2><label>表示日<input type="date" value={date} min={report.from} max={report.to} onChange={event => setDate(event.target.value)}/></label></div>
    <p>会計完了時刻（日本時間）で集計。棒を選ぶと内訳を表示します。</p>
    {validDate ? <>
      <p className="hourly-scale">売上（税込）／グラフ上端：{yen(maximum === 1 && !hours.some(row => row.amount) ? 0 : maximum)}</p>
      <div className="table-scroll"><div className="hourly-chart" role="group" aria-label={`${date}の時間別売上グラフ`}>
        {hours.map(row => <button type="button" key={row.hour} className="hourly-column" aria-pressed={selectedHour === row.hour} aria-label={`${row.hour}時〜${row.hour + 1}時：${yen(row.amount)}、${row.count}件`} onClick={() => setSelectedHour(row.hour)}>
          <span className="hourly-track"><span className="hourly-bar" style={{ height: `${row.amount / maximum * 100}%` }}/></span>
          <span className="hourly-label">{row.hour}時</span>
        </button>)}
      </div></div>
      <p className="hourly-detail" aria-live="polite">{date} {selected.hour}:00〜{selected.hour + 1}:00：<strong>{yen(selected.amount)}</strong> ／ {selected.count}件 ／ 現金 {yen(selected.cash)} ／ Square {yen(selected.square)}</p>
      <details><summary>時間別の数値一覧</summary><div className="table-scroll"><table className="management-table"><thead><tr><th>時間帯</th><th>売上</th><th>会計件数</th><th>現金</th><th>Square</th></tr></thead><tbody>{hours.map(row => <tr key={row.hour}><th>{row.hour}:00〜{row.hour + 1}:00</th><td>{yen(row.amount)}</td><td>{row.count}</td><td>{yen(row.cash)}</td><td>{yen(row.square)}</td></tr>)}</tbody></table></div></details>
    </> : <p role="status">集計期間内の日付を選んでください。</p>}
  </section>;
}
