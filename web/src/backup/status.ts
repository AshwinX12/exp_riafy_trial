import { differenceInCalendarDays, parseISO } from 'date-fns'
import { readableDate } from '../domain/dates'

type FolderPicker = (options: { mode: 'read' | 'readwrite' }) => Promise<FileSystemDirectoryHandle>
export const directoryPicker = () => typeof window === 'undefined'
  ? undefined
  : (window as Window & { showDirectoryPicker?: FolderPicker }).showDirectoryPicker

export const folderSupported = () => Boolean(directoryPicker())
export interface FolderState { status: 'off' | 'ready' | 'paused' | 'error'; name?: string; last?: string; error?: string }
export const backupTime = (value: string) => readableDate(value.slice(0, 10)) + ' at ' + value.slice(11, 16)
export function exportReminder(lastExport: string | undefined, installedAt: string | undefined) {
  const since = lastExport ?? installedAt
  return !folderSupported() && Boolean(since && differenceInCalendarDays(new Date(), parseISO(since)) >= 7)
}
