import { test } from "node:test";
import assert from "node:assert/strict";
import { staffCodeSchema, staffInputSchema, staffPinChangeSchema, staffPinSchema, staffSignInSchema, staffTokenSchema, weakPin } from "../src/lib/staff/domain";
import { hashPin, hashStaffToken, newStaffToken, verifyPin } from "../src/lib/staff/pin";

test("IDは数字1〜8桁、パスは数字4〜8桁", () => {
  for (const code of ["1", "01", "12345678"]) assert.equal(staffCodeSchema.safeParse(code).success, true);
  for (const code of ["", "123456789", "a1", "1 "]) assert.equal(staffCodeSchema.safeParse(code).success, false);
  for (const pin of ["0000", "12345678"]) assert.equal(staffPinSchema.safeParse(pin).success, true);
  for (const pin of ["123", "123456789", "abcd"]) assert.equal(staffPinSchema.safeParse(pin).success, false);
});
test("担当者の編集はパス空欄（変更しない）を許す", () => {
  const base = { name: "山田", code: "0001", active: true, manager: false, sortOrder: 1 };
  assert.equal(staffInputSchema.safeParse({ ...base, pin: "" }).success, true);
  assert.equal(staffInputSchema.safeParse({ ...base, pin: "1234" }).success, true);
  assert.equal(staffInputSchema.safeParse({ ...base, pin: "12" }).success, false);
  assert.equal(staffSignInSchema.safeParse({ code: "01", pin: "" }).success, false);
  assert.equal(staffInputSchema.safeParse({ name: "山田", code: "0001", pin: "", active: true, sortOrder: 1 }).success, false, "責任者かどうかは必須");
  assert.equal(staffCodeSchema.parse("0001"), "0001", "先頭の0を残す");
});
test("パスはハッシュで照合し、ソルトが毎回変わる", () => {
  const a = hashPin("1234"), b = hashPin("1234");
  assert.notEqual(a.hash, b.hash);
  assert.equal(verifyPin("1234", a.salt, a.hash), true);
  assert.equal(verifyPin("1235", a.salt, a.hash), false);
  assert.equal(a.hash.includes("1234"), false);
});
test("トークンは推測できない長さで、保存するのはハッシュ", () => {
  const token = newStaffToken();
  assert.equal(staffTokenSchema.safeParse(token).success, true);
  assert.notEqual(newStaffToken(), token);
  assert.notEqual(hashStaffToken(token), token);
  assert.equal(hashStaffToken(token), hashStaffToken(token));
});

test("責任者に使わせない弱いパス（繰り返し・連番）を見分ける", () => {
  for (const pin of ["0000", "1111", "1234", "4321", "0123", "9876", "7890", "12345678"]) assert.equal(weakPin(pin), true, pin);
  for (const pin of ["1357", "2580", "1123", "0912", "4729"]) assert.equal(weakPin(pin), false, pin);
});

test("本人のパス変更はトークン・今のパス・新しいパスがそろったときだけ受け付ける", () => {
  const staffToken = "a".repeat(64);
  assert.equal(staffPinChangeSchema.safeParse({ staffToken, currentPin: "2580", newPin: "1357" }).success, true);
  assert.equal(staffPinChangeSchema.safeParse({ staffToken, newPin: "1357" }).success, false, "今のパスが必須");
  assert.equal(staffPinChangeSchema.safeParse({ currentPin: "2580", newPin: "1357" }).success, false, "本人のトークンが必須");
  assert.equal(staffInputSchema.safeParse({ name: "山田", code: "0001", pin: "1357", currentPin: "2580", active: true, manager: false, sortOrder: 1 }).success, false, "管理画面の保存に今のパスは使わない");
});
