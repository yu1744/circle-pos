export type TerminalRole = "kiosk" | "kitchen" | "monitor" | "cashier";
/** admin は開発・運営用。全画面・全APIを操作できるため、本番の常設端末には割り当てない。 */
export type Role = TerminalRole | "admin";
export const TERMINAL_ROLES: TerminalRole[] = ["kiosk", "kitchen", "monitor", "cashier"];
export type Product = {
  id: string; name: string; price: number; imageUrl?: string;
  isAvailable: boolean; sortOrder: number; category?: string; isHidden?: boolean; revision?: number;
};
export type OrderItem = { productId: string; name: string; price: number; quantity: number };
export type Order = {
  id: string; callNumber: string; businessDate: string; items: OrderItem[];
  totalAmount: number; kitchenStatus: "queued" | "ready";
  paymentStatus: "unpaid" | "processing" | "paid";
  paymentMethod: null | "cash" | "square";
  fulfillmentStatus: "pending" | "completed" | "cancelled";
  cancelledAt?: number; cancelReason?: string;
  createdAt: number; readyAt: number | null; paidAt: number | null; completedAt: number | null;
  activeAttemptId: string | null;
};
/** 呼出表示だけが読む最小の投影。monitorに注文の中身を渡さないため、番号と状態しか持たない。 */
export type Call = { id: string; callNumber: string; status: "queued" | "ready"; queuedAt: number; readyAt: number | null };
