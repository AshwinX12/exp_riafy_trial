import { useEffect, useRef, useState } from 'react'
import type { Attachment } from '../domain/model'
import { download } from '../backup/files'
import { prepareAttachment } from './attachmentFiles'
import { Dialog, Icon, message } from './ui'

function useBlobUrl(blob: Blob | undefined) {
  const [url, setUrl] = useState('')
  useEffect(() => {
    if (!blob) return
    const address = URL.createObjectURL(blob)
    setUrl(address)
    return () => URL.revokeObjectURL(address)
  }, [blob])
  return url
}
function AttachmentTile({ file, onPreview, onRemove }: { file: Attachment; onPreview: () => void; onRemove: () => void }) {
  const url = useBlobUrl(file.blob)
  const pdf = file.mimeType === 'application/pdf'
  return <div className="attachment-tile">
    {pdf
      ? <a className="attachment-image" href={url || undefined} target="_blank" rel="noopener noreferrer" aria-label={'Preview ' + file.name}><Icon name="ledger" /> PDF</a>
      : <button className="attachment-image" type="button" onClick={onPreview} aria-label={'Preview ' + file.name}><img src={url || undefined} alt="" /></button>}
    <div className="attachment-meta"><b title={file.name}>{file.name}</b><small>{Math.ceil(file.size / 1024)} KB</small></div>
    <button type="button" className="icon-button" title="Download" aria-label={'Download ' + file.name} onClick={() => download(file.blob, file.name)}><Icon name="down" size={16} /></button>
    <button type="button" className="icon-button" title="Remove" aria-label={'Remove ' + file.name} onClick={onRemove}><Icon name="close" size={16} /></button>
  </div>
}
export function AttachmentPicker({ files, originals, onChange, onBusy }: {
  files: Attachment[]; originals: string[]; onChange: (files: Attachment[]) => void; onBusy: (busy: boolean) => void
}) {
  const [note, setNote] = useState('')
  const [preview, setPreview] = useState<Attachment>()
  const [busy, setBusy] = useState(false)
  const processing = useRef(false)
  const url = useBlobUrl(preview?.blob)
  async function add(selected: FileList | null) {
    if (!selected?.length || processing.current) return
    processing.current = true
    setBusy(true)
    onBusy(true)
    const next = [...files]
    const notes: string[] = []
    try {
      for (const file of Array.from(selected)) {
        try {
          const pending = next.reduce((sum, item) => sum + (originals.includes(item.id) ? 0 : item.size), 0)
          const { attachment, quota } = await prepareAttachment(file, next.length, pending)
          next.push(attachment)
          if (quota === 'warn') notes.push('Browser storage is at least 80% full.')
        } catch (error) { notes.push(message(error)) }
      }
      onChange(next)
      setNote([...new Set(notes)].join(' '))
    } finally {
      processing.current = false
      setBusy(false)
      onBusy(false)
    }
  }
  return <section className="form-section" onDragOver={(event) => event.preventDefault()} onDrop={(event) => {
    event.preventDefault()
    void add(event.dataTransfer.files)
  }}>
    <div className="section-line"><h3>Attachments</h3><small>{files.length} / 5</small></div>
    <div className="attachments">{files.map((file) => <AttachmentTile file={file} key={file.id} onPreview={() => setPreview(file)}
      onRemove={() => { if (!busy) { onChange(files.filter((item) => item.id !== file.id)); setNote('') } }} />)}</div>
    <div className="attachment-drop">
      <Icon name="clip" />
      <label className="button secondary file-button">Add file<input type="file" multiple disabled={busy}
        accept="image/jpeg,image/png,image/webp,image/heic,image/heif,application/pdf,.heic,.heif,.pdf"
        onChange={(event) => { void add(event.currentTarget.files); event.currentTarget.value = '' }} /></label>
      <label className="button secondary file-button camera-button">Take photo<input type="file" accept="image/*" capture="environment" disabled={busy}
        onChange={(event) => { void add(event.currentTarget.files); event.currentTarget.value = '' }} /></label>
      <small>{busy ? 'Preparing files…' : 'Drop files here · 10 MB each'}</small>
    </div>
    {note && <p className="form-error" role="alert">{note}</p>}
    {preview && <Dialog title={preview.name} onClose={() => setPreview(undefined)} wide><img className="lightbox" src={url || undefined} alt={preview.name} /></Dialog>}
  </section>
}
