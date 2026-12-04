import { strFromU8, strToU8, unzip, zip, type Zippable } from 'fflate'
import { db, ledgerTables, record } from '../db/db'
import { readLedger } from '../db/queries'
import { requireValue, write } from '../db/integrity'
import type { Attachment, Base, Goal, Ledger, LedgerTable } from '../domain/model'
import { localTimestamp, today } from '../domain/dates'
import { attachmentPath, parseManifest, validateLedger, type Manifest } from './schema'
import { verifyZipFile, zipDirectory } from './zipIntegrity'
import { maxAttachmentBytes } from '../domain/attachments'
import { goalSaved } from '../domain/goals'

export function makeManifest(data: Ledger, { versionAttachmentPaths = false } = {}): Manifest {
  const attachments = data.attachments.map(({ blob: _blob, ...item }) => ({
    ...item, mimeType: item.mimeType as Manifest['attachments'][number]['mimeType'],
    file: attachmentPath(item, versionAttachmentPaths ? item.updatedAt : undefined),
  }))
  return {
    ...data, attachments, app: 'expense-manager-web', schemaVersion: 1, exportedAt: localTimestamp(),
    counts: Object.fromEntries(ledgerTables.map((name) => [name, data[name].length])),
  }
}
function blobBytes(bytes: Uint8Array) {
  return Uint8Array.from(bytes)
}
export async function fullBackup(data: Ledger) {
  const files: Zippable = { 'backup.json': strToU8(JSON.stringify(makeManifest(data), null, 2)) }
  await Promise.all(data.attachments.map(async (item) => {
    files[attachmentPath(item)] = [new Uint8Array(await item.blob.arrayBuffer()), { level: 0 }]
  }))
  const bytes = await new Promise<Uint8Array>((resolve, reject) => zip(files, (error, output) => error ? reject(error) : resolve(output)))
  return new Blob([blobBytes(bytes)], { type: 'application/zip' })
}

export interface PreparedImport { data: Ledger; includesFiles: boolean; manifest: Manifest }
export async function prepareImport(text: string, readFile?: (path: string) => Promise<Blob | undefined>): Promise<PreparedImport> {
  let input: unknown
  try { input = JSON.parse(text.replace(/^\uFEFF/, '')) }
  catch { throw new Error('The backup JSON is unreadable or truncated.') }
  const parsed = parseManifest(input)
  const attachments: Attachment[] = []
  if (readFile) {
    for (const { file, ...item } of parsed.attachments) {
      const blob = await readFile(file)
      requireValue(blob && blob.size === item.size, 'Missing or truncated attachment ' + item.name + '.')
      attachments.push({ ...item, blob: blob.slice(0, blob.size, item.mimeType) })
    }
  }
  return { data: { ...parsed, attachments }, manifest: parsed, includesFiles: Boolean(readFile) }
}
export async function openBackup(file: File) {
  if (file.name.toLowerCase().endsWith('.json')) return prepareImport(await file.text())
  requireValue(file.name.toLowerCase().endsWith('.zip'), 'Choose a .zip or .json backup.')
  const bytes = new Uint8Array(await file.arrayBuffer())
  const directory = zipDirectory(bytes)
  requireValue(directory.has('backup.json'), 'The ZIP is missing backup.json.')
  const entries = await new Promise<Record<string, Uint8Array>>((resolve, reject) =>
    unzip(bytes, { filter: ({ name, originalSize }) => name === 'backup.json' || (name.startsWith('attachments/') && originalSize <= maxAttachmentBytes) },
      (error, output) => error ? reject(new Error('The ZIP archive is corrupt or truncated.')) : resolve(output)),
  )
  verifyZipFile('backup.json', directory.get('backup.json'), entries['backup.json'])
  return prepareImport(strFromU8(entries['backup.json']), async (path) => {
    if (!entries[path]) return undefined
    verifyZipFile(path, directory.get(path), entries[path])
    return new Blob([blobBytes(entries[path])])
  })
}
export const fullBackupName = () => 'expense-manager-' + today() + '.zip'

function combine(existing: Base[], incoming: Base[]) {
  const byId = new Map(existing.map((item) => [item.id, item]))
  for (const item of incoming) {
    const old = byId.get(item.id)
    if (!old || item.updatedAt > old.updatedAt) byId.set(item.id, item)
  }
  return [...byId.values()]
}
function mergedLedger(current: Ledger, incoming: Ledger) {
  const merged = Object.fromEntries(ledgerTables.map((name) =>
    [name, combine(current[name], incoming[name])])) as unknown as Ledger
  const activeDefaults = merged.accounts.filter((account) => account.isDefault && !account.archived)
  if (activeDefaults.length !== 1 || merged.accounts.some((account) => account.isDefault && account.archived)) {
    const chosen = activeDefaults.find((account) => current.accounts.some((old) => old.id === account.id && old.isDefault)) ??
      activeDefaults[0] ?? merged.accounts.find((account) => !account.archived)
    merged.accounts = merged.accounts.map((account) => ({ ...account, isDefault: account.id === chosen?.id }))
  }
  return merged
}
async function persistTable<K extends LedgerTable>(table: K, data: Ledger) {
  const target = db.table<Ledger[K][number], string>(table)
  await target.clear()
  await target.bulkAdd(data[table])
}
export async function importBackup(
  prepared: PreparedImport, mode: 'merge' | 'replace', safetyCopy?: (data: Ledger) => Promise<void>,
) {
  const snapshot = mode === 'replace' ? await readLedger() : undefined
  if (mode === 'replace') validateLedger(prepared.data, prepared.manifest)
  if (snapshot && safetyCopy) await safetyCopy(snapshot)
  return write(async () => {
    const current = await readLedger()
    if (snapshot) {
      const signature = (data: Ledger) => JSON.stringify(ledgerTables.map((table) => data[table].map(({ id, updatedAt }) => [id, updatedAt])))
      requireValue(signature(current) === signature(snapshot), 'Data changed during the safety export. Retry Replace.')
    }
    const next = mode === 'replace' ? prepared.data : mergedLedger(current, prepared.data)
    validateLedger(next, prepared.manifest)
    next.goals = next.goals.map((goal) => {
      const complete = goalSaved(next.goalContributions, goal.id) >= goal.targetAmount
      if (complete === Boolean(goal.completedAt)) return goal
      return record<Goal>({ ...goal, completedAt: complete ? localTimestamp() : undefined }, goal)
    })
    for (const name of ledgerTables) await persistTable(name, next)
  })
}
