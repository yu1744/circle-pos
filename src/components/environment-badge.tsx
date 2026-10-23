/** NEXT_PUBLIC の値はビルド時に決まる。未設定の既存環境は live として扱う。 */
export function EnvironmentBadge() {
  if (process.env.NEXT_PUBLIC_APP_ENV !== "dev") return null;
  return <span className="environment-badge" aria-label="開発環境">DEV・開発環境</span>;
}
