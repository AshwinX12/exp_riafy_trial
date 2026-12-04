import { strFromU8 } from 'fflate'
import { requireValue } from '../db/integrity'

const checksumTable = Uint32Array.from({ length: 256 }, (_, value) => {
  for (let bit = 0; bit < 8; bit++) value = (value >>> 1) ^ ((value & 1) ? 0xedb88320 : 0)
  return value
})
function crc32(bytes: Uint8Array) {
  let crc = 0xffffffff
  for (const value of bytes) crc = (crc >>> 8) ^ checksumTable[(crc ^ value) & 0xff]
  return (crc ^ 0xffffffff) >>> 0
}

interface ZipEntry { size: number; checksum: number }
export function zipDirectory(bytes: Uint8Array) {
  const view = new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength)
  const u16 = (offset: number) => view.getUint16(offset, true)
  const u32 = (offset: number) => view.getUint32(offset, true)
  const corrupt = 'The ZIP archive is corrupt or truncated.'
  const endLimit = Math.max(0, bytes.length - 22 - 65535)
  let end = bytes.length - 22
  while (end >= endLimit && (u32(end) !== 0x06054b50 || end + 22 + u16(end + 20) !== bytes.length)) end--
  requireValue(end >= endLimit && u16(end + 4) === 0 && u16(end + 6) === 0, corrupt)
  const count = u16(end + 10)
  const first = u32(end + 16)
  requireValue(first + u32(end + 12) === end && count === u16(end + 8), corrupt)
  const directory = new Map<string, ZipEntry>()
  let cursor = first
  for (let index = 0; index < count; index++) {
    requireValue(cursor + 46 <= end && u32(cursor) === 0x02014b50, corrupt)
    const nameEnd = cursor + 46 + u16(cursor + 28)
    const next = nameEnd + u16(cursor + 30) + u16(cursor + 32)
    requireValue(next <= end, corrupt)
    const name = strFromU8(bytes.subarray(cursor + 46, nameEnd))
    requireValue(!directory.has(name), 'The ZIP contains duplicate file names.')
    directory.set(name, { size: u32(cursor + 24), checksum: u32(cursor + 16) })
    cursor = next
  }
  requireValue(cursor === end, corrupt)
  return directory
}

export function verifyZipFile(name: string, entry: ZipEntry | undefined, bytes: Uint8Array | undefined) {
  requireValue(entry && bytes && entry.size === bytes.length && entry.checksum === crc32(bytes),
    'The ZIP contains a missing or corrupt file: ' + name + '.')
}
