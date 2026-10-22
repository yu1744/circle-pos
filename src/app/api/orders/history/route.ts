import { z } from "zod";
import { api, authorize, body } from "@/lib/http";
import { firebaseAdmin } from "@/lib/firebase/admin";
import type { Order } from "@/types/order";

export const runtime = "nodejs";
/**
 * 前の営業の注文を、受付日（日本時間の日付）で探す。精算後は受付・会計の一覧に出ないので、領収書の再発行などに使う。
 * 等価の条件だけなので複合インデックスは要らない。1日あたり最大500件。
 */
export async function POST(request: Request) {
  return api(async () => {
    await authorize(request, ["cashier"]);
    const { date } = z.object({ date: z.iso.date() }).parse(await body(request));
    const snapshot = await firebaseAdmin().db.collection("orders").where("businessDate", "==", date).limit(500).get();
    const orders = snapshot.docs.map(doc => ({ ...doc.data(), id: doc.id }) as Order).sort((a, b) => a.createdAt - b.createdAt);
    return { orders, truncated: snapshot.size >= 500 };
  });
}
