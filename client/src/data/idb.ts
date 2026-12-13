/**
 * Minimal promise wrapper over IndexedDB.
 *
 * Dexie is not used because the project has no Dexie dependency and the surface
 * needed here is small. Every call opens through `getIdb()`, which runs version
 * upgrades and, if the database cannot be opened at all, deletes it once and
 * reopens empty so a corrupt store cannot brick the app.
 */

export const DB_NAME = 'mmails-local';

/**
 * Bump this and extend `upgradeSchema` when a store or index changes.
 *  - v1: threads, details, outbox, kv
 *  - v2: drafts store and account-scoped indexes
 */
export const DB_VERSION = 2;

export const STORES = {
  threads: 'threads',
  details: 'details',
  outbox: 'outbox',
  drafts: 'drafts',
  kv: 'kv',
} as const;

let openPromise: Promise<IDBDatabase> | null = null;
let recoveryAttempted = false;

const INDEXES: ReadonlyArray<readonly [string, string, string]> = [
  [STORES.threads, 'accountId', 'accountId'],
  [STORES.details, 'accountId', 'accountId'],
  [STORES.outbox, 'accountId', 'accountId'],
  [STORES.outbox, 'status', 'status'],
  [STORES.drafts, 'accountId', 'accountId'],
];

function upgradeSchema(db: IDBDatabase, transaction: IDBTransaction): void {
  const ensure = (name: string, keyPath: string) => {
    if (!db.objectStoreNames.contains(name)) db.createObjectStore(name, { keyPath });
  };
  ensure(STORES.threads, 'key');
  ensure(STORES.details, 'key');
  ensure(STORES.outbox, 'id');
  ensure(STORES.drafts, 'id');
  ensure(STORES.kv, 'key');

  for (const [store, index, keyPath] of INDEXES) {
    if (!db.objectStoreNames.contains(store)) continue;
    const objectStore = transaction.objectStore(store);
    if (!objectStore.indexNames.contains(index)) objectStore.createIndex(index, keyPath, { unique: false });
  }
}

function openRaw(): Promise<IDBDatabase> {
  return new Promise((resolve, reject) => {
    if (typeof indexedDB === 'undefined') {
      reject(new Error('IndexedDB is not available in this browser.'));
      return;
    }
    const request = indexedDB.open(DB_NAME, DB_VERSION);

    request.onupgradeneeded = () => {
      const transaction = request.transaction;
      if (!transaction) return;
      upgradeSchema(request.result, transaction);
    };

    request.onblocked = () => {
      reject(new Error('Local storage is open in another tab running an older version.'));
    };
    request.onerror = () => reject(request.error ?? new Error('Could not open local storage.'));
    request.onsuccess = () => {
      const db = request.result;
      db.onversionchange = () => db.close();
      resolve(db);
    };
  });
}

/**
 * Opens (or reopens) the local database. A database that cannot be opened is
 * deleted once and reopened empty; cached mail is rebuildable from Gmail, so
 * this is a safe recovery path.
 */
export function getIdb(): Promise<IDBDatabase> {
  if (openPromise) return openPromise;
  openPromise = openRaw().catch(async (error: unknown) => {
    openPromise = null;
    if (recoveryAttempted) throw error;
    recoveryAttempted = true;
    await deleteLocalDatabase();
    return openRaw();
  });
  return openPromise;
}

export function deleteLocalDatabase(): Promise<void> {
  return new Promise((resolve, reject) => {
    if (typeof indexedDB === 'undefined') {
      resolve();
      return;
    }
    const request = indexedDB.deleteDatabase(DB_NAME);
    request.onsuccess = () => {
      openPromise = null;
      resolve();
    };
    request.onerror = () => reject(request.error ?? new Error('Could not reset local storage.'));
    request.onblocked = () => resolve();
  });
}

export function transactionDone(transaction: IDBTransaction): Promise<void> {
  return new Promise((resolve, reject) => {
    transaction.oncomplete = () => resolve();
    transaction.onerror = () => reject(transaction.error ?? new Error('Local storage transaction failed.'));
    transaction.onabort = () => reject(transaction.error ?? new Error('Local storage transaction was aborted.'));
  });
}

function requestResult<T>(request: IDBRequest<T>): Promise<T> {
  return new Promise((resolve, reject) => {
    request.onsuccess = () => resolve(request.result);
    request.onerror = () => reject(request.error ?? new Error('Local storage request failed.'));
  });
}

export async function idbGet<T>(store: string, key: IDBValidKey): Promise<T | null> {
  const db = await getIdb();
  const transaction = db.transaction(store, 'readonly');
  const result = await requestResult<T | undefined>(transaction.objectStore(store).get(key));
  return result ?? null;
}

export async function idbPut(store: string, value: unknown): Promise<void> {
  const db = await getIdb();
  const transaction = db.transaction(store, 'readwrite');
  transaction.objectStore(store).put(value);
  await transactionDone(transaction);
}

export async function idbPutMany(store: string, values: unknown[]): Promise<void> {
  if (values.length === 0) return;
  const db = await getIdb();
  const transaction = db.transaction(store, 'readwrite');
  const objectStore = transaction.objectStore(store);
  for (const value of values) objectStore.put(value);
  await transactionDone(transaction);
}

export async function idbDelete(store: string, key: IDBValidKey): Promise<void> {
  const db = await getIdb();
  const transaction = db.transaction(store, 'readwrite');
  transaction.objectStore(store).delete(key);
  await transactionDone(transaction);
}

export async function idbGetAll<T>(store: string): Promise<T[]> {
  const db = await getIdb();
  const transaction = db.transaction(store, 'readonly');
  return requestResult<T[]>(transaction.objectStore(store).getAll());
}

export async function idbGetAllByIndex<T>(store: string, indexName: string, key: IDBValidKey): Promise<T[]> {
  const db = await getIdb();
  const transaction = db.transaction(store, 'readonly');
  return requestResult<T[]>(transaction.objectStore(store).index(indexName).getAll(key));
}

export async function idbClear(store: string): Promise<void> {
  const db = await getIdb();
  const transaction = db.transaction(store, 'readwrite');
  transaction.objectStore(store).clear();
  await transactionDone(transaction);
}

/** True when the browser refused a write because the quota is full. */
export function isQuotaError(error: unknown): boolean {
  if (!(error instanceof Error)) return false;
  return (
    error.name === 'QuotaExceededError' ||
    error.name === 'NS_ERROR_DOM_QUOTA_REACHED' ||
    /quota/i.test(error.message)
  );
}
