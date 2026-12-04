import { getMeta, setMeta } from '../db/db'

export async function requestPersistence() {
  try {
    const persistent = await navigator.storage?.persisted?.() ?? false
    if (persistent || await getMeta('persistenceRequested')) return persistent
    await setMeta('persistenceRequested', true)
    return await navigator.storage?.persist?.() ?? false
  } catch {
    return false
  }
}
