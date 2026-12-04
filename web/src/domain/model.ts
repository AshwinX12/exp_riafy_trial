export interface Base { id: string; createdAt: string; updatedAt: string }
export const transactionTypes = ['expense', 'income', 'transfer'] as const
export const entryTypes = ['expense', 'income'] as const
export const paymentMethods = ['cash', 'upi', 'debit_card', 'credit_card', 'netbanking', 'wallet', 'cheque', 'other'] as const
export const accountKinds = ['cash', 'bank', 'credit_card', 'wallet', 'upi', 'other'] as const
export const frequencies = ['daily', 'weekly', 'monthly', 'yearly'] as const
export type TxType = typeof transactionTypes[number]
export type PaymentMethod = typeof paymentMethods[number]
export interface Transaction extends Base {
  type: TxType; title: string; amount: number; occurredAt: string; categoryId?: string
  subcategoryId?: string; accountId: string; toAccountId?: string; paymentMethod?: PaymentMethod
  note?: string; recurringRuleId?: string
}
export interface Category extends Base { name: string; color: string; kind: typeof entryTypes[number] }
export interface Subcategory extends Base { categoryId: string; name: string }
export interface Account extends Base {
  name: string; kind: typeof accountKinds[number]; openingBalance: number; color: string
  isDefault: boolean; archived: boolean
}
export interface Budget extends Base { categoryId: string; limit: number }
export interface RecurringRule extends Base {
  type: Category['kind']; title: string; amount: number; categoryId: string; subcategoryId?: string
  accountId: string; paymentMethod?: PaymentMethod; note?: string; frequency: typeof frequencies[number]
  startDate: string; endDate?: string; lastGeneratedOn?: string; active: boolean
}
export interface Goal extends Base {
  name: string; targetAmount: number; targetDate?: string; color: string; completedAt?: string; archived: boolean
}
export interface GoalContribution extends Base {
  goalId: string; accountId: string; amount: number; kind: 'add' | 'withdraw'; date: string; note?: string
}
export interface Attachment extends Base {
  transactionId: string; name: string; mimeType: string; size: number; blob: Blob
}
export interface Person extends Base { name: string; nameLower: string; archived: boolean }
export interface Loan extends Base {
  personId: string; direction: 'lent' | 'borrowed'; amount: number; date: string; dueDate?: string
  accountId: string; writtenOff: number; note?: string
}
export interface LoanPayment extends Base { loanId: string; amount: number; date: string; accountId: string; note?: string }
export interface SplitShare extends Base {
  transactionId: string; personId: string; share: number; settledAt?: string; settledAccountId?: string
}
export interface Ledger {
  transactions: Transaction[]; categories: Category[]; subcategories: Subcategory[]; accounts: Account[]
  budgets: Budget[]; recurring: RecurringRule[]; goals: Goal[]; goalContributions: GoalContribution[]
  attachments: Attachment[]; people: Person[]; loans: Loan[]; loanPayments: LoanPayment[]; splitShares: SplitShare[]
}
export type LedgerTable = keyof Ledger
export type Entry<T extends Base> = Omit<T, keyof Base>
