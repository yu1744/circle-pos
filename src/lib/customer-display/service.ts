import "server-only";
import { firebaseAdmin } from "@/lib/firebase/admin";
import { publishCustomerDisplaySchema } from "./domain";

/**
 * 受付・会計が選んでいる注文を、お客様表示へ出す（customerDisplays/{表示ID} を1件だけ上書きする）。
 * 表示用の写しなので、トランザクションも操作ログも使わない（お金は動かさず、注文の記録は orders にある）。
 * 時刻はサーバーで付ける（古い表示を片付ける目安に使うため、端末の時計に頼らない）。
 */
export async function publishCustomerDisplay(input: unknown) {
  const { displayId, view } = publishCustomerDisplaySchema.parse(input);
  await firebaseAdmin().db.collection("customerDisplays").doc(displayId).set({ ...view, updatedAt: Date.now() });
  return { ok: true };
}
