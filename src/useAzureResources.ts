import { useEffect, useMemo, useState } from 'react'
import type { AccountInfo } from '@azure/msal-browser'
import { authErrorMessage, AzureSignInRequiredError, getArmAccessToken, listResources } from './azure'
import type { AzureConnection, AzureResource } from './azure'

const noResources: AzureResource[] = []

type ResourceRequest = {
  connection: AzureConnection | undefined
  account: AccountInfo | undefined
  revision: number
}

type ResourceResult = {
  request: ResourceRequest
  resources: AzureResource[]
  error: string
  signInRequired?: boolean
}

export function useAzureResources(connection: AzureConnection | undefined, account: AccountInfo | undefined) {
  const [revision, setRevision] = useState(0)
  const request = useMemo(() => ({ connection, account, revision }), [connection, account, revision])
  const [result, setResult] = useState<ResourceResult>()
  const [selection, setSelection] = useState<{ source: AzureResource[]; ids: string[] }>({ source: noResources, ids: [] })
  const enabled = Boolean(connection && account)
  const current = enabled && result?.request === request
  const resources = current ? result.resources : noResources

  useEffect(() => {
    const { connection, account } = request
    if (!connection || !account) return
    const controller = new AbortController()
    async function loadResources(source: AzureConnection) {
      try {
        const token = await getArmAccessToken(source, { interactive: false })
        controller.signal.throwIfAborted()
        const resources = await listResources(token, source.subscriptionId, fetch, controller.signal)
        if (!controller.signal.aborted) {
          setResult({ request, resources, error: '' })
        }
      } catch (error) {
        if (!controller.signal.aborted) {
          setResult({ request, resources: [], error: authErrorMessage(error), signInRequired: error instanceof AzureSignInRequiredError })
        }
      }
    }
    void loadResources(connection)
    return () => controller.abort()
  }, [request])

  return {
    resources,
    loading: enabled && !current,
    ready: Boolean(current && !result.error),
    error: current ? result.error : '',
    signInRequired: Boolean(current && result.signInRequired),
    selectedIds: selection.source === resources ? selection.ids : [],
    setSelectedIds: (ids: string[]) => setSelection({ source: resources, ids }),
    refresh: () => setRevision((value) => value + 1),
  }
}
