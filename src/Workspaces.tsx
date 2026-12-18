import { useEffect, useRef, useState } from 'react'
import { authErrorMessage } from './azure'
import type { Workspace } from './azure'
import type { Messages } from './locales'

const initial = (name: string) => name.trim().charAt(0).toUpperCase() || 'W'

type SwitcherProps = {
  messages: Messages
  workspaces: Workspace[]
  active: Workspace
  onSwitch: (workspace: Workspace) => void
  onCreate: (name: string) => void
}

export function WorkspaceSwitcher({ messages: t, workspaces, active, onSwitch, onCreate }: SwitcherProps) {
  const [open, setOpen] = useState(false)
  const [creating, setCreating] = useState(false)
  const container = useRef<HTMLDivElement>(null)
  const toggle = useRef<HTMLButtonElement>(null)

  useEffect(() => {
    if (!open) return
    const close = (event: MouseEvent) => { if (!container.current?.contains(event.target as Node)) setOpen(false) }
    const escape = (event: KeyboardEvent) => { if (event.key === 'Escape') { setOpen(false); toggle.current?.focus() } }
    document.addEventListener('mousedown', close)
    document.addEventListener('keydown', escape)
    container.current?.querySelector<HTMLElement>('[aria-checked="true"]')?.focus()
    return () => { document.removeEventListener('mousedown', close); document.removeEventListener('keydown', escape) }
  }, [open])

  return (
    <div className="workspace-picker" ref={container}>
      <button ref={toggle} className="workspace-switcher" aria-haspopup="menu" aria-expanded={open} aria-label={t.switchWorkspace(active.name)} onClick={() => setOpen(!open)}>
        <span className="workspace-avatar">{initial(active.name)}</span>
        <span className="workspace-copy"><strong>{active.name}</strong><small>{t.connectionCount(active.connections.length)}</small></span>
        <svg aria-hidden="true" width="15" height="15" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.7" strokeLinecap="round" strokeLinejoin="round"><path d="m7 15 5 5 5-5M7 9l5-5 5 5" /></svg>
      </button>
      {open && (
        <div className="workspace-menu" role="menu" aria-label={t.workspaces}>
          <div className="workspace-menu-label">{t.workspaces}</div>
          {workspaces.map((workspace) => (
            <button key={workspace.id} role="menuitemradio" aria-checked={workspace.id === active.id} className="workspace-option" onClick={() => { onSwitch(workspace); setOpen(false) }}>
              <span className="workspace-avatar">{initial(workspace.name)}</span>
              <span className="workspace-copy"><strong>{workspace.name}</strong><small>{t.connectionCount(workspace.connections.length)}</small></span>
              {workspace.id === active.id && <svg aria-hidden="true" width="15" height="15" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round"><path d="m5 12 4 4L19 6" /></svg>}
            </button>
          ))}
          <button role="menuitem" className="workspace-option workspace-create" onClick={() => { setOpen(false); setCreating(true) }}>
            <span className="workspace-avatar">+</span><span className="workspace-copy"><strong>{t.createWorkspace}</strong></span>
          </button>
        </div>
      )}
      {creating && <CreateWorkspaceDialog messages={t} onCreate={onCreate} onClose={() => { setCreating(false); toggle.current?.focus() }} />}
    </div>
  )
}

function CreateWorkspaceDialog({ messages: t, onCreate, onClose }: { messages: Messages; onCreate: (name: string) => void; onClose: () => void }) {
  const dialog = useRef<HTMLDialogElement>(null)
  const [name, setName] = useState('')
  const [error, setError] = useState('')

  useEffect(() => {
    const element = dialog.current
    element?.showModal()
    return () => element?.close()
  }, [])

  const submit = () => {
    try {
      onCreate(name)
      onClose()
    } catch (error) {
      setError(authErrorMessage(error))
    }
  }

  return (
    <dialog ref={dialog} className="connection-dialog workspace-dialog" aria-labelledby="workspace-dialog-title" onCancel={onClose}>
      <div className="connection-dialog-heading">
        <span className="workspace-avatar">{initial(name)}</span>
        <div><h2 id="workspace-dialog-title">{t.createWorkspace}</h2><p>{t.createWorkspaceDescription}</p></div>
        <button className="subtle-icon dialog-close" aria-label={t.closeWorkspace} onClick={onClose}>&times;</button>
      </div>
      <form onSubmit={(event) => { event.preventDefault(); submit() }}>
        <label className="field-label" htmlFor="new-workspace-name">{t.workspaceName}</label>
        <input id="new-workspace-name" className="settings-input" value={name} onChange={(event) => { setName(event.target.value); setError('') }} placeholder={t.workspaceNameExample} maxLength={60} autoFocus />
        {error && <div className="connection-message connection-error" role="alert">{error}</div>}
        <div className="dialog-actions"><button type="button" className="button button-secondary" onClick={onClose}>{t.cancel}</button><button type="submit" className="button button-primary" disabled={!name.trim()}>{t.createWorkspace}</button></div>
      </form>
    </dialog>
  )
}

type DetailsProps = {
  messages: Messages
  workspace: Workspace
  canDelete: boolean
  busy: boolean
  onSave: (name: string) => void
  onDelete: () => void
  notify: (message: string) => void
}

export function WorkspaceDetails({ messages: t, workspace, canDelete, busy, onSave, onDelete, notify }: DetailsProps) {
  const [name, setName] = useState(workspace.name)
  const [error, setError] = useState('')
  const changed = name.trim() !== workspace.name

  const save = () => {
    try {
      onSave(name)
      setError('')
      notify(t.workspaceSaved)
    } catch (error) {
      setError(authErrorMessage(error))
    }
  }

  const remove = () => {
    if (window.confirm(t.confirmDeleteWorkspace(workspace.name, workspace.connections.length))) onDelete()
  }

  return (
    <section className="panel settings-panel">
      <form onSubmit={(event) => { event.preventDefault(); save() }}>
        <div className="panel-heading"><div><h2>{t.workspaceDetails}</h2><p>{t.workspaceDetailsDescription}</p></div><button type="submit" className="button button-secondary small-button" disabled={!changed || !name.trim()}>{t.saveChanges}</button></div>
        <label className="field-label" htmlFor="workspace-name">{t.workspaceName}</label>
        <input id="workspace-name" className="settings-input" value={name} maxLength={60} onChange={(event) => setName(event.target.value)} />
        {error && <div className="connection-message connection-error" role="alert">{error}</div>}
      </form>
      <div className="danger-zone">
        <div><strong>{t.deleteWorkspace}</strong><p>{canDelete ? t.deleteWorkspaceDescription : t.lastWorkspace}</p></div>
        <button className="button button-danger small-button" disabled={!canDelete || busy} onClick={remove}>{t.deleteWorkspace}</button>
      </div>
    </section>
  )
}
