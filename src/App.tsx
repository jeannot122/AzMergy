import { useEffect, useRef, useState } from 'react'
import type { ReactNode } from 'react'
import './App.css'
import ConnectionDialog from './ConnectionDialog'
import DocumentationDialog from './DocumentationDialog'
import { useAzureConnections } from './useAzureConnections'
import { useAzureResources } from './useAzureResources'
import { authErrorMessage, AzureSignInRequiredError, resourceTypeLabel } from './azure'
import type { AzureConnection, AzureResource, Workspace } from './azure'
import { downloadResourceExport, exportFormats, isExportFormat } from './resourceExport'
import type { ExportFormat } from './resourceExport'
import { WorkspaceDetails, WorkspaceSwitcher } from './Workspaces'
import { changeLocale, isLanguage, languageNames } from './locales'
import type { Locale } from './locales'

type Page = 'Export' | 'Import' | 'Compare' | 'Settings'
type IconName =
  | 'export'
  | 'import'
  | 'compare'
  | 'settings'
  | 'chevron'
  | 'search'
  | 'cloud'
  | 'check'
  | 'plus'
  | 'arrow'
  | 'file'
  | 'more'

function Icon({ name, size = 18 }: { name: IconName; size?: number }) {
  const paths: Record<IconName, ReactNode> = {
    export: <><path d="M12 16V4" /><path d="m7 9 5-5 5 5" /><path d="M4 20h16" /></>,
    import: <><path d="M12 4v12" /><path d="m7 11 5 5 5-5" /><path d="M4 20h16" /></>,
    compare: <><rect x="3" y="4" width="8" height="16" rx="2" /><rect x="13" y="4" width="8" height="16" rx="2" /><path d="M8 8h.01M16 8h.01" /></>,
    settings: <><circle cx="12" cy="12" r="3" /><path d="m19.4 15 .1.1 1.4 1.1-1.4 2.4-1.7-.7a8 8 0 0 1-1.7 1l-.3 1.8h-2.8l-.3-1.8a8 8 0 0 1-1.7-1l-1.7.7-1.4-2.4L7.3 15a8 8 0 0 1 0-2l-1.4-1.1 1.4-2.4 1.7.7a8 8 0 0 1 1.7-1l.3-1.8h2.8l.3 1.8a8 8 0 0 1 1.7 1l1.7-.7 1.4 2.4-1.4 1.1a8 8 0 0 1-.1 2Z" /></>,
    chevron: <path d="m9 18 6-6-6-6" />,
    search: <><circle cx="11" cy="11" r="7" /><path d="m20 20-4-4" /></>,
    cloud: <path d="M17.5 19H9a7 7 0 1 1 6.7-9h1.8a4.5 4.5 0 1 1 0 9Z" />,
    check: <path d="m5 12 4 4L19 6" />,
    plus: <><path d="M12 5v14" /><path d="M5 12h14" /></>,
    arrow: <><path d="M7 17 17 7" /><path d="M7 7h10v10" /></>,
    file: <><path d="M14 2H6a2 2 0 0 0-2 2v16a2 2 0 0 0 2 2h12a2 2 0 0 0 2-2V8Z" /><path d="M14 2v6h6M8 13h8M8 17h8" /></>,
    more: <><circle cx="5" cy="12" r="1" /><circle cx="12" cy="12" r="1" /><circle cx="19" cy="12" r="1" /></>,
  }

  return (
    <svg aria-hidden="true" width={size} height={size} viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.7" strokeLinecap="round" strokeLinejoin="round">
      {paths[name]}
    </svg>
  )
}

function App({ initialLocale }: { initialLocale: Locale }) {
  const [locale, setLocale] = useState(initialLocale)
  const [changingLanguage, setChangingLanguage] = useState(false)
  const t = locale.messages
  const [page, setPage] = useState<Page>('Export')
  const [notice, setNotice] = useState('')
  const [selectedFormat, setSelectedFormat] = useState<ExportFormat>('ARM JSON')
  const [resourceSearch, setResourceSearch] = useState('')
  const [templateName, setTemplateName] = useState('')
  const [exporting, setExporting] = useState(false)
  const [exportError, setExportError] = useState<{ scope: string; message: string; reconnect: boolean }>()
  const [recentExports, setRecentExports] = useState<{ id: string; workspaceId: string; filename: string; format: ExportFormat; warnings: string[] }[]>([])
  const exportRequest = useRef<AbortController | null>(null)
  const [connectionDialog, setConnectionDialog] = useState<{ connection?: AzureConnection } | null>(null)
  const [documentationOpen, setDocumentationOpen] = useState(false)
  const azure = useAzureConnections()
  const activeConnection = azure.activeConnection
  const account = azure.accounts.find((item) => item.homeAccountId === activeConnection?.accountId && item.tenantId === activeConnection?.tenantId)
  const workspaceId = azure.activeWorkspace.id
  const workspaceExports = recentExports.filter((entry) => entry.workspaceId === workspaceId)
  const exportScope = `${workspaceId}:${activeConnection?.id ?? ''}`
  useEffect(() => () => exportRequest.current?.abort(), [exportScope, account?.homeAccountId])
  useEffect(() => { document.documentElement.lang = locale.language }, [locale.language])
  const inventory = useAzureResources(activeConnection, account)
  const needsReconnect = (connection: AzureConnection) => !azure.restoringSession &&
    (!azure.isSignedIn(connection) || (connection.id === activeConnection?.id && inventory.signInRequired))
  const reconnectRequired = activeConnection && needsReconnect(activeConnection)
  const connectionStatus = !activeConnection || reconnectRequired ? 'disconnected'
    : azure.restoringSession || inventory.loading ? 'checking'
    : inventory.ready ? 'connected' : 'unavailable'
  const connectionStatusLabel = t.status[connectionStatus]
  const selectedResources = inventory.selectedIds
  const search = resourceSearch.trim().toLowerCase()
  const selectedIds = new Set(selectedResources)
  const groups = new Map<string, { label: string; resources: AzureResource[] }>()
  const visibleIds: string[] = []
  for (const resource of inventory.resources) {
    const label = resourceTypeLabel(resource)
    if (![resource.name, resource.type, label, resource.resourceGroup, resource.location].some((value) => value?.toLowerCase().includes(search))) continue
    const key = label.toLowerCase()
    const group = groups.get(key)
    if (group) group.resources.push(resource)
    else groups.set(key, { label, resources: [resource] })
    visibleIds.push(resource.id)
  }
  const visibleGroups = [...groups.values()].sort((a, b) => a.label.localeCompare(b.label))
  const allVisibleSelected = visibleIds.length > 0 && visibleIds.every((id) => selectedIds.has(id))
  const details = page === 'Export' || page === 'Settings' ? t.pageDetails[page] : undefined

  const selectLanguage = async (value: string) => {
    if (!isLanguage(value)) {
      setLocale((previous) => ({ ...previous, error: 'languageLoadError' }))
      return
    }
    setChangingLanguage(true)
    const next = await changeLocale(value, locale)
    setLocale(next)
    setNotice('')
    setChangingLanguage(false)
  }

  const showNotice = (message: string) => {
    setNotice(message)
    window.setTimeout(() => setNotice(''), 3200)
  }

  const generateExport = async () => {
    if (!activeConnection || !account || !selectedResources.length || exportRequest.current) return
    const request = new AbortController()
    exportRequest.current = request
    setExporting(true)
    setExportError(undefined)
    try {
      const { filename, warnings } = await downloadResourceExport(activeConnection, selectedResources, selectedFormat, templateName, request.signal)
      const entry = { id: crypto.randomUUID(), workspaceId, filename, format: selectedFormat, warnings }
      setRecentExports((previous) => [entry, ...previous].slice(0, 10))
      showNotice(warnings.length ? t.downloadedWithWarnings : t.downloaded(filename))
    } catch (error) {
      if (!request.signal.aborted) {
        setExportError({ scope: exportScope, message: authErrorMessage(error), reconnect: error instanceof AzureSignInRequiredError })
      }
    } finally {
      exportRequest.current = null
      setExporting(false)
    }
  }

  const resetWorkspaceView = () => {
    setResourceSearch('')
    setConnectionDialog(null)
  }

  const switchWorkspace = (workspace: Workspace) => {
    if (workspace.id === azure.activeWorkspace.id) return
    resetWorkspaceView()
    if (azure.switchWorkspace(workspace.id)) showNotice(t.switchedWorkspace(workspace.name))
  }

  const toggleResources = (ids: string[]) => {
    const next = new Set(selectedIds)
    const clear = ids.every((id) => next.has(id))
    for (const id of ids) {
      if (clear) next.delete(id)
      else next.add(id)
    }
    inventory.setSelectedIds([...next])
  }

  return (
    <div className="app-shell">
      <aside className="sidebar">
        <a className="brand" href="#" onClick={(event) => event.preventDefault()} aria-label={t.home}>
          <span className="brand-mark"><span /><span /><span /></span>
          <span className="brand-name">azmergy<span className="brand-period">.</span></span>
        </a>

        <WorkspaceSwitcher messages={t} workspaces={azure.workspaces} active={azure.activeWorkspace} onSwitch={switchWorkspace} onCreate={(name) => { azure.createWorkspace(name); resetWorkspaceView(); showNotice(t.workspaceCreated(name.trim())) }} />

        <div className="nav-label">{t.workspace}</div>
        <nav className="main-nav" aria-label={t.mainNavigation}>
          {(['Export', 'Import', 'Compare'] as const).map((item) => (
            <button key={item} aria-label={t.pages[item]} aria-current={page === item ? 'page' : undefined} className={`nav-item ${page === item ? 'active' : ''}`} onClick={() => setPage(item)}>
              <Icon name={item.toLowerCase() as IconName} size={18} />
              <span>{t.pages[item]}</span>
            </button>
          ))}
        </nav>

        <div className="nav-label settings-label">{t.preferences}</div>
        <nav className="main-nav" aria-label={t.preferences}>
          <button aria-label={t.pages.Settings} aria-current={page === 'Settings' ? 'page' : undefined} className={`nav-item ${page === 'Settings' ? 'active' : ''}`} onClick={() => setPage('Settings')}>
            <Icon name="settings" size={18} /><span>{t.pages.Settings}</span>
          </button>
        </nav>

        <div className="sidebar-bottom">
          <div className="help-card">
            <div className="help-icon"><Icon name="cloud" size={17} /></div>
            <strong>{t.needHelp}</strong>
            <p>{t.helpDescription}</p>
            <button aria-haspopup="dialog" onClick={() => setDocumentationOpen(true)}>{t.readGuide} <Icon name="arrow" size={13} /></button>
          </div>
          <button className="profile-button" disabled={azure.busy || azure.restoringSession} aria-label={account ? t.signOutOfMicrosoft : t.signInToMicrosoft} onClick={() => account ? void azure.signOut() : setConnectionDialog(activeConnection ? { connection: activeConnection } : {})}>
            <span className="profile-avatar">{account ? (account.name || account.username).slice(0, 2).toUpperCase() : 'MS'}</span>
            <span className="profile-copy"><strong>{account?.name || t.microsoftAccount}</strong><small>{azure.busy || azure.restoringSession ? t.pleaseWait : account ? t.signOut : t.signInToConnect}</small></span>
            <Icon name="chevron" size={18} />
          </button>
        </div>
      </aside>

      <main className="main-area">
        <header className="topbar">
          <div className="breadcrumb"><span>{azure.activeWorkspace.name}</span><Icon name="chevron" size={13} /><strong>{t.pages[page]}</strong></div>
          <span className="connection-status" role="status" data-state={connectionStatus}><span className="status-dot" aria-hidden="true" />{connectionStatusLabel}</span>
        </header>

        <div className="page-content">
          {azure.error && <div className="connection-message connection-error" role="alert">{azure.error}</div>}
          <div className="page-heading">
            {details ? (
              <>
                <div>
                  <div className="eyebrow">{t.workspace} / {t.pages[page]}</div>
                  <h1>{details.title}</h1>
                  <p>{details.description}</p>
                </div>
                <button className="button button-secondary docs-button" aria-haspopup="dialog" onClick={() => setDocumentationOpen(true)}><span className="docs-mark" aria-hidden="true">?</span> {t.documentation}</button>
              </>
            ) : <h1>{t.workInProgress}</h1>}
          </div>

          {page === 'Export' && (
            <>
              <div className="export-layout">
                <section className="panel resource-panel">
                  <div className="panel-heading">
                    <div><h2>{t.chooseResources}</h2><p>{t.chooseResourcesDescription}</p></div>
                    <div className="resource-heading-actions">
                      <button className="text-button" disabled={!account || inventory.loading} onClick={inventory.refresh}>{t.refresh}</button>
                      <button className="text-button" disabled={!visibleIds.length} onClick={() => toggleResources(visibleIds)}>{allVisibleSelected ? t.clearVisible : t.selectVisible}</button>
                    </div>
                  </div>
                  <div className="subscription-card">
                    <span className="azure-symbol">A</span>
                    <span className="subscription-copy"><small>{t.azureSubscription}</small>
                      {activeConnection ? <><select className="connection-select" aria-label={t.activeConnection} value={activeConnection.id} onChange={(event) => azure.setActiveId(event.target.value)}>{azure.connections.map((connection) => <option key={connection.id} value={connection.id}>{connection.name}</option>)}</select><span>{azure.restoringSession ? t.checkingMicrosoftSession : reconnectRequired ? t.savedSignInRequired : t.microsoftSignedIn}</span></> : <><strong>{t.noAzureConnection}</strong><span>{t.signInToSelectSubscription}</span></>}
                    </span>
                    <button className="button button-secondary small-button" disabled={azure.restoringSession} onClick={() => setConnectionDialog(reconnectRequired ? { connection: activeConnection } : {})}>{reconnectRequired ? t.reconnect : t.addConnection}</button>
                  </div>
                  {activeConnection && azure.restoringSession && <div className="resource-state" role="status">{t.restoringSession}</div>}
                  {(!activeConnection || (!account && !azure.restoringSession)) && <div className="resource-state"><Icon name="cloud" size={25} /><strong>{activeConnection ? t.reconnectToView : t.connectToView}</strong><p>{t.resourcesAfterSignIn}</p></div>}
                  {inventory.loading && <div className="resource-state" role="status"><span className="resource-spinner" /><strong>{t.loadingResources}</strong><p>{t.fetchingResources}</p></div>}
                  {inventory.error && <div className="resource-state resource-load-error" role="alert"><strong>{t.resourceLoadError}</strong><p>{inventory.error}</p><button className="text-button" onClick={inventory.signInRequired ? () => setConnectionDialog({ connection: activeConnection }) : inventory.refresh}>{inventory.signInRequired ? t.reconnect : t.tryAgain}</button></div>}
                  {inventory.ready && (
                    <>
                      <label className="resource-search input-wrap"><Icon name="search" size={15} /><input aria-label={t.searchResources} placeholder={t.searchPlaceholder} value={resourceSearch} onChange={(event) => setResourceSearch(event.target.value)} /></label>
                      <div className="resource-list-header"><span>{t.resourceTypeHeader}</span><span>{t.resourceGroupHeader}</span></div>
                      <div className="resource-list live-resource-list" aria-label={t.azureResources}>
                        {visibleGroups.map(({ label, resources }) => {
                          const ids = resources.map(({ id }) => id)
                          const allSelected = ids.every((id) => selectedIds.has(id))
                          const action = search ? (allSelected ? t.clearVisible : t.selectVisible) : (allSelected ? t.clearAll : t.selectAll)
                          return (
                            <div key={label.toLowerCase()} role="group" aria-label={label}>
                              <div className="resource-type-heading">
                                <span><strong>{label}</strong> <small>({ids.length})</small></span>
                                <button className="text-button" aria-label={`${action} ${label}`} onClick={() => toggleResources(ids)}>{action}</button>
                              </div>
                              {resources.map((resource) => {
                                const selected = selectedIds.has(resource.id)
                                return (
                                  <button key={resource.id} aria-pressed={selected} className={`resource-row ${selected ? 'selected' : ''}`} onClick={() => toggleResources([resource.id])}>
                                    <span className="resource-icon blue"><Icon name="cloud" size={17} /></span>
                                    <span className="resource-name"><strong title={resource.name}>{resource.name}</strong><small title={resource.type}>{resource.type}</small></span>
                                    <span className="resource-metadata"><strong title={resource.resourceGroup}>{resource.resourceGroup || t.subscriptionScope}</strong><small>{resource.location || t.regionUnspecified}</small></span>
                                    <span aria-hidden="true" className={`checkbox ${selected ? 'checked' : ''}`}>{selected && <Icon name="check" size={13} />}</span>
                                  </button>
                                )
                              })}
                            </div>
                          )
                        })}
                      </div>
                      {!visibleIds.length && <div className="resource-state" role="status"><strong>{inventory.resources.length ? t.noMatchingResources : t.noResources}</strong><p>{inventory.resources.length ? t.tryDifferentSearch : t.noResourcesDescription}</p>{resourceSearch && <button className="text-button" onClick={() => setResourceSearch('')}>{t.clearSearch}</button>}</div>}
                      <div className="selection-summary"><span><strong>{t.resourcesSelected(selectedResources.length)}</strong></span><span>{t.resourcesVisible(visibleIds.length, inventory.resources.length)}</span></div>
                    </>
                  )}
                </section>

                <section className="panel configure-panel">
                  <div className="panel-heading"><div><h2>{t.exportSettings}</h2><p>{t.exportSettingsDescription}</p></div><span className="step-number">02</span></div>
                  <label className="field-label" htmlFor="template-name">{t.templateName}</label>
                  <div className="input-wrap"><Icon name="file" size={16} /><input id="template-name" value={templateName} onChange={(event) => setTemplateName(event.target.value)} placeholder={t.templateNameExample} /></div>
                  <div className="field-label format-label">{t.outputFormat}</div>
                  <div className="format-options">
                    {exportFormats.map((format) => (
                      <button key={format} aria-pressed={selectedFormat === format} className={`format-option ${selectedFormat === format ? 'chosen' : ''}`} disabled={exporting} onClick={() => setSelectedFormat(format)}>
                        <span className={`format-icon ${format === 'Bicep' ? 'bicep' : format === 'Terraform' ? 'terraform' : 'json'}`}>{format === 'Bicep' ? 'B' : format === 'Terraform' ? 'T' : '{ }'}</span>
                        <span>{format}</span>{selectedFormat === format && <span className="radio-dot" />}
                      </button>
                    ))}
                  </div>
                  <div className="output-note"><span className="note-icon"><Icon name="file" size={14} /></span><span><strong>{t.reviewBeforeDeploying}</strong><small>{t.reviewDescription}</small></span></div>
                  <button className="button button-primary export-button" disabled={exporting || !inventory.ready || !selectedResources.length} onClick={() => void generateExport()}><Icon name="export" size={16} />{exporting ? t.generatingExport : t.generateExport}<Icon name="arrow" size={15} /></button>
                  {exporting && <div className="export-feedback"><span role="status">{t.preparingDownload}</span> <button className="text-button" onClick={() => exportRequest.current?.abort()}>{t.cancelExport}</button></div>}
                  {exportError?.scope === exportScope && (
                    <div className="connection-message connection-error export-feedback" role="alert">
                      <strong>{t.exportFailed}</strong><p>{exportError.message}</p>
                      {exportError.reconnect && <button className="text-button" onClick={() => setConnectionDialog({ connection: activeConnection })}>{t.reconnect}</button>}
                    </div>
                  )}
                  <p className="secure-note"><Icon name="check" size={12} /> {t.noSecrets}</p>
                </section>
              </div>
              <div className="recent-section">
                <div className="section-title-row"><div><h2>{t.recentExports}</h2><p>{workspaceExports.length ? t.downloadsThisSession : t.noExports}</p></div></div>
                {workspaceExports.map((entry) => (
                  <div className="panel recent-export" key={entry.id}>
                    <strong>{entry.filename}</strong> <span>{entry.format}</span>
                    {!!entry.warnings.length && <div className="connection-message"><strong>{t.exportWarnings}</strong><ul>{entry.warnings.map((warning, index) => <li key={index}>{warning}</li>)}</ul></div>}
                  </div>
                ))}
              </div>
            </>
          )}

          {page === 'Settings' && (
            <div className="settings-layout">
              <WorkspaceDetails messages={t} key={`${azure.activeWorkspace.id}:${azure.activeWorkspace.name}`} workspace={azure.activeWorkspace} canDelete={azure.workspaces.length > 1} busy={azure.busy} onSave={(name) => azure.renameWorkspace(azure.activeWorkspace.id, name)} onDelete={() => { const name = azure.activeWorkspace.name; resetWorkspaceView(); void azure.deleteWorkspace(azure.activeWorkspace.id).then(() => showNotice(t.workspaceDeleted(name))) }} notify={showNotice} />
              <section className="panel settings-panel">
                <div className="panel-heading"><div><h2>{t.azureConnections}</h2><p>{t.connectionsDescription(azure.activeWorkspace.name)}</p></div><button className="button button-secondary small-button" onClick={() => setConnectionDialog({})}><Icon name="plus" size={14} /> {t.addConnection}</button></div>
                {!azure.connections.length && <div className="connections-empty"><strong>{t.noConnections}</strong><p>{t.noConnectionsDescription}</p></div>}
                {azure.connections.map((connection) => (
                  <div className="connection-row saved-connection" key={connection.id}>
                    <span className="azure-symbol">A</span><span className="connection-name"><strong>{connection.name}</strong><small>{connection.subscriptionName}</small><small>{t.subscription}: {connection.subscriptionId}</small><small>{t.tenant}: {connection.tenantId}</small></span>
                    <span className={azure.restoringSession || needsReconnect(connection) ? 'saved-pill' : 'connected-pill'}>{azure.restoringSession ? t.checkingSession : needsReconnect(connection) ? t.signInRequired : t.signedIn}</span>
                    <div className="connection-row-actions">{needsReconnect(connection) && <button className="text-button" disabled={azure.busy} onClick={() => setConnectionDialog({ connection })}>{t.reconnect}</button>}<button className="text-button remove-connection" disabled={azure.busy || azure.restoringSession} onClick={() => void azure.remove(connection)}>{t.remove}<span className="visually-hidden"> {connection.name}</span></button></div>
                  </div>
                ))}
              </section>
              <section className="panel settings-panel preference-panel"><div><h2 id="template-defaults-title">{t.templateDefaults}</h2><p>{t.templateDefaultsDescription}</p></div><select className="settings-input preference-select" aria-labelledby="template-defaults-title" value={selectedFormat} onChange={(event) => { if (isExportFormat(event.target.value)) setSelectedFormat(event.target.value) }}>{exportFormats.map((format) => <option key={format}>{format}</option>)}</select></section>
              <section className="panel settings-panel">
                <div className="preference-panel">
                  <div>
                    <h2><label htmlFor="app-language">{t.language}</label></h2>
                    <p className="translation-note" id="translation-note">{t.translationNote}</p>
                  </div>
                  <select id="app-language" className="settings-input preference-select" aria-describedby="translation-note" disabled={changingLanguage} value={locale.language} onChange={(event) => void selectLanguage(event.target.value)}>
                    {Object.entries(languageNames).map(([code, name]) => <option key={code} value={code} lang={code}>{name}</option>)}
                  </select>
                </div>
                {locale.error && <p className="connection-message connection-error" role="alert">{t[locale.error]}</p>}
              </section>
            </div>
          )}
        </div>
      </main>
      {connectionDialog && <ConnectionDialog messages={t} connection={connectionDialog.connection} onSave={azure.save} onClose={() => setConnectionDialog(null)} />}
      {documentationOpen && <DocumentationDialog locale={locale} onClose={() => setDocumentationOpen(false)} />}
      {notice && <div className="toast" role="status"><span><Icon name="check" size={15} /></span>{notice}</div>}
    </div>
  )
}

export default App
