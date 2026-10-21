import "server-only";
import { firebaseAdmin } from "@/lib/firebase/admin";
import { estimateWaitMinutes, type WaitSample, type WaitStatus } from "./domain";

/** お客様が番号札の QR から見る待ち状況（型は wait/domain）。 */
export async function waitStatus(orderId: string): Promise<WaitStatus> {
  const { db } = firebaseAdmin();
  const [order, call] = await Promise.all([db.collection("orders").doc(orderId).get(), db.collection("calls").doc(orderId).get()]);
  if (!order.exists) return { status: "not-found" };
  const callNumber = order.get("callNumber") as string;
  if (order.get("fulfillmentStatus") === "cancelled") return { status: "cancelled", callNumber };
  if (order.get("fulfillmentStatus") === "completed") return { status: "completed", callNumber };
  if (order.get("kitchenStatus") === "ready") return { status: "ready", callNumber };
  const [queued, stats] = await Promise.all([db.collection("calls").where("status", "==", "queued").get(), db.collection("waitStats").doc("current").get()]);
  const queuedAt = (call.get("queuedAt") as number | undefined) ?? order.get("createdAt");
  // 自分より先に受け付けた、調理待ちの注文の件数。
  const ahead = queued.docs.filter(d => d.id !== orderId && d.get("queuedAt") < queuedAt).length;
  return { status: "queued", callNumber, ahead, waitMinutes: estimateWaitMinutes((stats.get("samples") ?? []) as WaitSample[], queued.size, Date.now()) };
}
