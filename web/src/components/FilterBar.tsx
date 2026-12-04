import { useEffect, useId, useRef, useState } from 'react'
import type { Ledger } from '../domain/model'
import { paymentMethods, transactionTypes } from '../domain/model'
import { movementLabels } from '../domain/activity'
import { datePresets, sortOptions } from '../domain/filters'
import { label } from '../domain/dates'
import { Field, Icon } from './ui'

type Apply = (key: string, values: string[], replace?: boolean) => void
function MultiFilter({ label: caption, group, options, selected, onChange }: {
  label: string; group: string; options: { id: string; name: string }[]; selected: string[]; onChange: (items: string[]) => void
}) {
  return <details className="multi-filter" name={group}>
    <summary>{caption}{selected.length > 0 && <span className="pill">{selected.length}</span>}</summary>
    <div className="multi-panel">{options.length ? options.map((item) => <label className="check-line" key={item.id}>
      <input type="checkbox" checked={selected.includes(item.id)} onChange={(event) =>
        onChange(event.target.checked ? [...selected, item.id] : selected.filter((id) => id !== item.id))} />{item.name}
    </label>) : <small>No options</small>}</div>
  </details>
}
export function FilterBar({ ledger, params, apply, clear, allTime }: {
  ledger: Ledger; params: URLSearchParams; apply: Apply; clear: () => void; allTime: boolean
}) {
  const query = params.get('q') ?? ''
  const [search, setSearch] = useState(query)
  const [expanded, setExpanded] = useState(false)
  const group = useId()
  const filters = useRef<HTMLDivElement>(null)
  useEffect(() => { setSearch(query) }, [query])
  useEffect(() => {
    if (search === query) return
    const timer = setTimeout(() => apply('q', search ? [search] : [], true), 150)
    return () => clearTimeout(timer)
  }, [search, query, apply])
  useEffect(() => {
    if (!expanded) return
    function closeOutside(event: Event) {
      const menu = filters.current?.querySelector<HTMLDetailsElement>('details[open]')
      if (menu && event.target instanceof Node && !menu.contains(event.target)) menu.open = false
    }
    document.addEventListener('pointerdown', closeOutside)
    document.addEventListener('focusin', closeOutside)
    return () => {
      document.removeEventListener('pointerdown', closeOutside)
      document.removeEventListener('focusin', closeOutside)
    }
  }, [expanded])
  const selections = ['type', 'category', 'subcategory', 'account', 'payment', 'split'].reduce((total, key) => total + params.getAll(key).length, 0)
  const select = (key: string, value: string) => apply(key, value ? [value] : [])
  return <>
    <div className={'filter-bar' + (allTime ? ' all-time' : '')}>
      <label className="search-field"><Icon name="search" /><input type="search" aria-label="Search transactions" placeholder="Search transactions…" value={search}
        onChange={(event) => setSearch(event.target.value)} /></label>
      {!allTime && <label className="toolbar-select"><Icon name="calendar" size={16} /><select aria-label="Date range" value={params.get('range') ?? 'all'}
        onChange={(event) => select('range', event.target.value === 'all' ? '' : event.target.value)}>
        {Object.entries(datePresets).map(([value, name]) => <option key={value} value={value}>{name}</option>)}</select></label>}
      <label className="toolbar-select sort-select"><select aria-label="Sort transactions" value={params.get('sort') ?? 'newest'}
        onChange={(event) => select('sort', event.target.value === 'newest' ? '' : event.target.value)}>
        {Object.entries(sortOptions).map(([value, name]) => <option key={value} value={value}>{name}</option>)}</select></label>
      <button className={'button secondary filter-toggle' + (expanded ? ' selected' : '')} type="button" aria-expanded={expanded} onClick={() => setExpanded(!expanded)}>
        <Icon name="filter" size={16} /> Filters {selections > 0 && <span className="pill">{selections}</span>}</button>
    </div>
    {!allTime && params.get('range') === 'custom' && <div className="custom-range">
      <Field label="From"><input type="date" value={params.get('from') ?? ''} onChange={(event) => select('from', event.target.value)} /></Field>
      <Field label="Through"><input type="date" value={params.get('to') ?? ''} onChange={(event) => select('to', event.target.value)} /></Field>
    </div>}
    {expanded && <div className="filter-details" ref={filters}>
      <MultiFilter label="Type" group={group} options={[...transactionTypes.map((id) => ({ id, name: label(id) })),
        ...Object.entries(movementLabels).map(([id, name]) => ({ id, name }))]}
        selected={params.getAll('type')} onChange={(values) => apply('type', values)} />
      <MultiFilter label="Category" group={group} options={ledger.categories} selected={params.getAll('category')} onChange={(values) => apply('category', values)} />
      <MultiFilter label="Subcategory" group={group} options={ledger.subcategories.filter((item) => !params.has('category') || params.getAll('category').includes(item.categoryId))}
        selected={params.getAll('subcategory')} onChange={(values) => apply('subcategory', values)} />
      <select aria-label="Filter by account" value={params.get('account') ?? ''} onChange={(event) => select('account', event.target.value)}>
        <option value="">All accounts</option>{ledger.accounts.map((item) => <option key={item.id} value={item.id}>{item.name}</option>)}</select>
      <select aria-label="Filter by payment method" value={params.get('payment') ?? ''} onChange={(event) => select('payment', event.target.value)}>
        <option value="">All payment methods</option>{paymentMethods.map((item) => <option key={item} value={item}>{label(item)}</option>)}</select>
      <select aria-label="Filter by split status" value={params.get('split') ?? ''} onChange={(event) => select('split', event.target.value)}>
        <option value="">All split statuses</option><option value="unsettled">Has unsettled shares</option>
        <option value="settled">Fully settled</option><option value="none">Not split</option></select>
    </div>}
    {params.size > 0 && <div className="filter-footer"><button type="button" className="text-button" onClick={() => { setSearch(''); clear() }}>Clear all</button></div>}
  </>
}
