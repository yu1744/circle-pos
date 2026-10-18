import { resolve } from "node:path";
import "server-only";
import { applicationDefault, cert, getApps, initializeApp } from "firebase-admin/app";
import { getAuth } from "firebase-admin/auth";
import { getFirestore } from "firebase-admin/firestore";
import { adminConfig } from "./admin-config";

export function firebaseAdmin() {
  const config = adminConfig(process.env);
  const app = getApps()[0] ?? initializeApp({ projectId: config.projectId, credential: config.useAdc ? applicationDefault() : cert(resolve(config.keyPath!)) });
  return { auth: getAuth(app), db: getFirestore(app) };
}
