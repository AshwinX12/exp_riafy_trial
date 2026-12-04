import { lazy, Suspense, useCallback, useEffect, useState } from 'react'
import { BrowserRouter, Link, NavLink, Navigate, Route, Routes, useLocation } from 'react-router-dom'
import { useLiveQuery } from 'dexie-react-hooks'
import { seed } from './db/seed'
import { useLedger } from './db/queries'
import { getMeta, setMeta } from './db/db'
import { generateRecurring } from './db/recurring'
import { localTimestamp } from './domain/dates'
import { loanState } from './domain/loans'
import { requestPersistence } from './backup/persist'
import { backupTime, exportReminder, folderSupported, type FolderState } from './backup/status'
import { FeedbackProvider, Icon, message, useFeedback } from './components/ui'
import { TransactionsPage } from './pages/TransactionsPage'
import { AccountsPage } from './pages/AccountsPage'
import { BudgetsPage } from './pages/BudgetsPage'
import { RecurringPage } from './pages/RecurringPage'
import { GoalsPage } from './pages/GoalsPage'
import { PeoplePage } from './pages/PeoplePage'
import { LoansPage } from './pages/LoansPage'
import { CategoriesPage } from './pages/CategoriesPage'

const SummaryPage = lazy(() => import('./pages/SummaryPage').then(({ SummaryPage: Page }) => ({ default: Page })))
const SettingsPage = lazy(() => import('./pages/SettingsPage').then(({ SettingsPage: Page }) => ({ default: Page })))
const navigation = [
  { title: 'Overview', pages: [['Dashboard', 'transactions', 'ledger'], ['All transactions', 'all-transactions', 'calendar'], ['Summary', 'summary', 'chart'], ['Accounts', 'accounts', 'accounts']] },
  { title: 'Planning', pages: [['Budgets', 'budgets', 'budget'], ['Recurring', 'recurring', 'repeat'], ['Goals', 'goals', 'goals']] },
  { title: 'Manage', pages: [['Loans', 'loans', 'loans'], ['People', 'people', 'people'], ['Categories', 'categories', 'tags'], ['Settings', 'settings', 'settings']] },
] as const

function Workspace() {
  const ledger = useLedger()
  const feedback = useFeedback()
  const { pathname } = useLocation()
  const [initialized, setInitialized] = useState(false)
  const [startError, setStartError] = useState('')
  const [persistent, setPersistent] = useState(false)
  const [folder, setFolder] = useState<FolderState>({ status: 'off' })
  const [folderRefresh, setFolderRefresh] = useState(0)
  const [mobileMenu, setMobileMenu] = useState(false)
  const lastExport = useLiveQuery(() => getMeta<string>('lastExport'))
  const installedAt = useLiveQuery(() => getMeta<string>('installedAt'))
  const refreshFolder = () => setFolderRefresh((value) => value + 1)
  const run = useCallback(() => {
    void generateRecurring((rule) => window.confirm('“' + rule.title + '” has more than 366 missed occurrences. Generate all missed entries?'))
      .catch((error) => feedback({ text: message(error), error: true }))
  }, [feedback])
  useEffect(() => {
    let active = true
    void (async () => {
      await seed()
      if (!(await getMeta('installedAt'))) await setMeta('installedAt', localTimestamp())
      if (!active) return
      setInitialized(true)
      void requestPersistence().then((value) => { if (active) setPersistent(value) })
    })().catch((error) => { if (active) setStartError(message(error)) })
    return () => { active = false }
  }, [])
  useEffect(() => {
    if (!initialized) return
    run()
    const id = window.setInterval(run, 60 * 60 * 1000)
    return () => window.clearInterval(id)
  }, [initialized, run])
  useEffect(() => {
    if (!initialized || !folderSupported()) return
    let active = true
    let stop: (() => void) | undefined
    void import('./backup/folderBackup').then(({ watchFolder }) => {
      if (active) stop = watchFolder(setFolder)
    }).catch((error) => { if (active) setFolder({ status: 'error', error: message(error) }) })
    return () => { active = false; stop?.() }
  }, [initialized, folderRefresh])
  const section = pathname.split('/')[1].toLowerCase()
  useEffect(() => { window.scrollTo(0, 0) }, [section])
  const overdue = ledger?.loans.filter((loan) => loanState(loan, ledger.loanPayments).overdue).length ?? 0
  const backupStatus = {
    off: 'Stored locally', ready: folder.last ? 'Last backed up ' + backupTime(folder.last) : 'Backup folder ready',
    paused: 'Backup paused', error: 'Backup failed',
  }[folder.status]
  const backupProblem = folder.status === 'paused' || folder.status === 'error'
  const transactionView = section === 'transactions' || section === 'all-transactions'
  return <div className={transactionView ? 'workspace transactions-workspace' : 'workspace'}>
    <aside className={'sidebar' + (mobileMenu ? ' mobile-open' : '')}>
      <Link to="/transactions" className="brand" onClick={() => setMobileMenu(false)}>
        <span className="brand-mark">₹</span><span><strong>Expense Manager</strong><small>Personal finance</small></span>
      </Link>
      <nav className="side-nav" aria-label="Main navigation">{navigation.map(({ title, pages }) => <div className="nav-group" key={title}>
        <span>{title}</span>{pages.map(([name, route, icon]) => <NavLink to={'/' + route} key={route} onClick={() => setMobileMenu(false)}>
          <Icon name={icon} />{name}{route === 'loans' && overdue > 0 && <small className="nav-alert">{overdue}</small>}
        </NavLink>)}</div>)}</nav>
      <Link className={'sidebar-footer' + (backupProblem ? ' error' : '')} to="/settings" title={folder.error} onClick={() => setMobileMenu(false)}>
        <Icon name="shield" size={15} /><span>{backupStatus}</span>
      </Link>
    </aside>
    {mobileMenu && <button className="mobile-overlay" type="button" aria-label="Close navigation" onClick={() => setMobileMenu(false)} />}
    <div className="main-area">
      <main className="main-content">
        {folder.status === 'error' && <div className="banner" role="status"><span>Automatic backup failed.</span><Link className="text-button" to="/settings">View backup status</Link></div>}
        {folder.status === 'paused' && <div className="banner"><span>Backup paused, click to resume.</span><button className="text-button" onClick={() => {
          void import('./backup/folderBackup').then(({ resumeFolder }) => resumeFolder()).then(refreshFolder)
            .catch((error) => feedback({ text: message(error), error: true }))
        }}>Resume backup</button></div>}
        {pathname !== '/settings' && exportReminder(lastExport, installedAt) && <div className="banner">
          <span>It has been at least 7 days since a restorable backup.</span><Link className="text-button" to="/settings">Export a backup</Link>
        </div>}
        {startError ? <p role="alert" className="banner">Could not open local storage. {startError}</p> : initialized && ledger ?
          <Suspense fallback={<p role="status">Loading page…</p>}>
            <Routes>
              <Route path="/transactions/:transactionId?" element={<TransactionsPage ledger={ledger} />} />
              <Route path="/all-transactions/:transactionId?" element={<TransactionsPage ledger={ledger} allTime />} />
              <Route path="/summary" element={<SummaryPage ledger={ledger} />} />
              <Route path="/accounts" element={<AccountsPage ledger={ledger} />} />
              <Route path="/budgets" element={<BudgetsPage ledger={ledger} />} />
              <Route path="/recurring" element={<RecurringPage ledger={ledger} run={run} />} />
              <Route path="/goals" element={<GoalsPage ledger={ledger} />} />
              <Route path="/loans" element={<LoansPage ledger={ledger} />} />
              <Route path="/people" element={<PeoplePage ledger={ledger} />} />
              <Route path="/categories" element={<CategoriesPage ledger={ledger} />} />
              <Route path="/settings" element={<SettingsPage key={pathname} ledger={ledger} folder={folder} persistent={persistent}
                lastExport={lastExport} installedAt={installedAt} refreshFolder={refreshFolder} />} />
              <Route path="*" element={<Navigate replace to="/transactions" />} />
            </Routes>
          </Suspense> : <p role="status">Opening your ledger…</p>}
      </main>
    </div>
    <nav className="bottom-nav" aria-label="Quick navigation">
      {navigation[0].pages.filter(([, route]) => route !== 'all-transactions').map(([name, route, icon]) =>
        <NavLink to={'/' + route} key={route} onClick={() => setMobileMenu(false)}><Icon name={icon} />{name}</NavLink>)}
      <button type="button" aria-expanded={mobileMenu} onClick={() => setMobileMenu(!mobileMenu)}><Icon name={mobileMenu ? 'close' : 'more'} />More</button>
    </nav>
  </div>
}
export default function App() {
  return <BrowserRouter useTransitions={false}><FeedbackProvider><Workspace /></FeedbackProvider></BrowserRouter>
}
