import { liveQuery } from 'dexie'
import { db, getMeta, setMeta } from '../db/db'
import { readLedger } from '../db/queries'
import { requireValue } from '../db/integrity'
import { withLock } from '../db/recurring'
import { today } from '../domain/dates'
import { makeManifest, prepareImport } from './exportImport'
import { parseManifest } from './schema'
import { directoryPicker, folderSupported, type FolderState } from './status'

type PermissionOptions = { mode: 'read' | 'readwrite' }
type BackupDirectory = FileSystemDirectoryHandle & {
  queryPermission(options: PermissionOptions): Promise<PermissionState>
  requestPermission(options: PermissionOptions): Promise<PermissionState>
  keys(): AsyncIterableIterator<string>
}
const latest = 'expense-manager-backup.json'
const temporary = 'expense-manager-backup.tmp.json'
const readwrite = { mode: 'readwrite' } as const

export async function pickFolder(mode: 'read' | 'readwrite') {
  const choose = directoryPicker()
  requireValue(choose, 'Folder backup requires a compatible browser.')
  return await choose.call(window, { mode }) as BackupDirectory
}
export async function linkFolder(folder: BackupDirectory) {
  await db.transaction('rw', db.meta, () => db.meta.bulkPut([
    { key: 'folder', value: folder },
    { key: 'lastFolderBackup', value: undefined },
  ]))
}
export async function resumeFolder() {
  const folder = await getMeta<BackupDirectory>('folder')
  if (folder) await folder.requestPermission(readwrite)
}
export const unlinkFolder = () => setMeta('folder', undefined)

async function getFile(directory: FileSystemDirectoryHandle, name: string) {
  try { return await (await directory.getFileHandle(name)).getFile() }
  catch (error) {
    if (error instanceof DOMException && error.name === 'NotFoundError') return
    throw error
  }
}
async function putFile(directory: FileSystemDirectoryHandle, name: string, data: string | Blob) {
  const handle = await directory.getFileHandle(name, { create: true })
  const stream = await handle.createWritable()
  try {
    await stream.write(data)
    await stream.close()
  } catch (error) {
    await stream.abort().catch(() => {})
    throw error
  }
}
export async function openFolderBackup(folder: BackupDirectory, dated?: string) {
  const snapshot = await getFile(folder, dated ?? latest)
  requireValue(snapshot, 'This folder is missing ' + (dated ?? latest) + '.')
  return prepareImport(await snapshot.text(), async (path) => {
    const fileName = path.slice('attachments/'.length)
    try {
      const attachment = await getFile(await folder.getDirectoryHandle('attachments'), fileName)
      if (attachment) return attachment
    } catch (error) {
      if (!(error instanceof DOMException && error.name === 'NotFoundError')) throw error
    }
    if (dated) {
      try { return await getFile(await folder.getDirectoryHandle('attachment-history'), fileName) }
      catch (error) {
        if (!(error instanceof DOMException && error.name === 'NotFoundError')) throw error
      }
    }
  })
}
export async function folderSnapshots(folder: BackupDirectory) {
  const names: string[] = []
  for await (const name of folder.keys()) if (/^backup-\d{4}-\d{2}-\d{2}\.json$/.test(name)) names.push(name)
  return names.sort().reverse()
}

export async function folderContainsBackup(folder: BackupDirectory) {
  return Boolean(await getFile(folder, latest)) || (await folderSnapshots(folder)).length > 0
}

async function saveFolder(folder: BackupDirectory) {
  const ledger = await readLedger()
  const manifest = makeManifest(ledger, { versionAttachmentPaths: true })
  const attachments = await folder.getDirectoryHandle('attachments', { create: true }) as BackupDirectory
  const priorFile = await getFile(folder, latest)
  let priorPaths: string[] = []
  if (priorFile) {
    try { priorPaths = parseManifest(JSON.parse(await priorFile.text())).attachments.map(({ file }) => file) }
    catch { /* The new snapshot replaces an unreadable manifest. */ }
  }
  for (const [index, item] of ledger.attachments.entries()) {
    const name = manifest.attachments[index].file.slice('attachments/'.length)
    const previous = await getFile(attachments, name)
    if (!previous || previous.size !== item.size) await putFile(attachments, name, item.blob)
  }
  const json = JSON.stringify(manifest, null, 2)
  await putFile(folder, temporary, json)
  const staged = await getFile(folder, temporary)
  requireValue(staged, 'The staged backup file disappeared.')
  await putFile(folder, latest, staged)
  await putFile(folder, 'backup-' + today() + '.json', staged)
  await folder.removeEntry(temporary)
  const snapshots = await folderSnapshots(folder)
  for (const name of snapshots.slice(5)) await folder.removeEntry(name)
  const historyPaths = new Set<string>()
  for (const name of snapshots.slice(0, 5)) {
    const file = await getFile(folder, name)
    if (!file) continue
    try {
      for (const { file: path } of parseManifest(JSON.parse(await file.text())).attachments) historyPaths.add(path)
    } catch { /* A damaged dated copy does not block the active backup. */ }
  }
  const activePaths = new Set(manifest.attachments.map(({ file }) => file))
  const history = await folder.getDirectoryHandle('attachment-history', { create: true }) as BackupDirectory
  for (const path of priorPaths) {
    if (activePaths.has(path)) continue
    const name = path.slice('attachments/'.length)
    const previous = await getFile(attachments, name)
    if (!previous) continue
    if (historyPaths.has(path) && !(await getFile(history, name))) await putFile(history, name, previous)
    await attachments.removeEntry(name)
  }
  for await (const name of history.keys()) if (!historyPaths.has('attachments/' + name)) await history.removeEntry(name)
  await setMeta('lastFolderBackup', manifest.exportedAt)
  return manifest.exportedAt
}

export function watchFolder(onState: (state: FolderState) => void) {
  if (!folderSupported()) return () => {}
  let timer: ReturnType<typeof setTimeout> | undefined
  let stopped = false
  let sequence = 0
  let failure: FolderState | undefined
  function report(state: FolderState) { if (!stopped) onState(state) }
  async function refresh(save: boolean, ticket: number) {
    let folder: BackupDirectory | undefined
    let last: string | undefined
    try {
      folder = await getMeta<BackupDirectory>('folder')
      last = await getMeta<string>('lastFolderBackup')
      if (stopped || ticket !== sequence) return
      if (!folder) return report({ status: 'off' })
      const target = folder
      if (await folder.queryPermission(readwrite) !== 'granted') return report({ status: 'paused', name: folder.name, last })
      if (failure && last !== failure.last) failure = undefined
      if (!save) return report(failure ?? { status: 'ready', name: folder.name, last })
      const written = await withLock('expense-manager-folder', async () => {
        const active = await getMeta<BackupDirectory>('folder')
        if (!active || stopped || ticket !== sequence || !(await active.isSameEntry(target))) return
        return saveFolder(target)
      })
      if (written && ticket === sequence) {
        failure = undefined
        report({ status: 'ready', name: folder.name, last: written })
      }
    } catch (error) {
      if (ticket === sequence) {
        failure = { status: 'error', name: folder?.name, last, error: error instanceof Error ? error.message : String(error) }
        report(failure)
      }
    }
  }
  const subscription = liveQuery(async () => {
    const folder = await getMeta<BackupDirectory>('folder')
    if (folder) await readLedger()
  }).subscribe({
    next: () => {
      const ticket = ++sequence
      clearTimeout(timer)
      void refresh(false, ticket)
      timer = setTimeout(() => void refresh(true, ticket), 2000)
    },
    error: (error) => report({ status: 'error', error: String(error) }),
  })
  const focus = () => void refresh(false, sequence)
  window.addEventListener('focus', focus)
  return () => {
    stopped = true
    window.removeEventListener('focus', focus)
    clearTimeout(timer)
    subscription.unsubscribe()
  }
}
