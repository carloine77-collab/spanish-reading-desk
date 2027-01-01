const DB_NAME = "spanish-reading-desk";
const DB_VERSION = 3;
const STORES = ["vocabulary", "highlights", "annotations", "chapterNotes", "progress", "readingTime"];

function openDatabase() {
  return new Promise((resolve, reject) => {
    const request = indexedDB.open(DB_NAME, DB_VERSION);
    request.onupgradeneeded = () => {
      const db = request.result;
      if (!db.objectStoreNames.contains("vocabulary")) db.createObjectStore("vocabulary", { keyPath: "key" });
      if (!db.objectStoreNames.contains("highlights")) db.createObjectStore("highlights", { keyPath: "id" });
      if (!db.objectStoreNames.contains("annotations")) db.createObjectStore("annotations", { keyPath: "id" });
      if (!db.objectStoreNames.contains("chapterNotes")) db.createObjectStore("chapterNotes", { keyPath: "key" });
      if (!db.objectStoreNames.contains("progress")) db.createObjectStore("progress", { keyPath: "bookId" });
      if (!db.objectStoreNames.contains("readingTime")) db.createObjectStore("readingTime", { keyPath: "key" });
    };
    request.onsuccess = () => {
      const db = request.result;
      db.onversionchange = () => db.close();
      resolve(db);
    };
    request.onblocked = () => reject(new Error("本地阅读数据库正在被旧页面占用，请关闭其他阅读工作台标签页后重新加载。"));
    request.onerror = () => reject(request.error);
  });
}

async function transaction(storeName, mode, operation) {
  const db = await openDatabase();
  return new Promise((resolve, reject) => {
    const tx = db.transaction(storeName, mode);
    const store = tx.objectStore(storeName);
    let result;
    try { result = operation(store); } catch (error) { reject(error); db.close(); return; }
    tx.oncomplete = () => {
    const value = result && typeof result === "object" && "result" in result ? result.result : result;
    db.close();
    resolve(value);
  };
    tx.onerror = () => { db.close(); reject(tx.error); };
    tx.onabort = () => { db.close(); reject(tx.error); };
  });
}

export async function getAll(storeName) {
  return transaction(storeName, "readonly", store => store.getAll());
}
export async function put(storeName, value) {
  return transaction(storeName, "readwrite", store => store.put(value));
}
export async function remove(storeName, key) {
  return transaction(storeName, "readwrite", store => store.delete(key));
}
export async function get(storeName, key) {
  return transaction(storeName, "readonly", store => store.get(key));
}
export async function exportPersonalData() {
  const data = { format: "spanish-reading-desk-backup", schemaVersion: 1, exportedAt: new Date().toISOString(), stores: {} };
  for (const name of STORES) data.stores[name] = await getAll(name);
  return data;
}
export async function importPersonalData(data) {
  if (!data || data.format !== "spanish-reading-desk-backup" || !data.stores) throw new Error("备份文件格式不正确。");
  for (const name of STORES) {
    const records = data.stores[name];
    if (!Array.isArray(records)) continue;
    for (const record of records) await put(name, record);
  }
  return true;
}
