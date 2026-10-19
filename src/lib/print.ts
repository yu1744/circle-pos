/**
 * 画面の一部だけを印刷する。対象に印を付け、印刷用CSSでほかの部分を隠す。
 * 印刷ダイアログを閉じたら印を外す。
 */
export function printElement(element: HTMLElement) {
  element.classList.add("print-target"); document.body.classList.add("print-report");
  const done = () => { element.classList.remove("print-target"); document.body.classList.remove("print-report"); window.removeEventListener("afterprint", done); };
  window.addEventListener("afterprint", done);
  window.print();
}
