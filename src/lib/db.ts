import { openDB, type IDBPDatabase } from 'idb'

/**
 * Local storage for everything the user logs. Data never leaves the device
 * except through the backup export.
 */
export type StoreName = 'sessions' | 'routines' | 'body' | 'exercises' | 'kv'

const DB_NAME = 'amethyst'
const DB_VERSION = 1

let dbp: Promise<IDBPDatabase> | null = null
/** In-memory fallback when IndexedDB is unavailable (e.g. some private browsing modes). */
let memory: Map<StoreName, Map<string, unknown>> | null = null

function open(): Promise<IDBPDatabase> {
  dbp ??= openDB(DB_NAME, DB_VERSION, {
    upgrade(db) {
      for (const name of ['sessions', 'routines', 'body', 'exercises'] as const) {
        if (!db.objectStoreNames.contains(name)) db.createObjectStore(name, { keyPath: 'id' })
      }
      if (!db.objectStoreNames.contains('kv')) db.createObjectStore('kv')
    },
  })
  return dbp
}

export async function initStorage(): Promise<boolean> {
  try {
    if (!('indexedDB' in globalThis)) throw new Error('no indexedDB')
    await open()
    return true
  } catch {
    memory = new Map()
    return false
  }
}

function mem(name: StoreName) {
  let m = memory!.get(name)
  if (!m) memory!.set(name, (m = new Map()))
  return m
}

export async function getAll<T>(name: StoreName): Promise<T[]> {
  if (memory) return [...mem(name).values()] as T[]
  return (await open()).getAll(name) as Promise<T[]>
}

export async function put<T extends { id: string }>(name: StoreName, value: T): Promise<void> {
  if (memory) return void mem(name).set(value.id, structuredClone(value))
  await (await open()).put(name, value)
}

export async function putMany<T extends { id: string }>(name: StoreName, values: T[]): Promise<void> {
  if (memory) {
    for (const v of values) mem(name).set(v.id, structuredClone(v))
    return
  }
  const tx = (await open()).transaction(name, 'readwrite')
  await Promise.all([...values.map((v) => tx.store.put(v)), tx.done])
}

export async function remove(name: StoreName, id: string): Promise<void> {
  if (memory) return void mem(name).delete(id)
  await (await open()).delete(name, id)
}

export async function clearAll(): Promise<void> {
  if (memory) return void memory.clear()
  const db = await open()
  for (const name of ['sessions', 'routines', 'body', 'exercises', 'kv'] as const) await db.clear(name)
}

export async function getKV<T>(key: string): Promise<T | undefined> {
  if (memory) return mem('kv').get(key) as T | undefined
  return (await open()).get('kv', key) as Promise<T | undefined>
}

export async function setKV<T>(key: string, value: T): Promise<void> {
  if (memory) return void mem('kv').set(key, value)
  await (await open()).put('kv', value, key)
}

export const usingMemoryFallback = () => memory !== null

/**
 * Keeps no more than `most` of something that can be made again, each under `key(id)`: the ones that went longest without
 * being used leave first. The order is kept in `list`.
 */
export function shelf(list: string, most: number, key: (id: string) => string) {
  let kept: Promise<string[]> | undefined
  const all = () => (kept ??= getKV<string[]>(list).then((ids) => ids ?? []))
  return {
    ids: all,
    async add(id: string, value: unknown) {
      await setKV(key(id), value)
      const ids = await all()
      if (ids.includes(id)) ids.splice(ids.indexOf(id), 1)
      ids.push(id)
      for (const old of ids.splice(0, Math.max(0, ids.length - most))) void remove('kv', key(old))
      await setKV(list, ids)
    },
    async take<T>(id: string): Promise<T | undefined> {
      const value = await getKV<T>(key(id))
      const ids = await all()
      if (value && ids.includes(id)) ids.push(...ids.splice(ids.indexOf(id), 1))
      return value
    },
  }
}
