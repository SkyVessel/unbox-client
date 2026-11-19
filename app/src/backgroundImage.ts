// Keep the imported bytes local, including after the original file is moved or deleted.
export type BackgroundImage = {name: string; type: string; bytes: ArrayBuffer};

export async function backgroundImage(replacement?: BackgroundImage): Promise<BackgroundImage | undefined> {
  const db = await new Promise<IDBDatabase>((resolve, reject) => {
    const open = indexedDB.open('unbox-appearance', 1);
    open.onupgradeneeded = () => open.result.createObjectStore('images');
    open.onsuccess = () => resolve(open.result);
    open.onerror = () => reject(open.error);
  });
  try {
    return await new Promise((resolve, reject) => {
      const tx = db.transaction('images', replacement ? 'readwrite' : 'readonly');
      const store = tx.objectStore('images');
      const request = replacement ? store.put(replacement, 'background') : store.get('background');
      tx.oncomplete = () => resolve(replacement ?? request.result);
      tx.onabort = () => reject(tx.error);
    });
  } finally {
    db.close();
  }
}
