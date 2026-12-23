export const characterStore = 'characters'
export const folderStore = 'library-folders'
export const combatStore = 'combat-enemies'
export const zoneStore = 'environmental-zones'
export const transferStore = 'transfer-consent'
export const entryStore = 'saved-entries'
const databaseVersion = 8

function openDatabase(): Promise<IDBDatabase> {
  return new Promise((resolve, reject) => {
    const request = indexedDB.open('mutts-companion', databaseVersion)
    let blocked = false
    request.onupgradeneeded = (event) => {
      if (blocked) {
        request.transaction?.abort()
        return
      }
      if (event.oldVersion < 8) request.result.createObjectStore(entryStore, { keyPath: 'id' })
      if (event.oldVersion < 7) request.result.createObjectStore(transferStore)
      if (event.oldVersion < 6) request.result.createObjectStore(zoneStore, { keyPath: 'id' })
      if (event.oldVersion < 1) request.result.createObjectStore(characterStore, { keyPath: 'id' })
      if (event.oldVersion < 5) request.result.createObjectStore(combatStore, { keyPath: 'id' })
      if (event.oldVersion < 3) request.result.createObjectStore(folderStore, { keyPath: 'id' })
    }
    request.onblocked = () => {
      blocked = true
      reject(new Error('Close other MUTTS tabs and try again.'))
    }
    request.onerror = () => reject(request.error)
    request.onsuccess = () => {
      const database = request.result
      database.onversionchange = () => database.close()
      if (blocked) database.close()
      else resolve(database)
    }
  })
}

export function transact<T>(
  storeName: string,
  mode: IDBTransactionMode,
  operation: (store: IDBObjectStore, done: (result: T) => void, abort: (reason: Error) => void) => void,
): Promise<T> {
  return transactStores([storeName], mode, (transaction, done, abort) =>
    operation(transaction.objectStore(storeName), done, abort),
  )
}

export async function transactStores<T>(
  storeNames: string[],
  mode: IDBTransactionMode,
  operation: (transaction: IDBTransaction, done: (result: T) => void, abort: (reason: Error) => void) => void,
): Promise<T> {
  const database = await openDatabase()
  try {
    return await new Promise<T>((resolve, reject) => {
      const transaction = database.transaction(storeNames, mode)
      let result: T
      let reason: Error | undefined
      transaction.oncomplete = () => resolve(result)
      transaction.onabort = () => reject(reason ?? transaction.error ?? new Error('Storage transaction was interrupted.'))
      operation(
        transaction,
        (value) => { result = value },
        (error) => {
          reason = error
          transaction.abort()
        },
      )
    })
  } finally {
    database.close()
  }
}
