const DB_NAME = "folio_offline_v1";
const DB_VERSION = 1;
const STORE_SNAPSHOTS = "snapshots";
const STORE_QUEUE = "pending_mutations";
const STORE_META = "meta";

const SESSION_BOOT_PERF = typeof performance !== "undefined" ? performance.now() : 0;
let sessionBaseWallMs = Date.now();

function openDb() {
  return new Promise((resolve, reject) => {
    if (typeof indexedDB === "undefined") {
      reject(new Error("IndexedDB not available"));
      return;
    }
    const req = indexedDB.open(DB_NAME, DB_VERSION);
    req.onupgradeneeded = () => {
      const db = req.result;
      if (!db.objectStoreNames.contains(STORE_SNAPSHOTS)) {
        db.createObjectStore(STORE_SNAPSHOTS, { keyPath: "shopId" });
      }
      if (!db.objectStoreNames.contains(STORE_META)) {
        db.createObjectStore(STORE_META, { keyPath: "key" });
      }
      if (!db.objectStoreNames.contains(STORE_QUEUE)) {
        const q = db.createObjectStore(STORE_QUEUE, { keyPath: "seqId", autoIncrement: true });
        q.createIndex("by_shop", "shopId", { unique: false });
      }
    };
    req.onsuccess = () => resolve(req.result);
    req.onerror = () => reject(req.error || new Error("Failed to open IndexedDB"));
  });
}

async function withStore(storeName, mode, fn) {
  const db = await openDb();
  return new Promise((resolve, reject) => {
    const tx = db.transaction(storeName, mode);
    const store = tx.objectStore(storeName);
    let result;
    try {
      result = fn(store, tx);
    } catch (err) {
      reject(err);
      return;
    }
    tx.oncomplete = () => resolve(result);
    tx.onerror = () => reject(tx.error || new Error("IndexedDB transaction error"));
  });
}

function reqPromise(req) {
  return new Promise((resolve, reject) => {
    req.onsuccess = () => resolve(req.result);
    req.onerror = () => reject(req.error);
  });
}

export function getMonotonicClientNow() {
  const elapsed =
    (typeof performance !== "undefined" ? performance.now() : 0) - SESSION_BOOT_PERF;
  const monotonicEstimate = sessionBaseWallMs + Math.max(0, elapsed);
  const current = Math.max(Date.now(), monotonicEstimate);
  sessionBaseWallMs = current - Math.max(0, elapsed);
  return current;
}

export async function advanceHighWaterClock(serverTimeMs = 0) {
  const candidate = Math.max(getMonotonicClientNow(), Number(serverTimeMs) || 0);
  try {
    const db = await openDb();
    return await new Promise((resolve) => {
      const tx = db.transaction(STORE_META, "readwrite");
      const store = tx.objectStore(STORE_META);
      const getReq = store.get("highWaterNow");
      getReq.onsuccess = () => {
        const prev = Number(getReq.result?.value || 0);
        const next = Math.max(prev, candidate);
        store.put({ key: "highWaterNow", value: next });
        resolve(next);
      };
      getReq.onerror = () => resolve(candidate);
      tx.onerror = () => resolve(candidate);
    });
  } catch {
    return candidate;
  }
}

export async function getEffectiveNow(serverTimeMs = 0) {
  return advanceHighWaterClock(serverTimeMs);
}

export async function saveShopSnapshot(shopId, payload) {
  if (!shopId || !payload) return;
  const effectiveNow = await advanceHighWaterClock(payload.serverTime || 0);
  const record = {
    shopId,
    user: payload.user || null,
    products: Array.isArray(payload.products) ? payload.products : [],
    invoices: Array.isArray(payload.invoices) ? payload.invoices : [],
    draftItems: Array.isArray(payload.draftItems) ? payload.draftItems : [],
    brand: payload.brand || null,
    gstSettings: payload.gstSettings || null,
    uiConfig: payload.uiConfig || null,
    serverTime: payload.serverTime || effectiveNow,
    savedAt: effectiveNow
  };

  try {
    const db = await openDb();
    await new Promise((resolve, reject) => {
      const tx = db.transaction([STORE_SNAPSHOTS, STORE_META], "readwrite");
      tx.objectStore(STORE_SNAPSHOTS).put(record);
      tx.objectStore(STORE_META).put({ key: "activeShopId", value: shopId });
      tx.oncomplete = () => resolve();
      tx.onerror = () => reject(tx.error);
    });
  } catch {
  }
}

export async function loadActiveOfflineSession() {
  try {
    const db = await openDb();
    const activeMeta = await new Promise((resolve, reject) => {
      const tx = db.transaction(STORE_META, "readonly");
      const req = tx.objectStore(STORE_META).get("activeShopId");
      req.onsuccess = () => resolve(req.result?.value || null);
      req.onerror = () => reject(req.error);
    });
    if (!activeMeta) return null;

    const snapshot = await new Promise((resolve, reject) => {
      const tx = db.transaction(STORE_SNAPSHOTS, "readonly");
      const req = tx.objectStore(STORE_SNAPSHOTS).get(activeMeta);
      req.onsuccess = () => resolve(req.result || null);
      req.onerror = () => reject(req.error);
    });
    if (!snapshot?.user) return null;

    const pendingCount = await countPendingMutations(activeMeta);
    const effectiveNow = await advanceHighWaterClock(snapshot.serverTime || 0);
    return { snapshot, pendingCount, effectiveNow };
  } catch {
    return null;
  }
}

export async function clearOfflineSession(shopId) {
  try {
    const db = await openDb();
    await new Promise((resolve) => {
      const tx = db.transaction([STORE_META, STORE_SNAPSHOTS], "readwrite");
      tx.objectStore(STORE_META).delete("activeShopId");
      if (shopId) {
        tx.objectStore(STORE_SNAPSHOTS).delete(shopId);
      }
      tx.oncomplete = () => resolve();
      tx.onerror = () => resolve();
    });
  } catch {
  }
}

export async function enqueueMutation(shopId, op, args) {
  if (!shopId || !op) return 0;
  try {
    const db = await openDb();
    await new Promise((resolve, reject) => {
      const tx = db.transaction(STORE_QUEUE, "readwrite");
      const store = tx.objectStore(STORE_QUEUE);
      const index = store.index("by_shop");

      if (op === "saveDraft") {
        // Coalesce pending saveDraft entries for the same shop so only latest draft is synced
        const getReq = index.getAll(shopId);
        getReq.onsuccess = () => {
          const existing = (getReq.result || []).filter((item) => item.op === "saveDraft");
          for (const stale of existing) {
            store.delete(stale.seqId);
          }
          store.add({ shopId, op, args, createdAt: Date.now() });
        };
      } else {
        store.add({ shopId, op, args, createdAt: Date.now() });
      }

      tx.oncomplete = () => resolve();
      tx.onerror = () => reject(tx.error);
    });
    return await countPendingMutations(shopId);
  } catch {
    return 0;
  }
}

export async function getPendingMutations(shopId) {
  if (!shopId) return [];
  try {
    const db = await openDb();
    const list = await new Promise((resolve, reject) => {
      const tx = db.transaction(STORE_QUEUE, "readonly");
      const req = tx.objectStore(STORE_QUEUE).index("by_shop").getAll(shopId);
      req.onsuccess = () => resolve(req.result || []);
      req.onerror = () => reject(req.error);
    });
    return list.sort((a, b) => a.seqId - b.seqId);
  } catch {
    return [];
  }
}

export async function removePendingMutation(seqId) {
  try {
    await withStore(STORE_QUEUE, "readwrite", (store) => reqPromise(store.delete(seqId)));
  } catch {
  }
}

export async function countPendingMutations(shopId) {
  if (!shopId) return 0;
  try {
    const db = await openDb();
    return await new Promise((resolve) => {
      const tx = db.transaction(STORE_QUEUE, "readonly");
      const req = tx.objectStore(STORE_QUEUE).index("by_shop").count(shopId);
      req.onsuccess = () => resolve(Number(req.result || 0));
      req.onerror = () => resolve(0);
    });
  } catch {
    return 0;
  }
}
