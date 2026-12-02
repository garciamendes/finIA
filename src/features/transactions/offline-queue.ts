"use client";

import type { TransactionInput } from "./schemas";

/**
 * Entries saved while offline wait in IndexedDB and are sent when the
 * connection returns. Each entry carries its client-generated id, so a retry
 * after a lost response cannot create a duplicate (the server ignores known ids).
 */

export type PendingTransaction = TransactionInput & {
  queuedAt: number;
  /** Display-only details captured at entry time (the list shows them before sync). */
  display: {
    categoryName: string | null;
    categoryIcon: string | null;
    categoryColor: string | null;
    accountName: string;
  };
};

const DB_NAME = "byemoney";
const STORE = "pending-transactions";
export const QUEUE_EVENT = "byemoney:queue-changed";

function openDb(): Promise<IDBDatabase> {
  return new Promise((resolve, reject) => {
    const request = indexedDB.open(DB_NAME, 1);
    request.onupgradeneeded = () => request.result.createObjectStore(STORE, { keyPath: "id" });
    request.onsuccess = () => resolve(request.result);
    request.onerror = () => reject(request.error);
  });
}

async function withStore<T>(mode: IDBTransactionMode, fn: (store: IDBObjectStore) => IDBRequest<T>): Promise<T> {
  const db = await openDb();
  try {
    return await new Promise<T>((resolve, reject) => {
      const tx = db.transaction(STORE, mode);
      const request = fn(tx.objectStore(STORE));
      tx.oncomplete = () => resolve(request.result);
      tx.onerror = () => reject(tx.error);
      tx.onabort = () => reject(tx.error);
    });
  } finally {
    db.close();
  }
}

function notify() {
  window.dispatchEvent(new Event(QUEUE_EVENT));
}

export async function enqueue(entry: Omit<PendingTransaction, "queuedAt">): Promise<void> {
  const record: PendingTransaction = { ...entry, queuedAt: Date.now() };
  await withStore("readwrite", (s) => s.put(record));
  notify();
}

export async function listPending(householdId?: string): Promise<PendingTransaction[]> {
  if (typeof indexedDB === "undefined") return [];
  try {
    const all = (await withStore("readonly", (s) => s.getAll())) as PendingTransaction[];
    return all.filter((e) => !householdId || e.householdId === householdId).sort((a, b) => b.queuedAt - a.queuedAt);
  } catch {
    return [];
  }
}

export async function removePending(id: string): Promise<void> {
  await withStore("readwrite", (s) => s.delete(id));
  notify();
}

/** True when an error means "could not reach the server" (worth retrying later). */
export function isNetworkError(error: unknown): boolean {
  if (typeof navigator !== "undefined" && !navigator.onLine) return true;
  return error instanceof TypeError || (error instanceof Error && /fetch|network|load failed/i.test(error.message));
}

type Sender = (entry: TransactionInput) => Promise<{ ok: boolean; error?: string }>;

let syncing: Promise<{ sent: number; failed: number }> | null = null;

/**
 * Sends queued entries one by one. Network failures stop the run (try again
 * later); entries the server rejects are dropped and counted as failed.
 */
export function syncPending(send: Sender): Promise<{ sent: number; failed: number }> {
  syncing ??= (async () => {
    let sent = 0;
    let failed = 0;
    try {
      for (const entry of (await listPending()).reverse()) {
        const { queuedAt: _queuedAt, display: _display, ...input } = entry;
        let result: { ok: boolean; error?: string };
        try {
          result = await send(input);
        } catch (error) {
          if (isNetworkError(error)) break;
          throw error;
        }
        if (result.ok) {
          sent++;
          await removePending(entry.id);
        } else if (
          result.error === "unauthorized" ||
          result.error === "rate_limited" ||
          result.error === "unexpected"
        ) {
          break; // transient: keep the entry
        } else {
          failed++;
          await removePending(entry.id);
        }
      }
    } finally {
      syncing = null;
    }
    return { sent, failed };
  })();
  return syncing;
}
