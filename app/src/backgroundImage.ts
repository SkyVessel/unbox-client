// Version 1 stored a single import under "background". Keep that key selectable.
type StoredImage = {name: string; type: string; bytes: ArrayBuffer};
export type GalleryPicture = {id: string; name: string; url: string};

async function imageTransaction<T>(mode: IDBTransactionMode, operation: (store: IDBObjectStore) => () => T): Promise<T> {
  const db = await new Promise<IDBDatabase>((resolve, reject) => {
    const open = indexedDB.open('unbox-appearance', 1);
    open.onupgradeneeded = () => open.result.createObjectStore('images');
    open.onsuccess = () => resolve(open.result);
    open.onerror = () => reject(open.error);
  });
  try {
    return await new Promise<T>((resolve, reject) => {
      const tx = db.transaction('images', mode);
      const result = operation(tx.objectStore('images'));
      tx.oncomplete = () => resolve(result());
      tx.onabort = () => reject(tx.error);
    });
  } finally {
    db.close();
  }
}

export function listBackgrounds() {
  return imageTransaction('readonly', store => {
    const entries: {id: string; image: StoredImage}[] = [];
    const request = store.openCursor();
    request.onsuccess = () => {
      const cursor = request.result;
      if (!cursor) return;
      entries.push({id: String(cursor.key), image: cursor.value});
      cursor.continue();
    };
    return () => entries;
  });
}

export function saveBackground(id: string, image: StoredImage) {
  return imageTransaction('readwrite', store => {
    store.add(image, id);
    return () => undefined;
  });
}

export function deleteBackground(id: string) {
  return imageTransaction('readwrite', store => {
    store.delete(id);
    return () => undefined;
  });
}
