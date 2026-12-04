import type { SplitShare, Transaction } from './model'

export const equalShare = (amount: number, others: number) => Math.floor(amount / (others + 1))
export const othersTotal = (shares: Pick<SplitShare, 'share'>[]) => shares.reduce((sum, share) => sum + share.share, 0)
export const myShare = (transaction: Transaction, shares: SplitShare[]) =>
  transaction.amount - othersTotal(shares.filter((share) => share.transactionId === transaction.id))

export function indexShares(shares: SplitShare[]) {
  const byTransaction = new Map<string, SplitShare[]>()
  for (const share of shares) {
    const group = byTransaction.get(share.transactionId)
    if (group) group.push(share)
    else byTransaction.set(share.transactionId, [share])
  }
  return byTransaction
}
