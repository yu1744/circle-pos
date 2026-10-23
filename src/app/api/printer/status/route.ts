import { z } from "zod";
import { api, authorize, body } from "@/lib/http";
import { firebaseAdmin } from "@/lib/firebase/admin";
import { staffTokenSchema } from "@/lib/staff/domain";
import { requireStaff } from "@/lib/staff/service";
import { readDeviceSettings } from "@/lib/devices/service";

export const runtime = "nodejs";
/** お客様用端末でも、スタッフの本人確認後にだけプリンタの状態を表示する。 */
export async function POST(request: Request) {
  return api(async () => {
    await authorize(request, ["kiosk", "cashier"]);
    const { staffToken } = z.object({ staffToken: staffTokenSchema }).strict().parse(await body(request));
    const { db } = firebaseAdmin();
    return db.runTransaction(async tx => {
      await requireStaff(tx, staffToken);
      const [settings, snapshot] = await Promise.all([readDeviceSettings(tx), tx.get(db.collection("printerStatus"))]);
      return { enabled: settings.printer, printers: snapshot.docs.map(doc => ({
        id: doc.id, lastSeenAt: doc.get("lastSeenAt") ?? 0, waiting: doc.get("waiting") ?? 0,
        ...(doc.get("lastError") ? { lastError: doc.get("lastError"), lastErrorAt: doc.get("lastErrorAt") ?? null } : {}),
      })) };
    });
  });
}
