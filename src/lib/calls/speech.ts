const LETTER_SOUNDS: Record<string, string> = {
  A: "エー", B: "ビー", C: "シー", D: "ディー", E: "イー", F: "エフ", G: "ジー",
  H: "エイチ", I: "アイ", J: "ジェー", K: "ケー", L: "エル", M: "エム", N: "エヌ",
  O: "オー", P: "ピー", Q: "キュー", R: "アール", S: "エス", T: "ティー",
  U: "ユー", V: "ブイ", W: "ダブリュー", X: "エックス", Y: "ワイ", Z: "ゼット",
};

// 「A-01」をそのまま読ませると記号や0が読み上げられるため、番号だけを聞き取れる表記に変換する。
export function speakableCallNumber(value: string) {
  const parsed = /^([A-Za-z]*)-?(\d+)$/.exec(value.trim());
  if (!parsed) return value;
  const [, letters, digits] = parsed;
  const sounds = [...letters.toUpperCase()].map(letter => LETTER_SOUNDS[letter] ?? letter).join("");
  return `${sounds}${Number(digits)}番`;
}
export function callAnnouncement(callNumber: string) {
  return `${speakableCallNumber(callNumber)}でお待ちのお客様、窓口までお越しください。`;
}
