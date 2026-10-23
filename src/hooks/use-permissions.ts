"use client";
import { useCurrentStaff } from "./use-staff";
import { usePermissionSettings } from "./use-permission-settings";
import { managerRequired, permitted, type PermissionKey } from "@/lib/permissions/domain";

/**
 * 切り替え中の担当者が、その操作をできるか。ボタンを押せるかと、押せない理由の文を、サーバーの判定（requirePermission）と同じ設定から作る。
 * can … 担当者を設定していて、その操作が「担当者ならだれでも」か、責任者に切り替えている。
 * managerOnly … その操作が「責任者だけ」になっている（理由の文に使う）。
 */
export function usePermissions() {
  const current = useCurrentStaff();
  const settings = usePermissionSettings();
  const managerOnly = (key: PermissionKey) => managerRequired(settings.levels, key);
  const can = (key: PermissionKey) => permitted(settings.levels, key, { signedIn: !!current.staff, manager: current.isManager });
  return { ...current, permissions: settings, managerOnly, can };
}
