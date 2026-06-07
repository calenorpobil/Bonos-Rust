// Conexión a MongoDB reutilizable (solo servidor: API routes).
// Cachea el cliente entre invocaciones para evitar reconexiones en dev/HMR.
import { MongoClient, Db, Collection } from "mongodb";
import type {
  TokenDoc,
  PurchaseDoc,
  HolderDoc,
  CouponPaymentDoc,
} from "./types";

const MONGO_URI = process.env.MONGO_URI || "mongodb://localhost:27017";
const MONGO_DB = process.env.MONGO_DB || "solana_bonos";

let cached = (global as any)._mongo as
  | { client: MongoClient; db: Db }
  | undefined;

export async function getDb(): Promise<Db> {
  if (cached) return cached.db;
  const client = new MongoClient(MONGO_URI);
  await client.connect();
  const db = client.db(MONGO_DB);
  cached = { client, db };
  (global as any)._mongo = cached;
  await ensureIndexes(db);
  return db;
}

async function ensureIndexes(db: Db): Promise<void> {
  await db.collection("tokens").createIndex({ mint: 1 }, { unique: true });
  await db.collection("purchases").createIndex({ buyer: 1 });
  await db.collection("purchases").createIndex({ bondMint: 1 });
  await db.collection("holders").createIndex({ bondMint: 1, owner: 1 }, { unique: true });
  await db.collection("couponPayments").createIndex({ bondMint: 1 });
}

export async function tokens(): Promise<Collection<TokenDoc>> {
  return (await getDb()).collection<TokenDoc>("tokens");
}
export async function purchases(): Promise<Collection<PurchaseDoc>> {
  return (await getDb()).collection<PurchaseDoc>("purchases");
}
export async function holders(): Promise<Collection<HolderDoc>> {
  return (await getDb()).collection<HolderDoc>("holders");
}
export async function couponPayments(): Promise<Collection<CouponPaymentDoc>> {
  return (await getDb()).collection<CouponPaymentDoc>("couponPayments");
}
