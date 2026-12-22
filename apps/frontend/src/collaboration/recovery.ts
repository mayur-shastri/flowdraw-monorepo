import type { LiveSnapshot, MutationRequest } from "@flowdraw/core/diagram";

export interface Recovery {
  base: LiveSnapshot;
  pending: MutationRequest[];
  held: MutationRequest[];
  recoveryBase?: LiveSnapshot;
  stream?: string;
}
function database(): Promise<IDBDatabase> {
  return new Promise((resolve, reject) => {
    const request = indexedDB.open("flowdraw-collaboration", 1);
    request.onupgradeneeded = () => request.result.createObjectStore("recovery");
    request.onsuccess = () => resolve(request.result);
    request.onerror = () => reject(request.error);
  });
}
export async function readRecovery(key: string): Promise<Recovery | undefined> {
  const db = await database();
  try {
    return await new Promise((resolve, reject) => {
      const request = db.transaction("recovery").objectStore("recovery").get(key);
      request.onsuccess = () => resolve(request.result as Recovery | undefined);
      request.onerror = () => reject(request.error);
    });
  } finally { db.close(); }
}
export async function writeRecovery(key: string, recovery: Recovery): Promise<void> {
  const db = await database();
  try {
    await new Promise<void>((resolve, reject) => {
      const tx = db.transaction("recovery", "readwrite");
      tx.objectStore("recovery").put(recovery, key);
      tx.oncomplete = () => resolve();
      tx.onabort = () => reject(tx.error);
    });
  } finally { db.close(); }
}
