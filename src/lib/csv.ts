/**
 * Excelで開けるCSV（UTF-8 BOM付き・CRLF）。すべての値を引用符で囲み、
 * 先頭が = + - @ の文字列は数式として実行されないよう ' を付ける。
 */
export function toCsv(rows: (string | number)[][]) {
  return "\uFEFF" + rows.map(row => row.map(value => {
    const text = String(value);
    const safe = typeof value === "string" && /^[\s]*[=+@-]/.test(text) ? "'" + text : text;
    return `"${safe.replaceAll('"', '""')}"`;
  }).join(",")).join("\r\n");
}
/** ブラウザでCSVを保存させる。 */
export function downloadCsv(csv: string, filename: string) {
  const url = URL.createObjectURL(new Blob([csv], { type: "text/csv;charset=utf-8" }));
  const link = document.createElement("a"); link.href = url; link.download = filename; link.click();
  setTimeout(() => URL.revokeObjectURL(url), 1000);
}
