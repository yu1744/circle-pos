/**
 * セルフ注文に出す待ち時間の目安。注文から「調理完了」までの時間で見積もる。
 * 受け渡しまでの時間は、取りに来ないお客様がいると長く出てしまうため使わない。
 */
export type WaitSample = { orderId: string; readyAt: number; duration: number };
/** 直近の調理完了だけを使う。古い記録は混雑の状況が違うため外す。 */
export const WAIT_SAMPLE_LIMIT = 20;
export const WAIT_SAMPLE_WINDOW = 60 * 60_000;
/** 調理待ちがこの件数以上のときだけ目安を出す。空いているときに数字を出すと、かえって待つ印象を与える。 */
export const WAIT_SHOW_FROM_QUEUED = 3;
const MIN_SAMPLES = 3;

export function addWaitSample(samples: WaitSample[], sample: WaitSample) {
  return [...samples.filter(s => s.orderId !== sample.orderId), sample].sort((a, b) => a.readyAt - b.readyAt).slice(-WAIT_SAMPLE_LIMIT);
}
export function removeWaitSample(samples: WaitSample[], orderId: string) {
  return samples.filter(s => s.orderId !== orderId);
}
function quantile(sorted: number[], q: number) {
  const position = (sorted.length - 1) * q, lower = Math.floor(position), upper = Math.ceil(position);
  return sorted[lower] + (sorted[upper] - sorted[lower]) * (position - lower);
}
/**
 * 待ち時間の目安（分）。出せないときは null。
 * 材料切れで仕込み直したときなどの極端な値は、四分位範囲（IQR）の1.5倍を超えるものとして外し、残りの中央値を使う。
 */
export function estimateWaitMinutes(samples: WaitSample[], queued: number, now: number) {
  if (queued < WAIT_SHOW_FROM_QUEUED) return null;
  const durations = samples.filter(s => now - s.readyAt <= WAIT_SAMPLE_WINDOW && s.duration > 0).map(s => s.duration).sort((a, b) => a - b);
  if (durations.length < MIN_SAMPLES) return null;
  const q1 = quantile(durations, 0.25), q3 = quantile(durations, 0.75), range = q3 - q1;
  const kept = durations.filter(d => d >= q1 - 1.5 * range && d <= q3 + 1.5 * range);
  const minutes = Math.ceil(quantile(kept, 0.5) / 60_000);
  // 1分未満を「約0分」と出さないよう、最低1分にする。
  return Math.max(1, minutes);
}

/**
 * お客様が番号札の QR から見る待ち状況。ログインなしで見られるので、呼出番号・状態・前の件数・目安だけを返す
 * （品目・金額は返さない）。注文IDは推測できない長さなので、番号札を持っている人だけが開ける。
 */
export type WaitStatus =
  | { status: "queued"; callNumber: string; ahead: number; waitMinutes: number | null }
  | { status: "ready" | "completed" | "cancelled"; callNumber: string }
  | { status: "not-found" };
