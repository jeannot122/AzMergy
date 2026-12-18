import { useEffect, useState } from 'react'
import { authErrorMessage, configurationError, getAuthClient, isWorkspaceStorageKey, newWorkspace, readWorkspaces, writeWorkspaces } from './azure'
import type { AzureConnection, SavedWorkspaces, Workspace } from './azure'
import { EventType } from '@azure/msal-browser'
import type { AccountInfo } from '@azure/msal-browser'
import type { PublicClientApplication } from '@azure/msal-browser'

type State = SavedWorkspaces & { error: string }

function load(): State {
  try {
    return { ...readWorkspaces(window.localStorage), error: '' }
  } catch (error) {
    const workspace = newWorkspace('My workspace')
    return { workspaces: [workspace], activeWorkspaceId: workspace.id, error: `Could not load saved workspaces: ${authErrorMessage(error)}` }
  }
}

export function useAzureConnections() {
  const [saved, setSaved] = useState<State>(load)
  const [accounts, setAccounts] = useState<AccountInfo[]>([])
  const [restoringSession, setRestoringSession] = useState(!configurationError())
  const [busy, setBusy] = useState(false)

  useEffect(() => {
    // Persist migrated or newly created defaults so workspace IDs stay stable across reloads.
    if (!saved.error) {
      try { writeWorkspaces(window.localStorage, saved) } catch { /* surfaced on the next explicit save */ }
    }
    const sync = (event: StorageEvent) => { if (isWorkspaceStorageKey(event.key)) setSaved(load()) }
    window.addEventListener('storage', sync)
    return () => window.removeEventListener('storage', sync)
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [])

  useEffect(() => {
    if (configurationError()) return
    let active = true
    let unsubscribe: (() => void) | undefined
    getAuthClient().then((auth) => {
      if (!active) return
      const updateAccounts = () => setAccounts(auth.getAllAccounts())
      const callback = auth.addEventCallback(updateAccounts, [EventType.LOGIN_SUCCESS, EventType.LOGOUT_SUCCESS])
      updateAccounts()
      if (callback) unsubscribe = () => auth.removeEventCallback(callback)
    }).catch((error: unknown) => {
      if (active) setSaved((current) => ({ ...current, error: authErrorMessage(error) }))
    }).finally(() => {
      if (active) setRestoringSession(false)
    })
    return () => { active = false; unsubscribe?.() }
  }, [])

  const activeWorkspace = saved.workspaces.find(({ id }) => id === saved.activeWorkspaceId) ?? saved.workspaces[0]
  const connections = activeWorkspace.connections
  const activeConnection = connections.find(({ id }) => id === activeWorkspace.activeConnectionId) ?? connections[0]
  const refreshAccounts = async () => setAccounts((await getAuthClient()).getAllAccounts())
  const isSignedIn = (connection: AzureConnection) => accounts.some((account) =>
    account.homeAccountId === connection.accountId && account.tenantId === connection.tenantId)

  // Always apply changes to the latest stored state so other tabs' edits are not overwritten.
  const update = (change: (latest: SavedWorkspaces) => SavedWorkspaces) => {
    const next = change(readWorkspaces(window.localStorage))
    writeWorkspaces(window.localStorage, next)
    setSaved({ ...next, error: '' })
    return next
  }
  const updateWorkspace = (latest: SavedWorkspaces, id: string, change: (workspace: Workspace) => Workspace) => {
    if (!latest.workspaces.some((workspace) => workspace.id === id)) throw new Error('This workspace no longer exists.')
    return { ...latest, workspaces: latest.workspaces.map((workspace) => workspace.id === id ? change(workspace) : workspace) }
  }
  const attempt = (action: string, run: () => void) => {
    try {
      run()
      return true
    } catch (error) {
      setSaved((current) => ({ ...current, error: `Could not ${action}: ${authErrorMessage(error)}` }))
      return false
    }
  }

  const save = async (connection: AzureConnection) => {
    const workspaceId = activeWorkspace.id
    update((latest) => updateWorkspace(latest, workspaceId, (workspace) => ({
      ...workspace,
      connections: [...workspace.connections.filter(({ id }) => id !== connection.id), connection],
      activeConnectionId: connection.id,
    })))
    await refreshAccounts()
  }

  const setActiveId = (id: string) => attempt('save subscription selection', () =>
    update((latest) => updateWorkspace(latest, activeWorkspace.id, (workspace) => ({ ...workspace, activeConnectionId: id }))))

  const switchWorkspace = (id: string) => attempt('switch workspace', () => update((latest) => {
    if (!latest.workspaces.some((workspace) => workspace.id === id)) throw new Error('This workspace no longer exists.')
    return { ...latest, activeWorkspaceId: id }
  }))

  const createWorkspace = (name: string) => {
    const workspace = newWorkspace(name)
    update((latest) => ({ workspaces: [...latest.workspaces, workspace], activeWorkspaceId: workspace.id }))
    return workspace
  }

  const renameWorkspace = (id: string, value: string) => {
    const name = value.trim()
    if (!name) throw new Error('Enter a workspace name.')
    update((latest) => updateWorkspace(latest, id, (workspace) => ({ ...workspace, name: name.slice(0, 60) })))
  }

  const clearUnusedAccounts = async (remaining: SavedWorkspaces, removed: AzureConnection[]) => {
    if (configurationError()) return
    const auth = await getAuthClient()
    const inUse = new Set(remaining.workspaces.flatMap((workspace) => workspace.connections.map(({ accountId }) => accountId)))
    for (const accountId of new Set(removed.map((connection) => connection.accountId))) {
      if (inUse.has(accountId)) continue
      const account = auth.getAccount({ homeAccountId: accountId })
      if (account) await auth.clearCache({ account })
    }
    setAccounts(auth.getAllAccounts())
  }

  const deleteWorkspace = async (id: string) => {
    setBusy(true)
    try {
      const latest = readWorkspaces(window.localStorage)
      const target = latest.workspaces.find((workspace) => workspace.id === id)
      if (!target) throw new Error('This workspace no longer exists.')
      if (latest.workspaces.length === 1) throw new Error('At least one workspace is required.')
      const workspaces = latest.workspaces.filter((workspace) => workspace.id !== id)
      const next = update(() => ({ workspaces, activeWorkspaceId: latest.activeWorkspaceId === id ? workspaces[0].id : latest.activeWorkspaceId }))
      await clearUnusedAccounts(next, target.connections)
    } catch (error) {
      setSaved((current) => ({ ...current, error: `Could not delete workspace: ${authErrorMessage(error)}` }))
    } finally {
      setBusy(false)
    }
  }

  const remove = async (connection: AzureConnection) => {
    setBusy(true)
    try {
      const next = update((latest) => updateWorkspace(latest, activeWorkspace.id, (workspace) => {
        const remaining = workspace.connections.filter(({ id }) => id !== connection.id)
        return { ...workspace, connections: remaining, activeConnectionId: workspace.activeConnectionId === connection.id ? remaining[0]?.id : workspace.activeConnectionId }
      }))
      await clearUnusedAccounts(next, [connection])
    } catch (error) {
      setSaved((current) => ({ ...current, error: `Could not remove connection: ${authErrorMessage(error)}` }))
    } finally {
      setBusy(false)
    }
  }

  const signOut = async () => {
    if (!activeConnection) return
    setBusy(true)
    let auth: PublicClientApplication | undefined
    try {
      auth = await getAuthClient()
      const account = auth.getAccount({ homeAccountId: activeConnection.accountId })
      if (!account) throw new Error('No signed-in session was found for this connection.')
      await auth.logoutPopup({ account, postLogoutRedirectUri: new URL(import.meta.env.BASE_URL, window.location.origin).href })
    } catch (error) {
      setSaved((current) => ({ ...current, error: authErrorMessage(error) }))
    } finally {
      if (auth) setAccounts(auth.getAllAccounts())
      setBusy(false)
    }
  }

  return {
    workspaces: saved.workspaces, activeWorkspace, connections, activeConnection, error: saved.error, accounts, isSignedIn, restoringSession, busy,
    save, remove, signOut, setActiveId, switchWorkspace, createWorkspace, renameWorkspace, deleteWorkspace,
  }
}