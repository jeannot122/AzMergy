import assert from 'node:assert/strict'
import { test } from 'node:test'
import { InteractionRequiredAuthError } from '@azure/msal-browser'
import { authErrorMessage, AzureSignInRequiredError, configurationError, getArmAccessToken, listResources, listSubscriptions, newWorkspace, readWorkspaces, resourceTypeLabel, tenantAuthority, writeWorkspaces } from '../src/azure.ts'

const tenantId = '11111111-1111-1111-1111-111111111111'
const subscriptionId = '22222222-2222-2222-2222-222222222222'
const connection = {
  id: `${tenantId}:${subscriptionId}:account`,
  tenantId,
  subscriptionId,
  subscriptionName: 'Production',
  name: 'My production subscription',
  accountId: 'account',
}
const subscription = { subscriptionId, displayName: 'Production', state: 'Enabled', tenantId }

test('requires a valid app registration and rejects injected tenant authorities', () => {
  assert.match(configurationError(''), /VITE_AZURE_CLIENT_ID/)
  assert.equal(configurationError(tenantId), null)
  assert.equal(tenantAuthority(''), 'https://login.microsoftonline.com/organizations')
  assert.equal(tenantAuthority(` ${tenantId} `), `https://login.microsoftonline.com/${tenantId}`)
  assert.throws(() => tenantAuthority('example.com/oauth2'), /valid directory/)
})

test('discovers all enabled subscriptions across pages with the ARM token', async () => {
  const calls = []
  const subscriptions = await listSubscriptions('test-token', tenantId, async (url, options) => {
    calls.push({ url, options })
    return Response.json(calls.length === 1
      ? { value: [subscription], nextLink: 'https://management.azure.com/subscriptions?next=2' }
      : { value: [subscription, { ...subscription, subscriptionId: '33333333-3333-3333-3333-333333333333', state: 'Disabled' }] })
  })
  assert.deepEqual(subscriptions, [subscription])
  assert.equal(calls.length, 2)
  assert.equal(calls[1].options.headers.Authorization, 'Bearer test-token')
})

test('does not send access tokens to an unexpected pagination host', async () => {
  let requests = 0
  await assert.rejects(listSubscriptions('test-token', tenantId, async () => {
    requests++
    return Response.json({ value: [], nextLink: 'https://untrusted.example/subscriptions' })
  }), /unexpected subscription endpoint/)
  assert.equal(requests, 1)
})

test('reports denied access, malformed data, cross-tenant results, and pagination loops', async () => {
  await assert.rejects(listSubscriptions('token', tenantId, async () => new Response(null, { status: 403 })), /denied subscription access/)
  await assert.rejects(listSubscriptions('token', tenantId, async () => Response.json({ value: 'invalid' })), /invalid subscription response/)
  await assert.rejects(listSubscriptions('token', tenantId, async () => Response.json({ value: [{ ...subscription, tenantId: subscriptionId }] })), /invalid subscription details/)
  await assert.rejects(listSubscriptions('token', tenantId, async () => Response.json({ value: [], nextLink: 'https://management.azure.com/subscriptions?api-version=2022-12-01' })), /repeated subscription page/)
})

test('persists only allowlisted workspace metadata and rejects corrupted workspaces', () => {
  let stored
  const storage = { getItem: (key) => key === 'azmergy.workspaces.v1' ? stored ?? null : null, setItem: (_key, value) => { stored = value } }
  const other = { ...connection, accountId: 'other', id: `${tenantId}:${subscriptionId}:other` }
  const saved = {
    workspaces: [
      { id: 'one', name: 'Production', connections: [{ ...connection, accessToken: 'must-not-be-persisted' }, other], activeConnectionId: other.id },
      { id: 'two', name: 'Sandbox', connections: [connection], activeConnectionId: 'missing' },
    ],
    activeWorkspaceId: 'two',
  }
  writeWorkspaces(storage, saved)
  assert.doesNotMatch(stored, /must-not-be-persisted|accessToken/)
  assert.deepEqual(readWorkspaces(storage), {
    workspaces: [
      { id: 'one', name: 'Production', connections: [connection, other], activeConnectionId: other.id },
      { id: 'two', name: 'Sandbox', connections: [connection], activeConnectionId: connection.id },
    ],
    activeWorkspaceId: 'two',
  })
  assert.throws(() => writeWorkspaces(storage, { workspaces: [], activeWorkspaceId: 'one' }), /At least one workspace/)
  stored = JSON.stringify({ workspaces: [{ id: 'one', name: 'A', region: 'eastus', connections: [] }] })
  assert.deepEqual(readWorkspaces(storage).workspaces[0], { id: 'one', name: 'A', connections: [], activeConnectionId: undefined })
  stored = JSON.stringify({ workspaces: [{ id: 'one', name: 'A', connections: [{ ...connection, tenantId: 'not-a-tenant' }] }] })
  assert.throws(() => readWorkspaces(storage), /Saved Azure connections are invalid/)
  stored = JSON.stringify({ workspaces: [{ id: 'one', name: 'A', connections: [] }, { id: 'one', name: 'B', connections: [] }] })
  assert.throws(() => readWorkspaces(storage), /Saved workspaces are invalid/)
  assert.throws(() => newWorkspace('   '), /workspace name/)
})

test('moves connections saved by earlier versions into a default workspace', () => {
  const other = { ...connection, accountId: 'other', id: `${tenantId}:${subscriptionId}:other` }
  for (const legacy of [[connection, other], { connections: [connection, other], activeId: other.id }]) {
    const storage = { getItem: (key) => key === 'azmergy.azure-connections.v1' ? JSON.stringify(legacy) : null }
    const { workspaces: [workspace], activeWorkspaceId } = readWorkspaces(storage)
    assert.equal(activeWorkspaceId, workspace.id)
    assert.equal(workspace.name, 'My workspace')
    assert.deepEqual(workspace.connections, [connection, other])
    assert.equal(workspace.activeConnectionId, Array.isArray(legacy) ? connection.id : other.id)
  }
  assert.deepEqual(readWorkspaces({ getItem: () => null }).workspaces[0].connections, [])
})

test('silently acquires tokens for the exact saved account and tenant', async () => {
  const account = { homeAccountId: 'account', tenantId }
  const token = await getArmAccessToken(connection, { authClient: {
    getAccount: (filter) => {
      assert.deepEqual(filter, { homeAccountId: 'account', tenantId })
      return account
    },
    acquireTokenSilent: async (request) => {
      assert.equal(request.account, account)
      assert.equal(request.authority, `https://login.microsoftonline.com/${tenantId}`)
      assert.deepEqual(request.scopes, ['https://management.azure.com/user_impersonation'])
      return { accessToken: 'fresh-token' }
    },
    acquireTokenPopup: () => assert.fail('Silent success must not trigger interactive login'),
  } })
  assert.equal(token, 'fresh-token')
})

test('uses interactive renewal only for interaction-required errors', async () => {
  let interactive = 0
  const auth = {
    getAccount: () => ({ homeAccountId: 'account', tenantId }),
    acquireTokenSilent: async () => { throw new InteractionRequiredAuthError('interaction_required') },
    acquireTokenPopup: async () => { interactive++; return { accessToken: 'interactive-token' } },
  }
  assert.equal(await getArmAccessToken(connection, { authClient: auth }), 'interactive-token')
  assert.equal(interactive, 1)
  auth.acquireTokenSilent = async () => { throw new Error('network unavailable') }
  await assert.rejects(getArmAccessToken(connection, { authClient: auth }), /network unavailable/)
  assert.equal(interactive, 1)
  auth.getAccount = () => null
  await assert.rejects(getArmAccessToken(connection, { authClient: auth }), /Reconnect/)
})

test('background resource loading never opens an authentication popup', async () => {
  await assert.rejects(getArmAccessToken(connection, {
    interactive: false,
    authClient: {
      getAccount: () => ({ homeAccountId: 'account', tenantId }),
      acquireTokenSilent: async () => { throw new InteractionRequiredAuthError('interaction_required') },
      acquireTokenPopup: () => assert.fail('Background requests must ask the user to reconnect instead'),
    },
  }), AzureSignInRequiredError)
})

const resource = {
  id: `/subscriptions/${subscriptionId}/resourceGroups/production/providers/Microsoft.Storage/storageAccounts/storage`,
  name: 'storage',
  type: 'Microsoft.Storage/storageAccounts',
  location: 'westeurope',
}

test('loads paginated real resources, deduplicates IDs, and derives resource groups', async () => {
  const calls = []
  const vm = { ...resource, id: resource.id.replace('Microsoft.Storage/storageAccounts/storage', 'Microsoft.Compute/virtualMachines/app'), name: 'app', type: 'Microsoft.Compute/virtualMachines' }
  const result = await listResources('arm-token', subscriptionId, async (url, options) => {
    calls.push(url)
    assert.equal(options.headers.Authorization, 'Bearer arm-token')
    return Response.json(calls.length === 1
      ? { value: [resource], nextLink: `/subscriptions/${subscriptionId}/resources?next=2` }
      : { value: [{ ...resource, id: resource.id.toUpperCase() }, vm] })
  })
  assert.match(calls[0], new RegExp(`/subscriptions/${subscriptionId}/resources\\?api-version=2021-04-01`))
  assert.equal(calls.length, 2)
  assert.equal(result.length, 2)
  assert.deepEqual(result.map((item) => item.name), ['app', 'storage'])
  assert.equal(result[0].resourceGroup, 'production')
  assert.equal(result[0].location, 'westeurope')
  assert.equal(result[1].type, 'Microsoft.Storage/storageAccounts')
})

test('groups Standard and Consumption Logic Apps without grouping other App Service apps with them', async () => {
  const entries = [
    { name: 'consumption', type: 'Microsoft.Logic/workflows' },
    { name: 'standard', type: 'Microsoft.Web/sites', kind: 'functionapp, workflowapp' },
    { name: 'webapp', type: 'Microsoft.Web/sites', kind: 'app,linux' },
  ]
  const resources = await listResources('token', subscriptionId, async () => Response.json({
    value: entries.map((entry) => ({ ...entry, id: `/subscriptions/${subscriptionId}/resourceGroups/production/providers/${entry.type}/${entry.name}` })),
  }))
  assert.deepEqual(resources.map(resourceTypeLabel), ['Logic Apps', 'Logic Apps', 'Microsoft.Web/sites'])
})

test('handles empty inventories and resources with subscription scope or no region', async () => {
  assert.deepEqual(await listResources('token', subscriptionId, async () => Response.json({ value: [] })), [])
  const scoped = { ...resource, id: resource.id.replace('/resourceGroups/production', ''), location: undefined }
  const result = await listResources('token', subscriptionId, async () => Response.json({ value: [scoped] }))
  assert.equal(result[0].resourceGroup, undefined)
  assert.equal(result[0].location, undefined)
})

test('does not present partial inventories when a later resource page fails', async () => {
  let calls = 0
  await assert.rejects(listResources('token', subscriptionId, async () => {
    calls++
    return calls === 1
      ? Response.json({ value: [resource], nextLink: `/subscriptions/${subscriptionId}/resources?next=2` })
      : new Response(null, { status: 403 })
  }), /resource read access/)
  assert.equal(calls, 2)
})

test('requests sign-in only when Azure rejects authentication, not on permission errors', async () => {
  const fetchWithStatus = (status) => async () => new Response(null, { status })
  await assert.rejects(listResources('token', subscriptionId, fetchWithStatus(401)), AzureSignInRequiredError)
  await assert.rejects(listResources('token', subscriptionId, fetchWithStatus(403)), (error) =>
    !(error instanceof AzureSignInRequiredError) && /resource read access/.test(error.message))
})

test('rejects invalid subscriptions and cross-subscription resource data', async () => {
  await assert.rejects(listResources('token', 'invalid', () => assert.fail('Invalid subscriptions must not make requests')), /valid Azure subscription/)
  await assert.rejects(listResources('token', subscriptionId, async () => Response.json({
    value: [{ ...resource, id: resource.id.replace(subscriptionId, tenantId) }],
  })), /invalid resource details/)
})

test('cancels resource discovery when the selected connection changes', async () => {
  const controller = new AbortController()
  await assert.rejects(listResources('token', subscriptionId, async (_url, options) => {
    controller.abort()
    options.signal.throwIfAborted()
  }, controller.signal), { name: 'AbortError' })
})

test('gives actionable feedback for popup cancellation and blocking', () => {
  assert.match(authErrorMessage({ errorCode: 'user_cancelled' }), /cancelled/)
  assert.match(authErrorMessage({ errorCode: 'popup_window_error' }), /Allow popups/)
  assert.match(authErrorMessage({ errorCode: 'consent_required' }), /administrator consent/)
})
