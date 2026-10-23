"use client";
import { createContext, useCallback, useContext, useEffect, useId, useLayoutEffect, useMemo, useRef, useState, useSyncExternalStore, type ReactNode } from "react";
import { Delete } from "lucide-react";

/**
 * 画面上のテンキー。PC・タブレットではOSのキーボードを出さず、決まった位置のテンキーで数字を入れる。
 * スマートフォン幅ではテンキーを出さず、OSの数字キーボードに任せる（画面が狭く、テンキーを置く場所がないため）。
 * 物理キーボードからの入力はどちらでもそのまま使える。
 */
const WIDE = "(min-width: 1001px) and (min-height: 600px)";
function subscribe(callback: () => void) {
  const query = window.matchMedia(WIDE);
  query.addEventListener("change", callback);
  return () => query.removeEventListener("change", callback);
}
export function useKeypadEnabled() {
  return useSyncExternalStore(subscribe, () => window.matchMedia(WIDE).matches, () => false);
}

/** amount は金額・枚数（先頭の0を残さない）、code はID・パス（「0001」のように先頭の0も意味を持つ）。 */
type Kind = "amount" | "code";
type Target = { value: () => string; onChange: (value: string) => void; maxLength: number; label: string; kind: Kind; password: boolean; placeholder?: string; autoFocus: boolean };
type Context = { activeId: string | null; activate: (id: string | null) => void; targets: Map<string, Target>; activeRef: { current: string | null }; changed: () => void; version: number };
const KeypadContext = createContext<Context | null>(null);

export function KeypadProvider({ children }: { children: ReactNode }) {
  const [activeId, setActiveId] = useState<string | null>(null);
  const targets = useRef(new Map<string, Target>());
  const activeRef = useRef<string | null>(null);
  activeRef.current = activeId;
  // 入力欄の値が変わったら数え直して、テンキーの表示（入力中の値）を描き直す。
  // テンキーと入力欄が別の部品にあると（レジ点検・精算、メニュー管理など）、欄の値が変わってもテンキーは描き直されないため。
  const [version, setVersion] = useState(0);
  const changed = useCallback(() => setVersion(v => v + 1), []);
  // 入力先・値が変わったときだけ作り直す。下の登録処理は変わらない部品（一覧・切り替え関数・参照）だけに依存するので、入力先は最初の欄に戻らない。
  const value = useMemo(() => ({ activeId, activate: setActiveId, targets: targets.current, activeRef, changed, version }), [activeId, changed, version]);
  return <KeypadContext.Provider value={value}>{children}</KeypadContext.Provider>;
}

/** 数字だけを受け付ける入力欄。フォーカスした欄がテンキーの入力先になる。 */
export function NumericInput({ value, onChange, label, maxLength = 8, password = false, autoFocus = false, placeholder, className, kind = "amount" }:
  { value: string; onChange: (value: string) => void; label: string; maxLength?: number; password?: boolean; autoFocus?: boolean; placeholder?: string; className?: string; kind?: Kind }) {
  const context = useContext(KeypadContext);
  const keypad = useKeypadEnabled();
  const id = useId();
  const latest = useRef({ value, onChange, maxLength, label });
  latest.current = { value, onChange, maxLength, label };
  const changed = context?.changed;
  useEffect(() => { changed?.(); }, [value, changed]);
  // 入力先が切り替わっても登録をやり直さないよう、変わらない部品（一覧・切り替え関数・現在の入力先の参照）だけに依存する。
  const targets = context?.targets, activateTarget = context?.activate, activeRef = context?.activeRef;
  useLayoutEffect(() => {
    if (!targets || !activateTarget || !activeRef) return;
    targets.set(id, { value: () => latest.current.value, onChange: v => latest.current.onChange(v), maxLength, label, kind, password, placeholder, autoFocus });
    return () => {
      targets.delete(id);
      // 入力先の欄が消えたら（ダイアログを閉じたなど）、残っている最初の入力先の欄に戻す。テンキーが押せないままにしない。
      if (activeRef.current === id) activateTarget([...targets].reverse().find(([, t]) => t.autoFocus)?.[0] ?? null);
    };
  }, [targets, activateTarget, activeRef, id, maxLength, label, kind, password, placeholder, autoFocus]);
  // 表示されたときに1回だけ入力先にする。activate は state の setter なので再描画では変わらない。
  const activate = context?.activate;
  // ダイアログの中の欄は、同時に表示された画面側の欄より優先する（少し遅らせて最後に入力先にする）。
  const inputRef = useRef<HTMLInputElement>(null);
  useEffect(() => {
    if (!autoFocus || !activate) return;
    if (!inputRef.current?.closest("dialog")) { activate(id); return; }
    const timer = setTimeout(() => activate(id), 0);
    return () => clearTimeout(timer);
  }, [autoFocus, activate, id]);
  const active = context?.activeId === id;
  return <input ref={inputRef} id={id} aria-label={label} className={`${className ?? ""} ${active && keypad ? "keypad-target" : ""}`} type={password ? "password" : "text"}
    inputMode={keypad ? "none" : "numeric"} autoComplete="off" value={value} placeholder={placeholder} autoFocus={autoFocus && !keypad}
    onFocus={() => context?.activate(id)}
    onChange={e => onChange(e.target.value.replace(/\D/g, "").slice(0, maxLength))}/>;
}

/**
 * テンキー本体。押してもフォーカスを奪わず、最後に選んだ入力欄へ数字を入れる。
 * 画面の右の列やダイアログの右の列に要素として置く。キーの上の空きには、その画面で役に立つ情報（children）を出す。
 * 入力中の欄と値は、キーのすぐ上に1行だけ出す。
 */
export function Keypad({ quick, children }: { quick?: { label: string; value: string }[]; children?: ReactNode }) {
  const context = useContext(KeypadContext);
  const keypad = useKeypadEnabled();
  if (!context || !keypad) return null;
  const target = context.activeId ? context.targets.get(context.activeId) : undefined;
  const apply = (next: (value: string) => string) => { if (target) target.onChange(next(target.value()).replace(/\D/g, "").slice(0, target.maxLength)); };
  const key = (label: ReactNode, next: (value: string) => string, className = "", aria?: string) =>
    <button type="button" className={`keypad-key ${className}`} aria-label={aria} disabled={!target}
      onPointerDown={e => e.preventDefault()} onClick={() => apply(next)}>{label}</button>;
  // 金額は先頭の0を残さない（「0」→「05」にならないように）。ID・パスはそのまま足す。
  const code = target?.kind === "code";
  const digit = (d: string) => (value: string) => (!code && value === "0" ? "" : value) + d;
  const raw = target?.value() ?? "";
  // パスは伏せ字、金額・枚数は桁区切り、IDはそのまま見せる。
  const shown = !target ? "" : target.password ? "●".repeat(raw.length) : code || raw === "" ? raw : Number(raw).toLocaleString("ja-JP");
  return <div className="keypad" role="group" aria-label="テンキー">
    {children && <div className="keypad-info">{children}</div>}
    <div className="keypad-display" aria-live="polite">
      <span className="keypad-display-label">{target ? target.label : "入力欄を選んでください"}</span>
      {/* 入力欄の「例」の文言は出さない（長くてはみ出す）。空なら金額は0、ID・パスは空欄。 */}
      <strong className={raw ? "" : "is-empty"}>{target ? shown || (code ? "" : "0") : ""}</strong>
    </div>
    {/* 早押し（ちょうど・千円など）は、使う画面でだけ出す。 */}
    {quick && quick.length > 0 && <div className="keypad-quick">{quick.map(q => <span key={q.label}>{key(q.label, () => q.value, "quick")}</span>)}</div>}
    <div className="keypad-grid">
      {["7", "8", "9", "4", "5", "6", "1", "2", "3"].map(d => <span key={d}>{key(d, digit(d))}</span>)}
      {key("0", digit("0"))}
      {key("00", value => !code && (value === "" || value === "0") ? value : value + "00")}
      {key(<Delete size={22}/>, value => value.slice(0, -1), "", "1文字消す")}
    </div>
    {key("クリア", () => "", "clear")}
  </div>;
}
