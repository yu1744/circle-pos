import type { Call, Order, Product, RegisterEvent, RegisterSession, RegisterState, Role, Staff } from "../../src/types/order";
import type { CurrentStaff } from "../../src/hooks/use-staff";
import type { PaymentRelay } from "../../src/hooks/use-payment-relay";

/** 差し替え版のフックが返すデータ。テストごとに hooksConfig で渡す。 */
export type Fixtures = {
  role?: Role | null;
  path?: string;
  products?: Product[]; orders?: Order[]; calls?: Call[];
  registerState?: RegisterState; session?: RegisterSession | null; events?: RegisterEvent[]; history?: RegisterSession[];
  staff?: Staff[]; currentStaff?: CurrentStaff | null;
  waitMinutes?: number | null;
  printers?: { id: string; lastSeenAt: number; waiting?: number; lastError?: string; lastErrorAt?: number }[];
  devices?: { printer?: boolean; qrReader?: boolean };
  /** スマホの決済待機画面へ送った Square 決済の依頼。 */
  relays?: PaymentRelay[];
  /** post() が返す値。パスごとに指定する。 */
  responses?: Record<string, unknown>;
};
let current: Fixtures = {};
export const setFixtures = (value: Fixtures) => { current = value; };
export const fixtures = () => current;
