import { PWA_APPS, manifestOf } from "@/lib/pwa";

/** 端末ごとの Web アプリマニフェスト（/manifests/kiosk など）。 */
export const dynamic = "force-static";
export function generateStaticParams() { return PWA_APPS.map(app => ({ app: app.key })); }
export async function GET(_request: Request, context: { params: Promise<{ app: string }> }) {
  const { app: key } = await context.params;
  const app = PWA_APPS.find(a => a.key === key);
  if (!app) return new Response("not found", { status: 404 });
  return Response.json(manifestOf(app), { headers: { "Content-Type": "application/manifest+json; charset=utf-8" } });
}
