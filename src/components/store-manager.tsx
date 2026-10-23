"use client";
import { useState } from "react";
import { usePermissions } from "@/hooks/use-permissions";
import { useOnline } from "@/hooks/use-live";
import { useStoreLogo, useStoreSettings } from "@/hooks/use-store";
import { EMPTY_STORE, type StoreSettings } from "@/lib/store/domain";
import type { RasterImage } from "@/lib/printer/raster";
import { CashierNav } from "./section-nav";
import { ReceiptPreview } from "./receipt-preview";
import { StoreLogoPanel } from "./store-logo";
import { StoreSettingsPanel } from "./store-settings";

/**
 * 店舗情報のタブ。レシート・領収書に印字する店名・住所などとロゴを入れ、右のレシートの見本で確かめる。
 * どれもリポジトリに置かず Firestore に持つ。保存は既定では責任者だけができる（権限タブで切り替えられる。サーバーで確かめ、操作ログに残す）。
 */
export function StoreManager() {
  const { staff, can } = usePermissions();
  const allowed = can("storeSettings");
  const online = useOnline();
  const saved = useStoreSettings(); const logo = useStoreLogo();
  const [draft, setDraft] = useState<StoreSettings | null>(null);
  const [draftLogo, setDraftLogo] = useState<RasterImage | null>(null);
  const canEdit = online && allowed;
  const reason = !staff ? "担当者を設定すると変えられます。" : !allowed ? "店舗の情報とロゴはすべてのレシートに効くため、責任者だけが変えられます。" : !online ? "オフラインのため保存できません。" : "";
  return <><CashierNav/>
    <div className="store-layout">
      <div className="store-forms">
        <StoreSettingsPanel staffToken={staff?.token ?? null} allowed={allowed} online={online} onChange={setDraft}/>
        <StoreLogoPanel staffToken={staff?.token ?? null} canEdit={canEdit} reason={reason} onDraft={setDraftLogo}/>
      </div>
      <section className="management-panel store-preview-panel">
        <h2>レシートの見本</h2>
        <ReceiptPreview store={draft ?? (saved.loading ? EMPTY_STORE : saved)} logo={draftLogo ?? logo.value} poweredBy={(draft ?? saved).poweredBy}/>
      </section>
    </div>
  </>;
}
