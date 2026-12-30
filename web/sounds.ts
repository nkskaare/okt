// Voice messages that are not written down yet. Kept by the browser, so they
// survive if the phone closes the page before there is contact with the server.

interface Kept {
  type: string;
  bytes: ArrayBuffer;
}

async function use<T>(mode: IDBTransactionMode, action: (store: IDBObjectStore) => IDBRequest<T>): Promise<T> {
  const db = await new Promise<IDBDatabase>((resolve, reject) => {
    const opening = indexedDB.open("okt", 1);
    opening.onupgradeneeded = () => opening.result.createObjectStore("sounds");
    opening.onsuccess = () => resolve(opening.result);
    opening.onerror = () => reject(opening.error);
  });
  try {
    return await new Promise<T>((resolve, reject) => {
      const change = db.transaction("sounds", mode);
      const request = action(change.objectStore("sounds"));
      change.oncomplete = () => resolve(request.result);
      change.onerror = change.onabort = () => reject(change.error);
    });
  } finally {
    db.close();
  }
}

export const keepSound = async (id: string, sound: Blob) => {
  const kept: Kept = { type: sound.type, bytes: await sound.arrayBuffer() };
  await use("readwrite", (s) => s.put(kept, id));
};
export const keptSound = async (id: string): Promise<Blob | null> => {
  const kept = await use<Kept | undefined>("readonly", (s) => s.get(id));
  return kept ? new Blob([kept.bytes], { type: kept.type }) : null;
};
export const dropSound = (id: string) => use("readwrite", (s) => s.delete(id));
export const dropSounds = () => use("readwrite", (s) => s.clear());
