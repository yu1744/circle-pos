"use client";
import { ConfirmDialog, yen } from "./ui";

const signed = (amount: number) => amount === 0 ? yen(0) : `${amount > 0 ? "+" : "−"}${yen(Math.abs(amount))}`;

/** 精算のときだけ出す数字。Square は入力したときだけ（使っていない営業では空欄のまま精算できる）。 */
export type CloseFigures = { carryOver: number; square: { reported: number; recorded: number } | null };

/**
 * 点検・精算を記録する直前の確認（「これで確定して良いですか」）。
 * 過不足がなくても、枚数の打ち間違いや繰越準備金の入れ間違いに気づけるよう、記録する数字を並べて見せる。
 * 過不足があるときは、先に「数え直す」を既定にした確認を出し、「このまま記録・精算する」を選んだあとにこれを出す（確認は2回）。
 * 記録した点検・精算は直せないので、取り消しは「戻って直す」にし、入力した枚数はそのまま残す。
 */
export function RecordConfirmDialog({ open, action, busy, cash, close, onCancel, onConfirm }: { open: boolean; action: "点検" | "精算"; busy: boolean; cash: { counted: number; expected: number }; close?: CloseFigures; onCancel: () => void; onConfirm: () => void }) {
  const difference = cash.counted - cash.expected;
  const squareDifference = close?.square ? close.square.reported - close.square.recorded : 0;
  return <ConfirmDialog open={open} title={action === "点検" ? "この内容で点検を記録しますか？" : "この内容で精算して営業を締めますか？"} confirmLabel="これで確定する" cancelLabel="戻って直す" busy={busy} compact onCancel={onCancel} onConfirm={onConfirm}>
    <dl className="register-diff" aria-label="現金"><div><dt>実現金残高</dt><dd>{yen(cash.counted)}</dd></div><div><dt>理論在高</dt><dd>{yen(cash.expected)}</dd></div><div className={difference ? "mismatch strong" : "strong"}><dt>過不足</dt><dd>{signed(difference)}</dd></div></dl>
    {close && <dl className="register-diff" aria-label="繰越と預入"><div><dt>繰越準備金</dt><dd>{yen(close.carryOver)}</dd></div><div className="strong"><dt>銀行預入金</dt><dd>{yen(cash.counted - close.carryOver)}</dd></div></dl>}
    {close?.square && <dl className="register-diff" aria-label="Square"><div><dt>Squareアプリ</dt><dd>{yen(close.square.reported)}</dd></div><div><dt>システム</dt><dd>{yen(close.square.recorded)}</dd></div><div className={squareDifference ? "mismatch strong" : "strong"}><dt>Square差額</dt><dd>{signed(squareDifference)}</dd></div></dl>}
    {action === "点検"
      ? <p>確定すると点検を記録し、点検レポートをレシートプリンタで印刷します（使えないときは画面から印刷）。記録した点検は直せません。</p>
      : <p>確定すると営業を締め、精算後は金額を直せません。会計とセルフ注文が止まり、再開するにはレジ開けが必要です。精算レポートはレシートプリンタで印刷します（使えないときは画面から印刷）。</p>}
  </ConfirmDialog>;
}
