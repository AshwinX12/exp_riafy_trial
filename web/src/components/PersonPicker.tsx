import { useId, useState } from 'react'
import type { Person } from '../domain/model'
import { savePerson } from '../db/integrity'
import { ActionForm, Dialog, Field, formText } from './ui'

export function PersonPicker({ people, value, onChange, caption = 'Person', excluded = [] }: {
  people: Person[]; value: string; onChange: (id: string) => void; caption?: string; excluded?: string[]
}) {
  const [search, setSearch] = useState<string>()
  const [adding, setAdding] = useState(false)
  const [created, setCreated] = useState<Person>()
  const listId = useId()
  const choices = people.filter((person) => (person.id === value || !person.archived) && !excluded.includes(person.id))
  if (created && !choices.some((person) => person.id === created.id)) choices.push(created)
  const selected = choices.find((person) => person.id === value)
  return <div className="picker-line">
    <Field label={caption}><input list={listId} value={search ?? selected?.name ?? ''} placeholder="Find a person" autoComplete="off"
      onChange={(event) => {
        const entered = event.currentTarget.value
        const match = choices.find((person) => person.nameLower === entered.trim().toLocaleLowerCase('en-IN'))
        onChange(match?.id ?? '')
        setSearch(match ? undefined : entered)
      }} /></Field>
    <datalist id={listId}>{choices.map((person) => <option key={person.id} value={person.name} />)}</datalist>
    <button type="button" className="button secondary" onClick={() => setAdding(true)}>New person</button>
    {adding && <Dialog title="Add person" onClose={() => setAdding(false)}><ActionForm onCancel={() => setAdding(false)} onSave={async (data) => {
      const person = await savePerson(formText(data, 'name'))
      setCreated(person)
      setSearch(undefined)
      onChange(person.id)
      setAdding(false)
    }}><Field label="Name"><input autoFocus required name="name" defaultValue={search} /></Field></ActionForm></Dialog>}
  </div>
}
