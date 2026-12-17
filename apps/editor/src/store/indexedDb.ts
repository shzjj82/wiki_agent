/** 打开本机 IndexedDB。升级回调由各存储自己定义，库名和对象仓库保持原样。 */
export function openIndexedDb(
  name: string,
  version: number,
  upgrade: (db: IDBDatabase) => void,
  onFail?: () => void,
): Promise<IDBDatabase> {
  return new Promise((resolve, reject) => {
    const request = indexedDB.open(name, version);
    request.onupgradeneeded = () => upgrade(request.result);
    request.onsuccess = () => resolve(request.result);
    request.onerror = () => {
      onFail?.();
      reject(request.error);
    };
  });
}
