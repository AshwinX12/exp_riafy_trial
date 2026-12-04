export const attachmentTypes = ['image/jpeg', 'image/png', 'image/webp', 'image/heic', 'image/heif', 'application/pdf'] as const
export const storedAttachmentTypes = ['image/jpeg', 'image/png', 'image/webp', 'application/pdf'] as const
export const attachmentLimit = 5
export const maxAttachmentBytes = 10 * 1024 * 1024

export function attachmentType(name: string, mimeType: string) {
  const extension = name.split('.').at(-1)?.toLowerCase()
  const types: Record<string, string> = {
    jpg: 'image/jpeg', jpeg: 'image/jpeg', png: 'image/png', webp: 'image/webp',
    heic: 'image/heic', heif: 'image/heif', pdf: 'application/pdf',
  }
  if (!mimeType || mimeType === 'application/octet-stream') return types[extension ?? ''] ?? ''
  return mimeType.toLowerCase()
}

export function attachmentProblem(name: string, mimeType: string, bytes: number, count: number) {
  if (count >= attachmentLimit) return 'A transaction can have up to five attachments.'
  if (bytes <= 0 || bytes > maxAttachmentBytes) return 'Each attachment must be between 1 byte and 10 MB.'
  if (!attachmentTypes.some((type) => type === attachmentType(name, mimeType))) return 'Choose a JPEG, PNG, WebP, HEIC or PDF file.'
}
export function quotaStatus(usage = 0, quota = 0, extra = 0) {
  const ratio = quota > 0 ? (usage + extra) / quota : 0
  return ratio >= 0.95 ? 'block' : ratio >= 0.8 ? 'warn' : 'ok'
}
