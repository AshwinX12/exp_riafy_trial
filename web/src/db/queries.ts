import { useLiveQuery } from 'dexie-react-hooks'
import { db, ledgerTables } from './db'
import type { Ledger } from '../domain/model'

export async function readLedger() {
  return db.transaction('r', ledgerTables.map((name) => db[name]), async () =>
    Object.fromEntries(await Promise.all(ledgerTables.map(async (name) => [name, await db[name].toArray()]))) as unknown as Ledger,
  )
}

export function useLedger() {
  return useLiveQuery(readLedger)
}
