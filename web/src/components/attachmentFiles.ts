import { attachmentProblem, attachmentType, maxAttachmentBytes, quotaStatus } from '../domain/attachments'
import { record } from '../db/db'
import type { Attachment } from '../domain/model'

async function downscale(file: File, type: string) {
  let picture: ImageBitmap
  try { picture = await createImageBitmap(file) }
  catch {
    throw new Error(type.startsWith('image/hei')
      ? 'This browser cannot decode that HEIC image. Convert it to JPEG or PNG first.'
      : 'The browser could not read this image.')
  }
  try {
    const scale = Math.min(1, 1600 / Math.max(picture.width, picture.height))
    const canvas = document.createElement('canvas')
    canvas.width = Math.max(1, Math.round(picture.width * scale))
    canvas.height = Math.max(1, Math.round(picture.height * scale))
    const context = canvas.getContext('2d', { alpha: false })
    if (!context) throw new Error('This browser could not resize the image.')
    context.fillStyle = '#fff'
    context.fillRect(0, 0, canvas.width, canvas.height)
    context.drawImage(picture, 0, 0, canvas.width, canvas.height)
    return await new Promise<Blob>((resolve, reject) =>
      canvas.toBlob((blob) => blob ? resolve(blob) : reject(new Error('The browser could not save this image.')), 'image/jpeg', 0.8),
    )
  } finally { picture.close() }
}
export async function prepareAttachment(file: File, existingCount: number, pendingBytes: number) {
  const problem = attachmentProblem(file.name, file.type, file.size, existingCount)
  if (problem) throw new Error(problem)
  const estimate = await navigator.storage?.estimate?.().catch(() => undefined)
  if (quotaStatus(estimate?.usage, estimate?.quota, pendingBytes) === 'block') {
    throw new Error('Browser storage is at least 95% full. Remove attachments before adding more.')
  }
  const type = attachmentType(file.name, file.type)
  const blob = type === 'application/pdf' ? file.slice(0, file.size, type) : await downscale(file, type)
  if (blob.size > maxAttachmentBytes) throw new Error('The processed attachment exceeds 10 MB.')
  const quota = quotaStatus(estimate?.usage, estimate?.quota, pendingBytes + blob.size)
  if (quota === 'block') throw new Error('Adding this attachment would fill at least 95% of browser storage.')
  const name = type === 'application/pdf' ? file.name : file.name.replace(/\.[^.]*$/, '') + '.jpg'
  return { attachment: record<Attachment>({ transactionId: '', name, mimeType: blob.type, size: blob.size, blob }), quota }
}
