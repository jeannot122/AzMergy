import { InteractionRequiredAuthError, PublicClientApplication } from '@azure/msal-browser'
import type { AccountInfo } from '@azure/msal-browser'

export type AzureSubscription = {
  subscriptionId: string
  tenantId: string
  displayName: string
  state: string
}

export type AzureConnection = {
  id: string
  name: string
  tenantId: string
  subscriptionId: string
  subscriptionName: string
  accountId: string
}

export type AzureResource = {
  id: string
  name: string
  type: string
  location?: string
  kind?: string
  resourceGroup?: string
}

const armScope = 'https://management.azure.com/user_impersonation'
const storageKey = 'azmergy.azure-connections.v1'
const guid = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i
let client: Promise<PublicClientApplication> | undefined

export class AzureSignInRequiredError extends Error {}

export function configurationError(clientId: string | undefined = import.meta.env.VITE_AZURE_CLIENT_ID): string | null {
  return clientId && guid.test(clientId)
    ? null
    : 'Set VITE_AZURE_CLIENT_ID in .env.local to your Entra application (client) ID, then restart the dev server. See README.md for registration instructions.'
}

export function tenantAuthority(tenantId: string): string {
  const tenant = tenantId.trim()
  if (tenant && !guid.test(tenant)) throw new Error('Enter a valid directory (tenant) ID, or leave it blank to use your home directory.')
  return `https://login.microsoftonline.com/${tenant || 'organizations'}`
}

export async function getAuthClient(): Promise<PublicClientApplication> {
  const clientId = import.meta.env.VITE_AZURE_CLIENT_ID
  const error = configurationError()
  if (error || !clientId) throw new Error(error || 'The Entra application client ID is missing.')
  if (!client) {
    const instance = new PublicClientApplication({
      auth: {
        clientId,
        authority: tenantAuthority(''),
        redirectUri: new URL(`${import.meta.env.BASE_URL}redirect.html`, window.location.origin).href,
      },
      cache: { cacheLocation: 'localStorage' },
    })
    client = instance.initialize().then(() => instance).catch((error: unknown) => {
      client = undefined
      throw error
    })
  }
  return client
}

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null
}

async function* listArmPages(
  token: string,
  initialUrl: string,
  entity: 'subscription' | 'resource',
  request: typeof fetch,
  signal?: AbortSignal,
): AsyncGenerator<unknown[]> {
  let next: string | undefined = initialUrl
  const visited = new Set<string>()
  while (next) {
    signal?.throwIfAborted()
    const url = new URL(next, 'https://management.azure.com')
    if (url.origin !== 'https://management.azure.com' || url.username || url.password) {
      throw new Error(`Azure returned an unexpected ${entity} endpoint.`)
    }
    if (visited.has(url.href)) throw new Error(`Azure returned a repeated ${entity} page. Please try again.`)
    visited.add(url.href)
    const response = await request(url.href, {
      headers: { Authorization: `Bearer ${token}` },
      signal: signal ? AbortSignal.any([signal, AbortSignal.timeout(30_000)]) : AbortSignal.timeout(30_000),
    })
    if (!response.ok) {
      if (response.status === 401) {
        throw new AzureSignInRequiredError('Azure rejected the session. Reconnect this connection and try again.')
      }
      throw new Error(response.status === 403
        ? entity === 'subscription'
          ? 'Azure denied subscription access. Ask your Azure administrator to grant access in this directory.'
          : 'Azure denied resource access. Ask your Azure administrator for resource read access on this subscription.'
        : `Azure ${entity} discovery failed (HTTP ${response.status}). Please try again.`)
    }
    const body: unknown = await response.json()
    if (!isRecord(body) || !Array.isArray(body.value) ||
      (body.nextLink !== undefined && typeof body.nextLink !== 'string')) {
      throw new Error(`Azure returned an invalid ${entity} response.`)
    }
    yield body.value
    next = typeof body.nextLink === 'string' ? body.nextLink : undefined
  }
}

export async function listSubscriptions(
  token: string,
  tenantId: string,
  request: typeof fetch = fetch,
): Promise<AzureSubscription[]> {
  const subscriptions: AzureSubscription[] = []
  for await (const items of listArmPages(token, 'https://management.azure.com/subscriptions?api-version=2022-12-01', 'subscription', request)) {
    for (const item of items) {
      if (!isRecord(item) || typeof item.subscriptionId !== 'string' || !guid.test(item.subscriptionId) ||
        typeof item.displayName !== 'string' || typeof item.state !== 'string' ||
        (item.tenantId !== undefined && item.tenantId !== tenantId)) {
        throw new Error('Azure returned invalid subscription details.')
      }
      if (item.state === 'Enabled' && !subscriptions.some((subscription) => subscription.subscriptionId === item.subscriptionId)) {
        subscriptions.push({ subscriptionId: item.subscriptionId, tenantId, displayName: item.displayName, state: item.state })
      }
    }
  }
  return subscriptions
}

export async function listResources(
  token: string,
  subscriptionId: string,
  request: typeof fetch = fetch,
  signal?: AbortSignal,
): Promise<AzureResource[]> {
  if (!guid.test(subscriptionId)) throw new Error('A valid Azure subscription ID is required to load resources.')
  const resources = new Map<string, AzureResource>()
  const endpoint = `https://management.azure.com/subscriptions/${subscriptionId}/resources?api-version=2021-04-01`
  for await (const items of listArmPages(token, endpoint, 'resource', request, signal)) {
    for (const item of items) {
      if (!isRecord(item) || typeof item.id !== 'string' ||
        !item.id.toLowerCase().startsWith(`/subscriptions/${subscriptionId.toLowerCase()}/`) ||
        typeof item.name !== 'string' || !item.name || typeof item.type !== 'string' || !item.type ||
        (item.location !== undefined && typeof item.location !== 'string')) {
        throw new Error('Azure returned invalid resource details.')
      }
      resources.set(item.id.toLowerCase(), {
        id: item.id,
        name: item.name,
        type: item.type,
        kind: typeof item.kind === 'string' ? item.kind : undefined,
        location: item.location,
        resourceGroup: /^\/subscriptions\/[^/]+\/resourceGroups\/([^/]+)\//i.exec(item.id)?.[1],
      })
    }
  }
  return [...resources.values()].sort((a, b) => a.name.localeCompare(b.name) || a.id.localeCompare(b.id))
}

export function resourceTypeLabel({ type, kind }: AzureResource): string {
  const normalizedType = type.toLowerCase()
  // Standard Logic Apps share their ARM type with other App Service apps.
  if (normalizedType === 'microsoft.logic/workflows' ||
    (normalizedType === 'microsoft.web/sites' && kind?.toLowerCase().split(',').some((value) => value.trim() === 'workflowapp'))) {
    return 'Logic Apps'
  }
  return type
}

type ExportTarget = 'arm' | 'terraform'
type ExportOptions = { request?: typeof fetch; signal?: AbortSignal }
export type ArmGroupTemplate = { resourceGroup: string; template: Record<string, unknown> }

function assertExportIds(subscriptionId: string, ids: string[]) {
  const prefix = `/subscriptions/${subscriptionId.toLowerCase()}/`
  if (!guid.test(subscriptionId) || !ids.length ||
    ids.some((id) => !id.toLowerCase().startsWith(prefix) || id.length <= prefix.length)) {
    throw new Error('Select resources from the active Azure subscription to export.')
  }
}

function exportErrorMessage(error: unknown): string {
  if (isRecord(error) && typeof error.message === 'string') return error.message.slice(0, 500)
  return 'Azure did not provide additional details.'
}

async function requestExport(
  token: string, path: string, body: object, target: ExportTarget,
  { request = fetch, signal }: ExportOptions,
): Promise<Record<string, unknown>> {
  const origin = 'https://management.azure.com'
  const timeout = AbortSignal.timeout(300_000)
  const overallSignal = signal ? AbortSignal.any([signal, timeout]) : timeout
  let url = new URL(path, origin)
  let polling = false
  try {
    while (true) {
      overallSignal.throwIfAborted()
      const response = await request(url.href, {
        method: polling ? 'GET' : 'POST',
        headers: polling
          ? { Authorization: `Bearer ${token}` }
          : { Authorization: `Bearer ${token}`, 'Content-Type': 'application/json' },
        body: polling ? undefined : JSON.stringify(body),
        redirect: 'error',
        signal: AbortSignal.any([overallSignal, AbortSignal.timeout(30_000)]),
      })
      if (response.status === 401) throw new AzureSignInRequiredError('Azure rejected the session. Reconnect and try exporting again.')
      if (response.status === 403) throw new Error(target === 'arm'
        ? 'Azure denied template export. Ask your Azure administrator for resource read and resource-group exportTemplate access.'
        : 'Azure denied Terraform export. Ask your Azure administrator for export permission on the Microsoft.AzureTerraform provider.')
      if (!response.ok) {
        const error: unknown = await response.json().catch(() => undefined)
        const details = isRecord(error) ? error.error : undefined
        const code = isRecord(details) ? details.code : undefined
        if (target === 'terraform' && (code === 'MissingSubscriptionRegistration' || code === 'NoRegisteredProviderFound' || response.status === 404)) {
          throw new Error('Terraform export is unavailable. Check that Microsoft.AzureTerraform is registered and its preview API is available for this subscription.')
        }
        throw new Error(`Azure export failed (HTTP ${response.status}). ${exportErrorMessage(details)}`)
      }

      let result: unknown
      if (response.status !== 202) {
        result = await response.json()
        if (!isRecord(result)) throw new Error('Azure returned an invalid export response.')
        const status = typeof result.status === 'string' ? result.status.toLowerCase() : undefined
        if (status === 'failed' || status === 'canceled' || status === 'cancelled') {
          throw new Error(`Azure did not finish the export (${result.status}). ${exportErrorMessage(result.error)}`)
        }
        if (!status || status === 'succeeded') return result
      }

      const location = response.headers.get('Location') ?? response.headers.get('Azure-AsyncOperation')
      if (location) {
        url = new URL(location, url)
        if (url.origin !== origin || url.username || url.password) throw new Error('Azure returned an unexpected export status endpoint.')
      } else if (!polling) {
        throw new Error('Azure accepted the export but did not expose a status URL to the browser.')
      }
      polling = true
      const retryAfter = response.headers.get('Retry-After')
      const delay = retryAfter === null ? 2000 : /^\d+$/.test(retryAfter) ? Number(retryAfter) * 1000 : Date.parse(retryAfter) - Date.now()
      await new Promise<void>((resolve, reject) => {
        const abort = () => { clearTimeout(timer); reject(overallSignal.reason) }
        const timer = setTimeout(() => {
          overallSignal.removeEventListener('abort', abort)
          resolve()
        }, Number.isFinite(delay) ? Math.min(300_000, Math.max(0, delay)) : 2000)
        overallSignal.addEventListener('abort', abort, { once: true })
        if (overallSignal.aborted) abort()
      })
    }
  } catch (error) {
    signal?.throwIfAborted()
    if (timeout.aborted || (error instanceof DOMException && error.name === 'TimeoutError')) {
      throw new Error('Azure did not finish the export in time. Try again with fewer resources.', { cause: error })
    }
    throw error
  }
}

export async function exportArmTemplates(token: string, subscriptionId: string, ids: string[], options: ExportOptions = {}) {
  assertExportIds(subscriptionId, ids)
  const groups = new Map<string, { name: string; ids: string[] }>()
  for (const id of ids) {
    const name = /^\/subscriptions\/[^/]+\/resourceGroups\/([^/]+)\//i.exec(id)?.[1]
    if (!name) throw new Error('ARM JSON and Bicep require resources in a resource group. Deselect subscription-scoped resources or choose Terraform.')
    const key = name.toLowerCase()
    const group = groups.get(key)
    if (group) group.ids.push(id)
    else groups.set(key, { name, ids: [id] })
  }
  const templates: ArmGroupTemplate[] = []
  const warnings: string[] = []
  for (const { name, ids } of groups.values()) {
    const result = await requestExport(token,
      `/subscriptions/${subscriptionId}/resourcegroups/${encodeURIComponent(name)}/exportTemplate?api-version=2021-04-01`,
      { resources: ids, options: 'IncludeParameterDefaultValue' }, 'arm', options)
    if (result.error) warnings.push(`${name}: ${exportErrorMessage(result.error)}`)
    if (isRecord(result.template) && typeof result.template.$schema === 'string' &&
      ((Array.isArray(result.template.resources) && result.template.resources.length > 0) ||
        (isRecord(result.template.resources) && Object.keys(result.template.resources).length > 0))) {
      templates.push({ resourceGroup: name, template: result.template })
    } else {
      warnings.push(`${name}: Azure returned no exportable template resources.`)
    }
  }
  if (!templates.length) throw new Error(`No ARM template could be exported. ${warnings.join(' ')}`)
  return { templates, warnings, resourceGroupCount: groups.size }
}

export async function exportTerraform(token: string, subscriptionId: string, ids: string[], options: ExportOptions = {}) {
  assertExportIds(subscriptionId, ids)
  const result = await requestExport(token,
    `/subscriptions/${subscriptionId}/providers/Microsoft.AzureTerraform/exportTerraform?api-version=2026-09-01-preview`,
    { type: 'ExportResource', resourceIds: ids, targetProvider: 'azapi', maskSensitive: true, recursive: false }, 'terraform', options)
  const properties = isRecord(result.properties) ? result.properties : undefined
  const warnings: string[] = []
  if (Array.isArray(properties?.errors)) warnings.push(...properties.errors.map(exportErrorMessage))
  if (Array.isArray(properties?.skippedResources) && properties.skippedResources.length) {
    warnings.push(`Azure skipped ${properties.skippedResources.length} resource(s) that could not be exported to Terraform.`)
  }
  if (typeof properties?.configuration !== 'string' || !properties.configuration.trim()) {
    throw new Error(`Azure did not return Terraform configuration. ${warnings.join(' ')}`.trim())
  }
  return { configuration: properties.configuration, warnings }
}

export async function signInToAzure(tenantId: string): Promise<{ account: AccountInfo; tenantId: string; subscriptions: AzureSubscription[] }> {
  const authority = tenantAuthority(tenantId)
  const auth = await getAuthClient()
  const result = await auth.loginPopup({ scopes: [armScope], authority, prompt: 'select_account' })
  const subscriptions = await listSubscriptions(result.accessToken, result.tenantId)
  return { account: result.account, tenantId: result.tenantId, subscriptions }
}

// ARM operations use the saved tenant and account, not the last signed-in account.
export async function getArmAccessToken(
  connection: AzureConnection,
  options: {
    authClient?: Pick<PublicClientApplication, 'getAccount' | 'acquireTokenSilent' | 'acquireTokenPopup'>
    interactive?: boolean
  } = {},
): Promise<string> {
  const auth = options.authClient ?? await getAuthClient()
  const account = auth.getAccount({ homeAccountId: connection.accountId, tenantId: connection.tenantId })
  if (!account) throw new AzureSignInRequiredError('This connection needs authentication. Use Reconnect in Settings.')
  const request = { account, authority: tenantAuthority(connection.tenantId), scopes: [armScope] }
  try {
    return (await auth.acquireTokenSilent(request)).accessToken
  } catch (error) {
    if (!(error instanceof InteractionRequiredAuthError)) throw error
    if (options.interactive === false) {
      throw new AzureSignInRequiredError('Your Azure session needs attention. Reconnect this connection to continue loading resources.', { cause: error })
    }
    return (await auth.acquireTokenPopup(request)).accessToken
  }
}

type SavedConnections = { connections: AzureConnection[]; activeId?: string }

function readConnections(storage: Pick<Storage, 'getItem'>): SavedConnections {
  const saved = storage.getItem(storageKey)
  if (!saved) return { connections: [] }
  const parsed: unknown = JSON.parse(saved)
  // Earlier versions stored only the connection array under this key.
  const entries = Array.isArray(parsed) ? parsed : isRecord(parsed) ? parsed.connections : undefined
  if (!Array.isArray(entries)) throw new Error('Saved Azure connections are invalid.')
  const connections = entries.map(parseConnection)
  const activeId = isRecord(parsed) && typeof parsed.activeId === 'string' ? parsed.activeId : undefined
  return { connections, activeId: connections.find(({ id }) => id === activeId)?.id ?? connections[0]?.id }
}

function parseConnection(item: unknown): AzureConnection {
  if (!isRecord(item) || typeof item.tenantId !== 'string' || !guid.test(item.tenantId) ||
    typeof item.subscriptionId !== 'string' || !guid.test(item.subscriptionId) ||
    typeof item.name !== 'string' || !item.name.trim() ||
    typeof item.subscriptionName !== 'string' || typeof item.accountId !== 'string' || !item.accountId) {
    throw new Error('Saved Azure connections are invalid.')
  }
  const id = `${item.tenantId}:${item.subscriptionId}:${item.accountId}`
  return { id, name: item.name, tenantId: item.tenantId, subscriptionId: item.subscriptionId, subscriptionName: item.subscriptionName, accountId: item.accountId }
}

const serializeConnection = ({ name, tenantId, subscriptionId, subscriptionName, accountId }: AzureConnection) =>
  ({ name, tenantId, subscriptionId, subscriptionName, accountId })

export type Workspace = { id: string; name: string; connections: AzureConnection[]; activeConnectionId?: string }
export type SavedWorkspaces = { workspaces: Workspace[]; activeWorkspaceId: string }

const workspaceStorageKey = 'azmergy.workspaces.v1'

export function newWorkspace(name: string, connections: AzureConnection[] = []): Workspace {
  const trimmed = name.trim()
  if (!trimmed) throw new Error('Enter a workspace name.')
  return { id: crypto.randomUUID(), name: trimmed.slice(0, 60), connections, activeConnectionId: connections[0]?.id }
}

export function readWorkspaces(storage: Pick<Storage, 'getItem'>): SavedWorkspaces {
  const saved = storage.getItem(workspaceStorageKey)
  if (!saved) {
    // Connections saved before workspaces existed move into a default workspace.
    const legacy = readConnections(storage)
    const workspace = { ...newWorkspace('My workspace', legacy.connections), activeConnectionId: legacy.activeId }
    return { workspaces: [workspace], activeWorkspaceId: workspace.id }
  }
  const parsed: unknown = JSON.parse(saved)
  if (!isRecord(parsed) || !Array.isArray(parsed.workspaces) || !parsed.workspaces.length) throw new Error('Saved workspaces are invalid.')
  const workspaces = parsed.workspaces.map((item: unknown): Workspace => {
    if (!isRecord(item) || typeof item.id !== 'string' || !item.id || typeof item.name !== 'string' || !item.name.trim() ||
      !Array.isArray(item.connections)) {
      throw new Error('Saved workspaces are invalid.')
    }
    const connections = item.connections.map(parseConnection)
    const activeConnectionId = connections.find(({ id }) => id === item.activeConnectionId)?.id ?? connections[0]?.id
    return { id: item.id, name: item.name, connections, activeConnectionId }
  })
  if (new Set(workspaces.map(({ id }) => id)).size !== workspaces.length) throw new Error('Saved workspaces are invalid.')
  const activeWorkspaceId = workspaces.find(({ id }) => id === parsed.activeWorkspaceId)?.id ?? workspaces[0].id
  return { workspaces, activeWorkspaceId }
}

export function writeWorkspaces(storage: Pick<Storage, 'setItem'>, { workspaces, activeWorkspaceId }: SavedWorkspaces): void {
  if (!workspaces.length) throw new Error('At least one workspace is required.')
  storage.setItem(workspaceStorageKey, JSON.stringify({
    workspaces: workspaces.map(({ id, name, connections, activeConnectionId }) => ({
      id,
      name,
      connections: connections.map(serializeConnection),
      activeConnectionId: connections.find((connection) => connection.id === activeConnectionId)?.id,
    })),
    activeWorkspaceId: workspaces.find(({ id }) => id === activeWorkspaceId)?.id ?? workspaces[0].id,
  }))
}

export const isWorkspaceStorageKey = (key: string | null) => key === workspaceStorageKey

export function authErrorMessage(error: unknown): string {
  if (isRecord(error) && typeof error.errorCode === 'string') {
    if (error.errorCode === 'user_cancelled') return 'Microsoft sign-in was cancelled. You can try again when ready.'
    if (['popup_window_error', 'empty_window_error'].includes(error.errorCode)) return 'The sign-in popup was blocked. Allow popups for this site and try again.'
    if (error.errorCode === 'interaction_in_progress') return 'A Microsoft sign-in is already in progress. Complete or close that window first.'
    if (error.errorCode === 'consent_required') return 'Your organization requires administrator consent for Azure access. Contact your Entra administrator.'
    return `Microsoft sign-in failed (${error.errorCode}). Try again, or contact your Entra administrator.`
  }
  return error instanceof Error ? error.message : 'The Azure connection could not be completed. Please try again.'
}
