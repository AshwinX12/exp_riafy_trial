import { saveSubcategory } from '../db/integrity'
import type { Category, Subcategory } from '../domain/model'
import { ActionForm, Dialog, Field, formText } from './ui'

export function SubcategoryForm({ category, subcategory, onClose, onSaved }: {
  category: Category; subcategory?: Subcategory; onClose: () => void; onSaved: (item: Subcategory) => void
}) {
  return <Dialog title={subcategory ? 'Edit subcategory' : 'Add subcategory'} onClose={onClose}>
    <ActionForm onCancel={onClose} onSave={async (data) => {
      const item = await saveSubcategory({ categoryId: category.id, name: formText(data, 'name') }, subcategory?.id)
      onSaved(item)
    }}>
      <p>Under <strong>{category.name}</strong></p>
      <Field label="Name"><input name="name" required autoFocus defaultValue={subcategory?.name} /></Field>
    </ActionForm>
  </Dialog>
}
