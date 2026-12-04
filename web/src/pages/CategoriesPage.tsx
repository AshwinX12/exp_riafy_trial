import { useState } from 'react'
import type { Category, Ledger, Subcategory } from '../domain/model'
import { entryTypes } from '../domain/model'
import { label } from '../domain/dates'
import { deleteCategory, deleteSubcategory, saveCategory } from '../db/integrity'
import { fallbackNames, palette } from '../db/seed'
import { SubcategoryForm } from '../components/SubcategoryForm'
import { ActionForm, ConfirmDialog, Dialog, Field, Icon, PageHeading, formText } from '../components/ui'

export function CategoriesPage({ ledger }: { ledger: Ledger }) {
  const [editing, setEditing] = useState<Category | null>()
  const [child, setChild] = useState<{ category: Category; item?: Subcategory }>()
  const [deleting, setDeleting] = useState<Category | Subcategory>()
  return <>
    <PageHeading title="Categories" detail="Organize expenses and income with categories and subcategories."
      actions={<button className="button primary" onClick={() => setEditing(null)}><Icon name="plus" /> Add category</button>} />
    <div className="summary-grid">{entryTypes.map((kind) => <section className="panel section-panel" key={kind}>
      <div className="section-header"><h2>{label(kind)} categories</h2></div>
      {ledger.categories.filter((category) => category.kind === kind).map((category) => <article className="category-item" key={category.id}>
        <div className="section-line"><h3><i style={{ backgroundColor: category.color }} />{category.name}</h3><div className="item-actions">
          <button className="text-button" onClick={() => setEditing(category)}>Edit</button>
          {category.name !== fallbackNames[kind] && <button className="text-button danger-text" onClick={() => setDeleting(category)}>Delete</button>}
        </div></div>
        {ledger.subcategories.filter((sub) => sub.categoryId === category.id).map((sub) => <div className="subcategory-row section-line" key={sub.id}>
          <span>{sub.name}</span><div className="item-actions"><button className="text-button" onClick={() => setChild({ category, item: sub })}>Edit</button>
            <button className="text-button danger-text" onClick={() => setDeleting(sub)}>Delete</button></div>
        </div>)}
        <button className="text-button" onClick={() => setChild({ category })}><Icon name="plus" size={14} /> Add subcategory</button>
      </article>)}
    </section>)}</div>
    {editing !== undefined && <Dialog title={editing ? 'Edit category' : 'Add category'} onClose={() => setEditing(undefined)}>
      <ActionForm onCancel={() => setEditing(undefined)} onSave={async (data) => {
        await saveCategory({
          name: formText(data, 'name'), kind: editing?.kind ?? formText(data, 'kind') as Category['kind'], color: formText(data, 'color'),
        }, editing?.id)
        setEditing(undefined)
      }}>
        <Field label="Name"><input name="name" defaultValue={editing?.name} autoFocus required
          readOnly={Boolean(editing && editing.name === fallbackNames[editing.kind])} /></Field>
        <div className="form-grid"><Field label="Type"><select name="kind" defaultValue={editing?.kind ?? 'expense'} disabled={Boolean(editing)}>
          {entryTypes.map((kind) => <option key={kind} value={kind}>{label(kind)}</option>)}</select></Field>
          <Field label="Color"><input name="color" type="color" defaultValue={editing?.color ?? palette[0]} /></Field></div>
      </ActionForm>
    </Dialog>}
    {child && <SubcategoryForm category={child.category} subcategory={child.item}
      onClose={() => setChild(undefined)} onSaved={() => setChild(undefined)} />}
    {deleting && <ConfirmDialog title={'Delete ' + deleting.name + '?'} onClose={() => setDeleting(undefined)}
      detail={'kind' in deleting ? 'Transactions and recurring rules move to ' + fallbackNames[deleting.kind] + '. Its subcategories and budget will be removed.'
        : 'Entries keep their category and lose this subcategory.'}
      onConfirm={async () => {
        if ('kind' in deleting) await deleteCategory(deleting.id)
        else await deleteSubcategory(deleting.id)
        setDeleting(undefined)
      }} />}
  </>
}
