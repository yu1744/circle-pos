import "server-only";
import type { DocumentSnapshot, Transaction } from "firebase-admin/firestore";
import { firebaseAdmin } from "@/lib/firebase/admin";
import { HttpError } from "@/lib/http";
import { STAFF_LOCK_MS, STAFF_MAX_FAILURES, STAFF_SESSION_MS, staffBadgeCode, staffBadgeSignInSchema, staffIdSchema, staffVerifySchema, staffInputSchema, staffPinChangeSchema, staffSignInSchema, staffTokenSchema, weakPin } from "./domain";
import { hashPin, hashStaffToken, newStaffToken, verifyPin } from "./pin";
import { audit } from "@/lib/audit/service";
import { randomBytes } from "node:crypto";
import { enqueue, printerAvailable } from "@/lib/printer/service";
import { managerRequired } from "@/lib/permissions/domain";
import { readPermissions } from "@/lib/permissions/settings";

/**
 * staff        … 名前・ID・有効/無効。cashierが読める。
 * staffSecrets … パスのハッシュと失敗回数。サーバーのみ。
 * staffCodes   … IDの重複を防ぐための ID→担当者 の対応。サーバーのみ。
 * staffSessions… 切り替えで発行したトークンのハッシュ。サーバーのみ。
 * staffBadges  … 担当者カード（QR）の合言葉のハッシュ → 担当者。サーバーのみ。今のカードのハッシュは staffSecrets の badgeHash に持つ。
 */
const refs = () => {
  const { db } = firebaseAdmin();
  return { db, staff: (id: string) => db.collection("staff").doc(id), secret: (id: string) => db.collection("staffSecrets").doc(id), code: (code: string) => db.collection("staffCodes").doc(code), session: (token: string) => db.collection("staffSessions").doc(hashStaffToken(token)), badge: (hash: string) => db.collection("staffBadges").doc(hash) };
};

/** お金を扱う操作の前に呼ぶ。トランザクション内の読み取りなので、書き込みより前に呼ぶこと。 */
/**
 * レシート・領収書に印字する担当者の ID（名前はお客様に渡す紙に出さない）。担当者が消されていれば空。
 * トランザクションの読み取りなので、書き込みより前に呼ぶ。
 */
export async function staffCodeOf(tx: Transaction, staffId: string | undefined) {
  if (!staffId) return "";
  const doc = await tx.get(refs().staff(staffId));
  return (doc.get("code") as string | undefined) ?? "";
}

export async function requireStaff(tx: Transaction, staffToken: unknown, options: { manager?: boolean } = {}) {
  const token = staffTokenSchema.safeParse(staffToken);
  if (!token.success) throw new HttpError(400, "担当者のIDとパスを入力してください。");
  const { staff, session } = refs();
  const sessionDoc = await tx.get(session(token.data));
  if (!sessionDoc.exists || sessionDoc.get("expiresAt") < Date.now()) throw new HttpError(401, "担当者の切り替えの有効期限が切れました。IDとパスを入力し直してください。");
  const doc = await tx.get(staff(sessionDoc.get("staffId")));
  if (!doc.exists || !doc.get("active")) throw new HttpError(409, "この担当者は無効になっています。別の担当者に切り替えてください。");
  if ((sessionDoc.get("sessionVersion") ?? 0) !== (doc.get("sessionVersion") ?? 0)) throw new HttpError(401, "担当者の認証情報が変更されました。IDとパスを入力し直してください。");
  if (doc.get("mustChangePin")) throw new HttpError(403, "パスの変更が必要です。IDとパスを入力し直して、新しいパスを設定してください。");
  if (options.manager && !doc.get("manager")) throw new HttpError(403, "この操作は責任者だけができます。責任者に切り替えてください。");
  return { staffId: doc.id, staffName: doc.get("name") as string };
}

/**
 * 担当者の管理（登録・変更・削除・カード発行）に責任者が要るか。
 * 責任者にかかわるもの（責任者の登録・変更・削除、責任者の印を付ける・外す）は、権限の設定にかかわらずいつも責任者だけ
 * （担当者が自分や他人を責任者にできると、ほかの決まりがすべて意味をなくすため）。それ以外は権限タブの「担当者の登録・変更・削除」に従う。
 * トランザクションの読み取りなので、書き込みより前に呼ぶ。
 */
async function managerNeeded(tx: Transaction, touchesManager: boolean) {
  return touchesManager || managerRequired(await readPermissions(tx), "staffManage");
}

/**
 * 担当者の登録・変更は責任者だけができる（責任者でない担当者のことは、権限タブで担当者にも開ける）。
 * ただし責任者がまだ1人もいないときは、最初の登録は運営用 admin だけができ、その人を責任者にする。
 * 最後の有効な責任者を無効にしたり責任者から外したりはできない（誰も担当者を管理できなくなるため）。
 * パスは、責任者以外は本人だけが今のパスを確かめて変えられる（changeOwnPin）。責任者（開けたときは担当者も、責任者でない人のパスだけ）はここで上書きできる。
 */
export async function saveStaff(staffId: string, uid: string, input: unknown, staffToken: unknown, bootstrapAllowed = false) {
  staffIdSchema.parse(staffId);
  const { pin, ...data } = staffInputSchema.parse(input);
  const { db, staff, secret, code } = refs();
  return db.runTransaction(async tx => {
    const managers = await tx.get(db.collection("staff").where("manager", "==", true).where("active", "==", true).limit(2));
    const [doc, codeDoc] = await tx.getAll(staff(staffId), code(data.code));
    let actor: { staffId: string; staffName: string } | null = null;
    if (managers.empty) {
      if (!bootstrapAllowed) throw new HttpError(403, "最初の責任者は運営用adminアカウントで登録してください。");
      // 責任者がいない間に無効化すると、誰も担当者を管理できなくなる。黙って有効のままにせず理由を返す。
      if (!data.active) throw new HttpError(409, "責任者がまだいないため無効にできません。先にこの担当者か別の担当者を責任者にしてください。");
      data.manager = true;
    } else {
      actor = await requireStaff(tx, staffToken, { manager: await managerNeeded(tx, Boolean(data.manager || doc.get("manager"))) });
      // 自分を無効にすると、その場で操作できなくなる。ほかの責任者に頼んでもらう。
      if (actor.staffId === staffId && !data.active) throw new HttpError(409, "自分自身は無効にできません。ほかの責任者に操作してもらってください。");
    }
    const lastManager = managers.size === 1 && managers.docs[0].id === staffId;
    if (lastManager && (!data.manager || !data.active)) throw new HttpError(409, "最後の責任者は外せません。先にほかの担当者を責任者にしてください。");
    if (codeDoc.exists && codeDoc.get("staffId") !== staffId) throw new HttpError(409, `ID「${data.code}」はほかの担当者が使っています。`);
    if (!doc.exists && !pin) throw new HttpError(400, "初期パスを入力してください。");
    if (pin && data.manager && weakPin(pin)) throw new HttpError(400, "責任者のパスに、同じ数字の繰り返しや連番（0000・1234など）は使えません。");
    const now = Date.now();
    const previousCode = doc.get("code") as string | undefined;
    if (previousCode && previousCode !== data.code) tx.delete(code(previousCode));
    tx.set(code(data.code), { staffId });
    if (pin) tx.set(secret(staffId), { ...hashPin(pin), failures: 0, lockedUntil: 0, updatedAt: now });
    const target = { type: "staff", id: staffId, label: data.name };
    if (!doc.exists) audit(tx, "staff.create", { uid, ...actor, target, details: { code: data.code, manager: data.manager } });
    else {
      const changed = (["name", "code", "active", "manager"] as const).filter(k => doc.get(k) !== data[k]);
      if (changed.length) audit(tx, "staff.update", { uid, ...actor, target, details: Object.fromEntries(changed.map(k => [k, `${doc.get(k) ?? ""} → ${data[k]}`])) });
      if (pin) audit(tx, "staff.pin-overwrite", { uid, ...actor, target });
    }
    tx.set(staff(staffId), { ...data, ...((pin || (doc.exists && doc.get("active") !== data.active)) ? { sessionVersion: (doc.get("sessionVersion") ?? 0) + 1 } : {}), hasPin: Boolean(pin) || doc.get("hasPin") === true, ...(pin ? { mustChangePin: false } : {}),
      ...(doc.exists ? {} : { createdAt: now, createdBy: uid }), updatedAt: now, updatedBy: uid }, { merge: true });
    return { ok: true };
  });
}

/** 本人がパスを変える。今のパスを確かめ、責任者は弱いパスを使えない。 */
export async function changeOwnPin(input: unknown, uid: string) {
  const { staffToken, currentPin, newPin } = staffPinChangeSchema.parse(input);
  const { db, staff, secret } = refs();
  type Result = { error: string; status: number } | { ok: true };
  const result = await db.runTransaction(async (tx): Promise<Result> => {
    const me = await requireStaff(tx, staffToken);
    const [staffDoc, secretDoc] = await tx.getAll(staff(me.staffId), secret(me.staffId));
    const now = Date.now();
    if ((secretDoc.get("lockedUntil") ?? 0) > now) return { error: "パスの入力に続けて失敗したため、しばらく変更できません。", status: 429 };
    if (!secretDoc.exists || !verifyPin(currentPin, secretDoc.get("salt"), secretDoc.get("hash"))) {
      // 切り替えと同じく、続けて間違えたらしばらく止める（失敗を記録してから断る）。
      const failures = (secretDoc.get("failures") ?? 0) + 1;
      if (secretDoc.exists) tx.update(secret(me.staffId), failures >= STAFF_MAX_FAILURES ? { failures: 0, lockedUntil: now + STAFF_LOCK_MS } : { failures });
      return { error: "今のパスが違います。", status: 401 };
    }
    if (newPin === currentPin) return { error: "今と同じパスは使えません。", status: 400 };
    if (staffDoc.get("manager") && weakPin(newPin)) return { error: "責任者のパスに、同じ数字の繰り返しや連番（0000・1234など）は使えません。", status: 400 };
    tx.update(secret(me.staffId), { ...hashPin(newPin), failures: 0, lockedUntil: 0, updatedAt: now });
    tx.update(staff(me.staffId), { mustChangePin: false, sessionVersion: (staffDoc.get("sessionVersion") ?? 0) + 1, updatedAt: now });
    audit(tx, "staff.pin-change", { uid, ...me, target: { type: "staff", id: me.staffId, label: me.staffName } });
    return { ok: true };
  });
  if ("error" in result) throw new HttpError(result.status, result.error);
  return result;
}

/**
 * 担当者を削除する。過去の記録には操作した時点の名前を残しているので、削除しても記録の名前は消えない。
 * 発行済みのトークンは、担当者が見つからなくなるため以後の操作で使えなくなる。
 */
export async function deleteStaff(staffId: string, staffToken: unknown, uid: string) {
  staffIdSchema.parse(staffId);
  const { db, staff, secret, code, badge } = refs();
  return db.runTransaction(async tx => {
    const managers = await tx.get(db.collection("staff").where("manager", "==", true).where("active", "==", true).limit(2));
    const [doc, secretDoc] = await tx.getAll(staff(staffId), secret(staffId));
    let actor: { staffId: string; staffName: string } | null = null;
    actor = await requireStaff(tx, staffToken, { manager: await managerNeeded(tx, doc.get("manager") === true) });
    if (actor.staffId === staffId) throw new HttpError(409, "自分自身は削除できません。ほかの責任者に操作してもらってください。");
    if (!doc.exists) return { ok: true };
    if (managers.size === 1 && managers.docs[0].id === staffId) throw new HttpError(409, "最後の責任者は削除できません。先にほかの担当者を責任者にしてください。");
    if (doc.get("code")) tx.delete(code(doc.get("code")));
    // 担当者カードも使えなくする（カードの対応はパスと同じ staffSecrets に持っている）。
    if (secretDoc.get("badgeHash")) tx.delete(badge(secretDoc.get("badgeHash")));
    tx.delete(secret(staffId));
    tx.delete(staff(staffId));
    audit(tx, "staff.delete", { uid, ...actor, target: { type: "staff", id: staffId, label: doc.get("name") }, details: { code: doc.get("code") ?? "" } });
    return { ok: true };
  });
}

type PinFailure = { error: string; status?: number };
/**
 * ID とパスを照合する（切り替えと、セルフ注文・呼出表示の「従業員」で使う）。続けて間違えるとそのIDをしばらく止め、失敗を操作ログに残す。
 * 失敗回数は記録してから断る。トランザクション内で例外を投げると記録も取り消されるため、結果を返して呼び出し側が外で判定する。
 */
async function checkPin(tx: Transaction, staffCode: string, pin: string, uid: string): Promise<PinFailure | { staffId: string; staffDoc: DocumentSnapshot; now: number }> {
  const { staff, secret, code } = refs();
  const wrong = "IDまたはパスが違います。";
  const codeDoc = await tx.get(code(staffCode));
  if (!codeDoc.exists) return { error: wrong };
  const staffId = codeDoc.get("staffId") as string;
  const [staffDoc, secretDoc] = await tx.getAll(staff(staffId), secret(staffId));
  if (!staffDoc.exists || !secretDoc.exists) return { error: wrong };
  const now = Date.now();
  if ((secretDoc.get("lockedUntil") ?? 0) > now) return { error: `パスの入力に${STAFF_MAX_FAILURES}回失敗したため、このIDはしばらく使えません。${Math.ceil((secretDoc.get("lockedUntil") - now) / 60_000)}分ほど待ってください。`, status: 429 };
  if (!verifyPin(pin, secretDoc.get("salt"), secretDoc.get("hash"))) {
    const failures = (secretDoc.get("failures") ?? 0) + 1;
    tx.update(secret(staffId), failures >= STAFF_MAX_FAILURES ? { failures: 0, lockedUntil: now + STAFF_LOCK_MS } : { failures });
    audit(tx, failures >= STAFF_MAX_FAILURES ? "staff.locked" : "staff.sign-in-failed", { uid, target: { type: "staff", id: staffId, label: staffDoc.get("name") }, details: { code: staffCode, failures } });
    return { error: wrong };
  }
  if (!staffDoc.get("active")) return { error: "この担当者は無効になっています。" };
  return { staffId, staffDoc, now };
}

export async function signInStaff(uid: string, input: unknown) {
  const { code: staffCode, pin, newPin } = staffSignInSchema.parse(input);
  const { db, staff, secret, session } = refs();
  type Result = PinFailure | { pinChangeRequired: true } | { token: string; staffId: string; staffName: string; expiresAt: number };
  const result = await db.runTransaction(async (tx): Promise<Result> => {
    const checked = await checkPin(tx, staffCode, pin, uid);
    if ("error" in checked) return checked;
    const { staffId, staffDoc, now } = checked;
    // 初期パスのまま使わせない。正しいパスを確かめたうえで、新しいパスを受け取るまでトークンを出さない。
    let pinChange = {};
    let sessionVersion = staffDoc.get("sessionVersion") ?? 0;
    if (staffDoc.get("mustChangePin")) {
      if (!newPin) { tx.update(secret(staffId), { failures: 0 }); return { pinChangeRequired: true }; }
      if (newPin === pin) return { error: "今と同じパスは使えません。", status: 400 };
      if (staffDoc.get("manager") && weakPin(newPin)) return { error: "責任者のパスに、同じ数字の繰り返しや連番（0000・1234など）は使えません。", status: 400 };
      pinChange = hashPin(newPin);
      sessionVersion++;
      tx.update(staff(staffId), { mustChangePin: false, sessionVersion, updatedAt: now, updatedBy: uid });
    }
    const token = newStaffToken(), expiresAt = now + STAFF_SESSION_MS;
    tx.update(secret(staffId), { failures: 0, lockedUntil: 0, ...pinChange });
    tx.set(session(token), { staffId, sessionVersion, createdAt: now, createdBy: uid, expiresAt });
    audit(tx, "staff.sign-in", { uid, staffId, staffName: staffDoc.get("name"), target: { type: "staff", id: staffId, label: staffDoc.get("name") }, details: { pinChanged: Boolean(newPin) } });
    return { token, staffId, staffName: staffDoc.get("name") as string, expiresAt };
  });
  if ("error" in result) throw new HttpError(result.status ?? 401, result.error);
  return result;
}

/**
 * 担当者カード（QR）を発行・再発行する（責任者のみ。責任者でない担当者のカードは、権限タブで担当者にも開ける）。合言葉を新しく作り、前のカードは使えなくする。
 * カードは同じトランザクションでレシートプリンタに印刷予約する。合言葉は画面にも保存にも残さないので、プリンタが使えないときは発行しない。
 */
export async function issueStaffBadge(staffId: string, uid: string, staffToken: unknown) {
  staffIdSchema.parse(staffId);
  const { db, staff, secret, badge } = refs();
  return db.runTransaction(async tx => {
    const [doc, secretDoc] = await tx.getAll(staff(staffId), secret(staffId));
    const actor = await requireStaff(tx, staffToken, { manager: await managerNeeded(tx, doc.get("manager") === true) });
    if (!doc.exists) throw new HttpError(404, "担当者が見つかりません。");
    if (!doc.get("active")) throw new HttpError(409, "無効になっている担当者のカードは発行できません。先に有効に戻してください。");
    if (!await printerAvailable(tx)) throw new HttpError(409, "レシートプリンタが使えないため、担当者カードを発行できません。機器設定でプリンタがオンで「接続中」になっているか確かめてください。");
    const now = Date.now(), value = staffBadgeCode(randomBytes(32)), hash = hashStaffToken(value);
    const previous = secretDoc.get("badgeHash") as string | undefined;
    if (previous) tx.delete(badge(previous));
    tx.create(badge(hash), { staffId, issuedAt: now });
    tx.set(secret(staffId), { badgeHash: hash }, { merge: true });
    tx.update(staff(staffId), { badgeIssuedAt: now, updatedAt: now, updatedBy: uid });
    enqueue(tx, { kind: "staffBadge", data: { name: doc.get("name"), code: doc.get("code") ?? "", badge: value, issuedAt: now, reissue: Boolean(previous) } });
    audit(tx, "staff.badge-issue", { uid, ...actor, target: { type: "staff", id: staffId, label: doc.get("name") }, details: { reissue: Boolean(previous) } });
    return { ok: true, printed: true, reissue: Boolean(previous) };
  });
}

/**
 * 担当者カード（QR）で切り替える（会計の QR リーダー用）。合言葉は推測できない長さなので、パスのような失敗回数の制限は設けない。
 * 初回のパス変更が残っている担当者は、IDとパスで切り替えて新しいパスを決めてもらう。
 */
export async function signInStaffWithBadge(uid: string, input: unknown) {
  const { badge: value } = staffBadgeSignInSchema.parse(input);
  const { db, staff, badge, session } = refs();
  type Result = { error: string; status: number } | { token: string; staffId: string; staffName: string; expiresAt: number };
  const result = await db.runTransaction(async (tx): Promise<Result> => {
    const badgeDoc = await tx.get(badge(hashStaffToken(value)));
    if (!badgeDoc.exists) return { error: "この担当者カードは使えません（再発行された古いカードか、削除された担当者のカードです）。", status: 401 };
    const staffId = badgeDoc.get("staffId") as string;
    const staffDoc = await tx.get(staff(staffId));
    if (!staffDoc.exists) return { error: "この担当者カードは使えません（削除された担当者のカードです）。", status: 401 };
    if (!staffDoc.get("active")) return { error: "この担当者は無効になっています。", status: 409 };
    if (staffDoc.get("mustChangePin")) return { error: "パスの変更が必要です。一度だけIDとパスで切り替えて、新しいパスを決めてください。", status: 403 };
    const now = Date.now(), token = newStaffToken(), expiresAt = now + STAFF_SESSION_MS, staffName = staffDoc.get("name") as string;
    tx.set(session(token), { staffId, sessionVersion: staffDoc.get("sessionVersion") ?? 0, createdAt: now, createdBy: uid, expiresAt });
    audit(tx, "staff.sign-in", { uid, staffId, staffName, target: { type: "staff", id: staffId, label: staffName }, details: { method: "badge" } });
    return { token, staffId, staffName, expiresAt };
  });
  if ("error" in result) throw new HttpError(result.status, result.error);
  return result;
}

/**
 * お客様に見える端末（セルフ注文・呼出表示）の「従業員」。ID とパスを確かめるだけで、切り替えのトークンは出さない
 * （確かめたあと、その端末でログアウトや端末メニューへ戻る操作をさせる）。確かめたことを操作ログに残す。
 */
export async function verifyStaffForTerminal(uid: string, input: unknown) {
  const parsed = staffVerifySchema.or(staffBadgeSignInSchema).parse(input);
  const { db, secret, staff, badge } = refs();
  if ("badge" in parsed) {
    return db.runTransaction(async tx => {
      const badgeDoc = await tx.get(badge(hashStaffToken(parsed.badge)));
      if (!badgeDoc.exists) throw new HttpError(401, "この担当者カードは使えません。新しいカードかIDとパスで確認してください。");
      const staffId = badgeDoc.get("staffId") as string;
      const doc = await tx.get(staff(staffId));
      if (!doc.exists || !doc.get("active")) throw new HttpError(403, "この担当者は無効になっています。");
      if (doc.get("mustChangePin")) throw new HttpError(403, "受付・会計の端末でパスを変更してから操作してください。");
      const staffName = doc.get("name") as string;
      audit(tx, "staff.terminal-unlock", { uid, staffId, staffName, target: { type: "staff", id: staffId, label: staffName }, details: { method: "badge" } });
      return { ok: true, staffName };
    });
  }
  const { code: staffCode, pin } = parsed;
  const result = await db.runTransaction(async (tx): Promise<PinFailure | { staffName: string }> => {
    const checked = await checkPin(tx, staffCode, pin, uid);
    if ("error" in checked) return checked;
    const staffName = checked.staffDoc.get("name") as string;
    tx.update(secret(checked.staffId), { failures: 0, lockedUntil: 0 });
    audit(tx, "staff.terminal-unlock", { uid, staffId: checked.staffId, staffName, target: { type: "staff", id: checked.staffId, label: staffName } });
    return { staffName };
  });
  if ("error" in result) throw new HttpError(result.status ?? 401, result.error);
  return { ok: true, staffName: result.staffName };
}

export async function signOutStaff(input: unknown) {
  const token = staffTokenSchema.safeParse((input as { staffToken?: unknown })?.staffToken);
  if (token.success) await refs().session(token.data).delete();
  return { ok: true };
}
