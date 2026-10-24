export type TerminalRole = "kiosk" | "kitchen" | "monitor" | "cashier" | "customerDisplay" | "payment";
/** admin は開発・運営用。全画面・全APIを操作できるため、本番の常設端末には割り当てない。 */
export type Role = TerminalRole | "admin";
export const TERMINAL_ROLES: TerminalRole[] = ["kiosk", "kitchen", "monitor", "cashier", "customerDisplay", "payment"];
export type Product = {
  id: string; name: string; price: number; imageUrl?: string;
  isAvailable: boolean; sortOrder: number; category?: string; isHidden?: boolean; revision?: number;
  /** 残数。null・未設定は数の制限なし。注文で減り、0になると売り切れとして扱う。 */
  stock?: number | null;
  /** 消費税率。未設定は8（軽減税率）として扱う。 */
  taxRate?: 8 | 10;
  /** クーポンの割引の対象外（クーポンを使っても、この商品の分は割り引かない）。 */
  couponExcluded?: boolean;
  /** 調理が必要か。未設定は調理あり。false の商品だけの注文はすぐに呼び出す。 */
  requiresCooking?: boolean;
  /** 注文時に1つまで選べるオプション。追加料金は0円でもよい。 */
  options?: import("@/lib/products/options").ProductOption[];
  /** セール価格（税込）。元の価格（price）は変えずに、注文はこの価格で受ける。null・未設定はセールなし。 */
  salePrice?: number | null;
};
/** 担当者。削除せず無効にすることで、過去の記録の担当者名を残す。 */
export type Staff = { id: string; name: string; code: string; hasPin?: boolean; active: boolean; manager?: boolean; mustChangePin?: boolean; sortOrder: number; createdAt: number; /** 担当者カード（QR）を発行した日時。未発行なら null かなし。 */ badgeIssuedAt?: number | null };
export type OrderItem = { rewardCouponCode?: string; productId: string; optionId?: string; name: string; price: number; quantity: number; taxRate?: 8 | 10; /** クーポンの割引の対象外（クーポンを使ったときに、対象外の商品に付ける）。割引はほかの品目だけに配分する。 */ discountExcluded?: boolean; /** セール価格で売ったときの元の価格（税込）。price はセール価格。セールでない品目にはない。 */ listPrice?: number };
export type Order = {
  id: string; callNumber: string; businessDate: string; items: OrderItem[];
  totalAmount: number; kitchenStatus: "queued" | "ready";
  /** refunded は現金会計を取り消して返金した状態。注文自体も cancelled になる。 */
  paymentStatus: "unpaid" | "processing" | "paid" | "refunded";
  paymentMethod: null | "cash" | "square";
  fulfillmentStatus: "pending" | "completed" | "cancelled";
  cancelledAt?: number; cancelReason?: string;
  createdAt: number; readyAt: number | null; paidAt: number | null; completedAt: number | null;
  activeAttemptId: string | null;
  /** 注文を受け付けたレジ営業のID。呼出番号はこの営業ごとに振る。 */
  sessionId?: string;
  /** 会計を記録したレジ営業（registerSessions）のID。この機能より前の注文にはない。 */
  paidSessionId?: string; paidStaffId?: string; paidStaffName?: string;
  /** 注文を受けたときの消費税の方式。外税（exclusive）では品目の価格・subtotal は税抜で、totalAmount に消費税を足している。ない注文は内税。 */
  taxMode?: import("@/lib/orders/tax").TaxMode;
  /** 割引前の合計。割引がない注文・この機能より前の注文にはない（明細の合計と同じ）。totalAmount は割引後（外税では消費税込み）。 */
  subtotal?: number; discountAmount?: number; discountReason?: string; discountStaffName?: string;
  /** 使ったクーポンのコード（割引をクーポンで付けたとき）。キャンセル・割引の変更で券を未使用に戻すのに使う。 */
  couponCode?: string | null;
  giftCouponCodes?: string[];
  lottery?: { code: string; label: string; printJobId: string } | null;
  /** この注文で、購入時の自動発券で渡したクーポンのコード。 */
  campaignCoupon?: string;
  /** 領収書を発行した回数。2回目以降は再発行として印字する。 */
  receiptCount?: number;
  /** レシート（お買上げ明細）を印刷した回数。2回目以降は再発行として印字する。 */
  saleReceiptCount?: number;
  /** 現金会計で受け取った金額（レシートのお預かり・お釣りに使う）。入れずに会計した注文・この項目より前の注文にはない。 */
  cashReceived?: number;
  /** Square 連携が使えず、Square アプリで直接決済したのをスタッフが手動で確定した（Square に問い合わせて確かめていない）。メモは任意。 */
  squareManual?: boolean; squareManualNote?: string;
  refundedAt?: number; refundReason?: string; refundSessionId?: string; refundStaffName?: string; cancelStaffName?: string;
};
/** 1回の営業の売上の内訳。この営業で会計した注文と、この営業で取り消した注文から作る。金額は税込・円。 */
export type SessionSummary = {
  businessDate: string;
  /** 割引前の売上・割引（うちクーポン）・割引後の売上・会計取消（返金）・純売上（割引後の売上 − 会計取消）。 */
  gross: number; discount: number; discountCount: number; couponCount: number; couponDiscount: number;
  sales: number; refunds: number; refundCount: number; net: number;
  /** 純会計件数（会計件数 − 取消件数）・点数・客単価（純売上 ÷ 純会計件数、四捨五入）。 */
  count: number; items: number; average: number;
  methods: { method: "cash" | "square"; count: number; amount: number }[];
  taxes: { rate: number; amount: number; tax: number }[];
  products: { name: string; quantity: number; amount: number }[];
};
/** 呼出表示だけが読む最小の投影。monitorに注文の中身を渡さないため、番号と状態しか持たない。 */
export type Call = { id: string; callNumber: string; status: "queued" | "ready"; queuedAt: number; readyAt: number | null };
/** 今のレジ営業を指す1件だけのドキュメント（registerState/current）。セルフ注文もこれで営業中かを判断する。 */
export type RegisterState = { sessionId: string | null; openedAt?: number | null; lastCarryOver: number; updatedAt: number; lastSessionId?: string; lastCloseRequestId?: string; /** これまでの精算の回数（精算番号の通し番号）。 */ closeCount?: number };
/** レジ開けから精算までの1回分。金額の集計は会計・入出金と同じトランザクションで積み上げる。 */
export type RegisterSession = {
  id: string; status: "open" | "closed"; openedAt: number; openedBy: string; openingFloat: number;
  openingDenominations?: Record<string, number>; openedStaffName?: string; closedStaffName?: string;
  cashSales: number; cashRefunds: number; payIn: number; payOut: number; squareSales: number;
  salesCount: number; refundCount: number;
  /** 未会計のまま取り消した（void）注文の件数・金額。この項目より前の営業にはない。 */
  voidCount?: number; voidAmount?: number;
  /** 精算のときに Square アプリで確かめた売上と、記録した Square 売上との差（アプリ − システム）。入力しなかった営業は null。 */
  squareReported?: number | null; squareDifference?: number | null;
  closedAt?: number; closedBy?: string; denominations?: Record<string, number>;
  counted?: number; expected?: number; difference?: number; carryOver?: number; deposit?: number;
  /** 精算番号（精算の通し番号。1から数え、戻らない）。この項目より前の営業にはない。 */
  closeNumber?: number;
  /** 精算のときに、この営業の注文から集計した売上の内訳（一般的な精算レポートの売上の項目）。この項目より前の営業にはない。 */
  summary?: SessionSummary;
};
export type RegisterEvent = {
  id: string; type: "open" | "pay-in" | "pay-out" | "check" | "close" | "refund";
  amount: number; reason?: string; denominations?: Record<string, number>; expected?: number; difference?: number;
  orderId?: string; callNumber?: string; createdAt: number; createdBy: string; staffId?: string; staffName?: string;
};
