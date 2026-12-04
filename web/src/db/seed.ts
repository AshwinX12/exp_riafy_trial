import { db, record } from './db'
import type { Account, Category, Subcategory } from '../domain/model'

export const palette = ['#a95e37', '#316665', '#735297', '#a7842c', '#ac4d67', '#4b64a0', '#55743c', '#756c5d']
export const fallbackNames = { expense: 'Other', income: 'Other income' }
const seedTime = '2000-01-01T00:00:00.000'
const seedId = (index: number) => '00000000-0000-4000-8000-' + String(index).padStart(12, '0')

export async function seed() {
  await db.transaction('rw', [db.meta, db.accounts, db.categories, db.subcategories, db.attachments, db.transactions], async () => {
    if (!(await db.meta.get('initialized'))) {
      const groups = {
        expense: ['Food', 'Transport', 'Shopping', 'Bills', 'Health', 'Entertainment', 'Groceries', 'Other'],
        income: ['Salary', 'Freelance', 'Interest', 'Gifts', 'Other income'],
      } as const
      const categories = Object.entries(groups).flatMap(([kind, names]) => names.map((name, index) => ({
        ...record<Category>({ name, kind: kind as Category['kind'], color: palette[index] }, undefined, seedId(index + (kind === 'expense' ? 1 : 9))),
        createdAt: seedTime, updatedAt: seedTime,
      })))
      await db.categories.bulkAdd(categories)
      let subcategoryIndex = 14
      for (const [parent, names] of Object.entries({ Food: ['Restaurants', 'Coffee'], Transport: ['Fuel', 'Cab'] })) {
        const categoryId = categories.find(({ name }) => name === parent)!.id
        await db.subcategories.bulkAdd(names.map((name) => ({
          ...record<Subcategory>({ categoryId, name }, undefined, seedId(subcategoryIndex++)), createdAt: seedTime, updatedAt: seedTime,
        })))
      }
      await db.accounts.bulkAdd([
        { ...record<Account>({ name: 'Cash', kind: 'cash', isDefault: true, color: '#316665', archived: false, openingBalance: 0 }, undefined, seedId(18)), createdAt: seedTime, updatedAt: seedTime },
        { ...record<Account>({ name: 'Bank', kind: 'bank', isDefault: false, color: '#735297', archived: false, openingBalance: 0 }, undefined, seedId(19)), createdAt: seedTime, updatedAt: seedTime },
      ])
      await db.meta.put({ key: 'initialized', value: true })
    }
    const attachments = await db.attachments.toArray()
    const transactionIds = new Set(await db.transactions.toCollection().primaryKeys())
    await db.attachments.bulkDelete(attachments.filter(({ transactionId }) => !transactionIds.has(transactionId)).map(({ id }) => id))
  })
}
