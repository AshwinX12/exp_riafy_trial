// @vitest-environment jsdom
import 'fake-indexeddb/auto'
import '@testing-library/jest-dom/vitest'
import { cleanup, fireEvent, render, screen, waitFor, within } from '@testing-library/react'
import { afterEach, beforeAll, beforeEach, describe, expect, it, vi } from 'vitest'
import { TransactionForm } from '../components/TransactionForm'
import { FeedbackProvider } from '../components/ui'
import { db, ledgerTables, record } from '../db/db'
import { seed } from '../db/seed'
import { readLedger } from '../db/queries'
import { saveGoal, savePerson, saveTransaction } from '../db/integrity'
import { accountBalances } from '../domain/balances'
import type { Attachment, Ledger, Transaction } from '../domain/model'

beforeAll(() => {
  if (!HTMLDialogElement.prototype.showModal) HTMLDialogElement.prototype.showModal = function () { this.open = true }
  if (!HTMLDialogElement.prototype.close) HTMLDialogElement.prototype.close = function () { this.open = false }
  URL.createObjectURL = () => 'blob:receipt-preview'
  URL.revokeObjectURL = () => {}
})
beforeEach(async () => {
  await db.transaction('rw', [...ledgerTables.map((name) => db[name]), db.meta], async () => {
    for (const name of ledgerTables) await db[name].clear()
    await db.meta.clear()
  })
  await seed()
})
afterEach(cleanup)

async function setup(tx?: Transaction) {
  const ledger = await readLedger()
  const close = vi.fn()
  function Harness({ data }: { data: Ledger }) {
    return <FeedbackProvider><TransactionForm ledger={data} tx={tx} close={close} /></FeedbackProvider>
  }
  render(<Harness data={ledger} />)
  const dialog = screen.getByRole('dialog')
  return { ledger, dialog, close }
}

describe('transaction form', () => {
  it('validates and saves expenses and income with the appropriate selections', async () => {
    const { ledger, dialog, close } = await setup()
    const save = within(dialog).getByRole('button', { name: 'Add transaction' })
    expect(save).toBeDisabled()
    fireEvent.change(screen.getByLabelText('Title'), { target: { value: 'Coffee at Starbucks' } })
    fireEvent.change(screen.getByLabelText(/^Amount/), { target: { value: '12.123' } })
    expect(save).toBeDisabled()
    fireEvent.change(screen.getByLabelText(/^Amount/), { target: { value: '250.00' } })
    fireEvent.change(screen.getByLabelText('Category', { exact: true }), { target: { value: ledger.categories.find(({ name }) => name === 'Food')!.id } })
    fireEvent.change(screen.getByLabelText('Subcategory'), { target: { value: ledger.subcategories.find(({ name }) => name === 'Coffee')!.id } })
    fireEvent.change(screen.getByLabelText('Payment method'), { target: { value: 'upi' } })
    expect(save).toBeEnabled()
    fireEvent.click(save)
    await waitFor(() => expect(close).toHaveBeenCalledOnce())
    const [tx] = await db.transactions.toArray()
    expect(tx).toMatchObject({ type: 'expense', amount: 25_000, paymentMethod: 'upi', title: 'Coffee at Starbucks' })
    fireEvent.click(screen.getByRole('button', { name: 'Income' }))
    expect(save).toBeDisabled()
    expect(within(screen.getByLabelText('Category', { exact: true })).queryByText('Food')).toBeNull()
    fireEvent.change(screen.getByLabelText('Category', { exact: true }), { target: { value: ledger.categories.find(({ name }) => name === 'Salary')!.id } })
    fireEvent.click(save)
    await waitFor(() => expect(close).toHaveBeenCalledTimes(2))
    expect(await db.transactions.where('type').equals('income').count()).toBe(1)
  })

  it('rejects a same-account transfer and removes category and payment fields', async () => {
    const { ledger, dialog, close } = await setup()
    fireEvent.click(screen.getByRole('button', { name: 'Transfer' }))
    fireEvent.change(screen.getByLabelText('Title'), { target: { value: 'Cash deposit' } })
    fireEvent.change(screen.getByLabelText(/^Amount/), { target: { value: '1000' } })
    expect(screen.queryByLabelText('Category')).toBeNull()
    expect(screen.queryByLabelText('Payment method')).toBeNull()
    const save = within(dialog).getByRole('button', { name: 'Add transaction' })
    fireEvent.change(screen.getByLabelText(/To account/), { target: { value: ledger.accounts.find(({ name }) => name === 'Cash')!.id } })
    expect(save).toBeDisabled()
    fireEvent.change(screen.getByLabelText(/To account/), { target: { value: ledger.accounts.find(({ name }) => name === 'Bank')!.id } })
    fireEvent.click(save)
    await waitFor(() => expect(close).toHaveBeenCalledOnce())
    const [tx] = await db.transactions.toArray()
    expect(tx.type).toBe('transfer')
    expect(tx.categoryId).toBeUndefined()
  })

  it('creates and selects a subcategory without clearing or saving the transaction draft', async () => {
    const { ledger, dialog, close } = await setup()
    const transaction = within(dialog)
    const add = transaction.getByRole('button', { name: 'Add new subcategory' })
    expect(add).toBeDisabled()
    const food = ledger.categories.find(({ name }) => name === 'Food')!
    fireEvent.change(transaction.getByLabelText('Category', { exact: true }), { target: { value: food.id } })
    fireEvent.change(transaction.getByLabelText('Title'), { target: { value: 'Afternoon tea' } })
    fireEvent.change(transaction.getByLabelText('Amount'), { target: { value: '75' } })
    fireEvent.click(add)
    const form = within(screen.getByRole('dialog', { name: 'Add subcategory' }))
    const name = form.getByLabelText('Name')
    const save = form.getByRole('button', { name: 'Save' })
    fireEvent.change(name, { target: { value: 'coffee' } })
    fireEvent.click(save)
    expect(await form.findByRole('alert')).toHaveTextContent('A subcategory with this name already exists.')
    fireEvent.change(name, { target: { value: 'tea' } })
    fireEvent.click(save)
    await waitFor(() => expect(screen.queryByRole('dialog', { name: 'Add subcategory' })).toBeNull())
    expect(transaction.getByLabelText('Subcategory')).toHaveDisplayValue('Tea')
    expect(transaction.getByLabelText('Title')).toHaveValue('Afternoon tea')
    expect(await db.transactions.count()).toBe(0)
    fireEvent.click(transaction.getByRole('button', { name: 'Add transaction' }))
    await waitFor(() => expect(close).toHaveBeenCalledOnce())
    const subcategory = await db.subcategories.where('[categoryId+name]').equals([food.id, 'Tea']).first()
    expect((await db.transactions.toArray())[0]).toMatchObject({ categoryId: food.id, subcategoryId: subcategory!.id })
  })

  it('adds money to a goal from Category without recording an expense', async () => {
    const fields = { targetAmount: 100_000, color: '#225544', archived: false }
    const goal = await saveGoal({ ...fields, name: 'Manali' })
    await saveGoal({ ...fields, name: 'Archived trip', archived: true })
    const { ledger, dialog, close } = await setup()
    const form = within(dialog)
    const category = form.getByLabelText('Category', { exact: true })
    const option = within(category).getByRole('option', { name: 'Manali (Goal)' }) as HTMLOptionElement
    expect(within(category).queryByRole('option', { name: 'Archived Trip (Goal)' })).toBeNull()
    fireEvent.change(category, { target: { value: option.value } })
    const submit = form.getByRole('button', { name: 'Add to goal' })
    expect(submit).toBeDisabled()
    expect(form.queryByLabelText('Title')).toBeNull()
    const bank = ledger.accounts.find(({ name }) => name === 'Bank')!
    fireEvent.change(form.getByLabelText('From account'), { target: { value: bank.id } })
    fireEvent.change(form.getByLabelText('Amount'), { target: { value: '500' } })
    fireEvent.change(form.getByLabelText('Date'), { target: { value: '2026-12-04' } })
    fireEvent.change(form.getByLabelText('Note'), { target: { value: 'For train tickets' } })
    expect(submit).toBeEnabled()
    fireEvent.click(submit)
    await waitFor(() => expect(close).toHaveBeenCalledOnce())
    const updated = await readLedger()
    expect(updated.transactions).toHaveLength(0)
    expect(updated.goalContributions).toMatchObject([{
      goalId: goal.id, accountId: bank.id, amount: 50_000, kind: 'add', date: '2026-12-04', note: 'For train tickets',
    }])
    expect(accountBalances(updated).get(bank.id)).toBe(-50_000)
  })

  it('deletes and restores a transaction with its attachment and split share', async () => {
    const ledger = await readLedger()
    const person = await savePerson('Alex')
    const blob = new Blob(['%PDF-1.7'], { type: 'application/pdf' })
    const file = record<Attachment>({ blob, mimeType: blob.type, name: 'receipt.pdf', size: blob.size, transactionId: '' })
    const tx = await saveTransaction({
      title: 'Dinner', amount: 90_000, type: 'expense', accountId: ledger.accounts.find(({ isDefault }) => isDefault)!.id,
      categoryId: ledger.categories.find(({ name }) => name === 'Food')!.id, occurredAt: '2026-12-04T10:00',
    }, undefined, [{ personId: person.id, share: 45_000 }], [file], [])
    await setup(tx)
    fireEvent.click(screen.getByRole('button', { name: 'Delete transaction' }))
    fireEvent.click(within(screen.getByRole('dialog', { name: 'Delete transaction?' })).getByRole('button', { name: 'Delete' }))
    const undo = await screen.findByRole('button', { name: 'Undo' })
    expect(await db.transactions.count()).toBe(0)
    expect(await db.attachments.count()).toBe(0)
    expect(await db.splitShares.count()).toBe(0)
    fireEvent.click(undo)
    await screen.findByText('Transaction restored.')
    expect(await db.transactions.count()).toBe(1)
    expect(await db.attachments.count()).toBe(1)
    expect(await db.splitShares.count()).toBe(1)
  })

  it('adds and removes pending attachments', async () => {
    await setup()
    const file = new File(['%PDF-1.7'], 'receipt.pdf', { type: 'application/pdf' })
    fireEvent.change(screen.getByLabelText('Add file'), { target: { files: [file] } })
    await screen.findByText('receipt.pdf')
    fireEvent.click(screen.getByRole('button', { name: 'Remove receipt.pdf' }))
    expect(screen.queryByText('receipt.pdf')).toBeNull()
    expect(await db.attachments.count()).toBe(0)
  })
})
