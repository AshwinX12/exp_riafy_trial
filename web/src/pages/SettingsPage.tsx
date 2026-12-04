import { useState } from 'react'
import { useSearchParams } from 'react-router-dom'
import type { Ledger } from '../domain/model'
import { localTimestamp, today } from '../domain/dates'
import { setMeta } from '../db/db'
import { readLedger } from '../db/queries'
import { fullBackup, fullBackupName, importBackup, makeManifest, openBackup, type PreparedImport } from '../backup/exportImport'
import { download } from '../backup/files'
import { transactionsCsv } from '../backup/csv'
import { folderContainsBackup, folderSnapshots, linkFolder, openFolderBackup, pickFolder, resumeFolder, unlinkFolder } from '../backup/folderBackup'
import { backupTime, exportReminder, folderSupported, type FolderState } from '../backup/status'
import { ActionForm, ConfirmDialog, Dialog, Field, Icon, PageHeading, formText, message, useFeedback } from '../components/ui'

function storageSize(bytes: number) {
  const unit = bytes >= 1024 * 1024 ? 'MB' : bytes >= 1024 ? 'KB' : 'bytes'
  const scale = unit === 'MB' ? 1024 * 1024 : unit === 'KB' ? 1024 : 1
  return (bytes / scale).toLocaleString('en-IN', { maximumFractionDigits: 1 }) + ' ' + unit
}

export function SettingsPage({ ledger, persistent, folder, lastExport, installedAt, refreshFolder }: {
  ledger: Ledger; persistent: boolean; folder: FolderState; lastExport?: string; installedAt?: string; refreshFolder: () => void
}) {
  const [params, setParams] = useSearchParams()
  const [restoring, setRestoring] = useState(params.has('restore'))
  const [prepared, setPrepared] = useState<PreparedImport>()
  const [source, setSource] = useState<{ folder: Awaited<ReturnType<typeof pickFolder>>; copies: string[] }>()
  const [format, setFormat] = useState('zip')
  const [mode, setMode] = useState<'merge' | 'replace'>('merge')
  const [confirm, setConfirm] = useState('')
  const [busy, setBusy] = useState(false)
  const [restoreError, setRestoreError] = useState('')
  const [unlinking, setUnlinking] = useState(false)
  const feedback = useFeedback()
  function close() {
    setRestoring(false); setPrepared(undefined); setSource(undefined); setRestoreError(''); setConfirm(''); setMode('merge')
    if (params.has('restore')) setParams({}, { replace: true })
  }
  async function perform(action: () => Promise<unknown>, restore = false) {
    setBusy(true)
    setRestoreError('')
    try { await action() }
    catch (error) {
      if (error instanceof DOMException && error.name === 'AbortError') return
      if (restore) setRestoreError(message(error))
      else feedback({ text: message(error), error: true })
    } finally { setBusy(false) }
  }
  async function exportData() {
    await perform(async () => {
      const snapshot = await readLedger()
      if (format === 'zip') download(await fullBackup(snapshot), fullBackupName())
      if (format === 'json') download(new Blob([JSON.stringify(makeManifest(snapshot), null, 2)], { type: 'application/json' }), 'expense-manager-' + today() + '.json')
      if (format === 'csv') download(new Blob([transactionsCsv(snapshot)], { type: 'text/csv;charset=utf-8' }), 'transactions-' + today() + '.csv')
      if (format !== 'csv') await setMeta('lastExport', localTimestamp())
      feedback({ text: 'Export downloaded.' })
    })
  }
  async function restoreFolder() {
    await perform(async () => {
      const directory = await pickFolder('read')
      const copies = await folderSnapshots(directory)
      setSource({ folder: directory, copies })
    }, true)
  }
  return <>
    <PageHeading title="Settings" detail="Manage storage, backups, and access to your expense records." />
    {exportReminder(lastExport, installedAt) && <p className="banner" role="status">It has been at least 7 days since a restorable backup. Export a full ZIP to keep your records safe.</p>}
    <div className="settings-grid">
      <section className="panel section-panel">
        <div className="section-header"><div><h2>Local storage</h2><p>Records are stored in this browser profile.</p></div><span className="account-symbol"><Icon name="shield" /></span></div>
        <dl className="settings-data"><div><dt>Persistent</dt><dd>{persistent ? 'Yes' : 'No'}</dd></div>
          <div><dt>Attachment storage</dt><dd>{storageSize(ledger.attachments.reduce((total, item) => total + item.size, 0))}</dd></div>
          <div><dt>Last manual backup</dt><dd>{lastExport ? backupTime(lastExport) : 'Never'}</dd></div></dl>
      </section>
      {folderSupported() && <section className="panel section-panel">
        <div className="section-header"><div><h2>Automatic folder backup</h2><p>Keep a rolling backup in a folder you choose. A OneDrive folder can sync it to your other devices.</p></div></div>
        <dl className="settings-data"><div><dt>Folder</dt><dd>{folder.name || 'Unlinked'}</dd></div>
          <div><dt>Status</dt><dd>{folder.status === 'ready' ? 'Ready' : folder.status === 'error' ? 'Failed' : folder.status === 'paused' ? 'Paused' : 'Off'}</dd></div>
          <div><dt>Last backed up</dt><dd>{folder.last ? backupTime(folder.last) : 'Never'}</dd></div></dl>
        {folder.error && <p className="form-error" role="alert">{folder.error}</p>}
        <div className="item-actions settings-actions">
          <button className="button secondary" disabled={busy} onClick={() => void perform(async () => {
            const chosen = await pickFolder('readwrite')
            if (await folderContainsBackup(chosen) && !window.confirm('This folder already contains an Expense Manager backup. Use it for future backups from this browser?')) return
            await linkFolder(chosen); refreshFolder()
          })}>{folder.name ? 'Change backup folder' : 'Choose backup folder'}</button>
          {folder.status === 'paused' && <button className="button primary" onClick={() => void perform(async () => { await resumeFolder(); refreshFolder() })}>Resume backup</button>}
          {folder.name && <button className="text-button" onClick={() => setUnlinking(true)}>Unlink</button>}
        </div>
      </section>}
      <section className="panel section-panel">
        <div className="section-header"><div><h2>Export</h2><p>Download a restorable backup or a spreadsheet-ready transaction history.</p></div></div>
        <div className="export-controls"><Field label="File format"><select value={format} onChange={(event) => setFormat(event.target.value)}>
          <option value="zip">Full backup (.zip)</option><option value="json">Data only (.json)</option><option value="csv">Transactions (.csv)</option>
        </select></Field><button className="button primary" disabled={busy} onClick={() => void exportData()}><Icon name="down" size={16} /> Download</button></div>
        <p className="fine-print">{format === 'zip' ? 'Includes all records and attachment files.' :
          format === 'json' ? 'Includes records. Restoring this file leaves attachment files out.' : 'CSV opens in spreadsheets. Choose ZIP or JSON for a restorable backup.'}</p>
      </section>
      <section className="panel section-panel">
        <div className="section-header"><div><h2>Restore</h2><p>Merge a backup with this ledger or replace it after downloading a safety copy.</p></div></div>
        <button className="button secondary" onClick={() => setRestoring(true)}><Icon name="up" size={16} /> Restore from a backup</button>
      </section>
    </div>
    {restoring && <Dialog title="Restore from a backup" onClose={close}>
      {prepared ? <ActionForm label={mode === 'replace' ? 'Replace data' : 'Merge data'} danger={mode === 'replace'}
        disabled={mode === 'replace' && confirm !== 'REPLACE'} onCancel={close} onSave={async () => {
          await importBackup(prepared, mode, async (snapshot) => download(await fullBackup(snapshot), 'before-replace-' + fullBackupName()))
          close()
          feedback({ text: 'Backup restored.' })
        }}>
        <p>{prepared.manifest.counts.transactions} transactions · {prepared.manifest.counts.attachments} attachment records · {backupTime(prepared.manifest.exportedAt)}</p>
        {!prepared.includesFiles && <p className="banner">This JSON has no attachment files. Merge keeps your existing attachments. Replace removes them.</p>}
        <Field label="Restore mode"><select value={mode} onChange={(event) => { setMode(event.target.value as typeof mode); setConfirm('') }}>
          <option value="merge">Merge with existing data</option><option value="replace">Replace existing data</option>
        </select></Field>
        {mode === 'merge' ? <p>Records are matched by ID. Newer records win and deletions are kept local.</p> : <>
          <p>Replace overwrites the entire ledger. A full backup of your current data downloads first.</p>
          <Field label="Type REPLACE to confirm"><input value={confirm} onChange={(event) => setConfirm(event.target.value)} autoComplete="off" /></Field>
        </>}
      </ActionForm> : <div className="form-body restore-body">
        {source ? <ActionForm label="Read folder backup" onCancel={() => setSource(undefined)} onSave={async (data) => {
          setPrepared(await openFolderBackup(source.folder, formText(data, 'snapshot') || undefined))
        }}><Field label="Backup copy"><select name="snapshot"><option value="">Latest backup</option>
          {source.copies.map((copy) => <option value={copy} key={copy}>{copy}</option>)}</select></Field>
          <p>After restoring, choose this folder again to resume automatic backups.</p></ActionForm> : <>
          <label className="button secondary file-button"><Icon name="up" size={16} /> Pick a backup file<input type="file" accept=".zip,.json"
            disabled={busy} onChange={(event) => {
              const file = event.currentTarget.files?.[0]
              if (file) void perform(async () => { setPrepared(await openBackup(file)) }, true)
              event.currentTarget.value = ''
            }} /></label>
          {folderSupported() && <button className="button secondary" disabled={busy} onClick={() => void restoreFolder()}>Pick the backup folder</button>}
          {busy && <p role="status">Reading backup…</p>}
        </>}
        {restoreError && <p className="form-error" role="alert">{restoreError}</p>}
      </div>}
    </Dialog>}
    {unlinking && <ConfirmDialog title="Unlink backup folder?" detail="Existing backups stay in the folder. Future changes stop writing to it."
      confirmText="Unlink" onClose={() => setUnlinking(false)}
      onConfirm={async () => { await unlinkFolder(); refreshFolder(); setUnlinking(false) }} />}
  </>
}
