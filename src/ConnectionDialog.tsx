import { useEffect, useRef, useState } from 'react'
import type { AccountInfo } from '@azure/msal-browser'
import { authErrorMessage, configurationError, signInToAzure } from './azure'
import type { AzureConnection, AzureSubscription } from './azure'
import type { Messages } from './locales'

type Props = {
  messages: Messages
  connection?: AzureConnection
  onSave: (connection: AzureConnection) => Promise<void>
  onClose: () => void
}

export default function ConnectionDialog({ messages: t, connection, onSave, onClose }: Props) {
  const dialog = useRef<HTMLDialogElement>(null)
  const [tenantId, setTenantId] = useState(connection?.tenantId ?? '')
  const [name, setName] = useState(connection?.name ?? '')
  const [subscriptionId, setSubscriptionId] = useState('')
  const [signedIn, setSignedIn] = useState<{ account: AccountInfo; tenantId: string; subscriptions: AzureSubscription[] }>()
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState('')
  const setupError = configurationError()

  useEffect(() => {
    const element = dialog.current
    const previousFocus = document.activeElement
    element?.showModal()
    return () => {
      element?.close()
      if (previousFocus instanceof HTMLElement) previousFocus.focus()
    }
  }, [])

  const signIn = async () => {
    setBusy(true)
    setError('')
    try {
      const result = await signInToAzure(tenantId)
      setSignedIn(result)
      setSubscriptionId(connection
        ? result.subscriptions.find((item) => item.subscriptionId === connection.subscriptionId)?.subscriptionId ?? ''
        : result.subscriptions[0]?.subscriptionId ?? '')
      if (!result.subscriptions.length) {
        setError(t.noEnabledSubscriptionsDescription)
      } else if (connection && !result.subscriptions.some((item) => item.subscriptionId === connection.subscriptionId)) {
        setError(t.subscriptionAccessLost)
      }
    } catch (error) {
      setError(authErrorMessage(error))
    } finally {
      setBusy(false)
    }
  }

  const save = async () => {
    const subscription = signedIn?.subscriptions.find((item) => item.subscriptionId === subscriptionId)
    if (!signedIn || !subscription) {
      setError(t.chooseEnabledSubscription)
      return
    }
    if (connection && signedIn.account.homeAccountId !== connection.accountId) {
      setError(t.reconnectWithOriginalAccount)
      return
    }
    setBusy(true)
    setError('')
    try {
      await onSave({
        id: `${signedIn.tenantId}:${subscription.subscriptionId}:${signedIn.account.homeAccountId}`,
        name: name.trim() || subscription.displayName,
        tenantId: signedIn.tenantId,
        subscriptionId: subscription.subscriptionId,
        subscriptionName: subscription.displayName,
        accountId: signedIn.account.homeAccountId,
      })
      onClose()
    } catch (error) {
      setError(`${t.saveConnectionFailed}: ${authErrorMessage(error)}`)
    } finally {
      setBusy(false)
    }
  }

  return (
    <dialog ref={dialog} className="connection-dialog" aria-labelledby="connection-dialog-title" aria-describedby="connection-dialog-description" onCancel={(event) => { if (busy) event.preventDefault(); else onClose() }}>
      <div className="connection-dialog-heading">
        <span className="azure-symbol">A</span>
        <div><h2 id="connection-dialog-title">{connection ? t.reconnectToAzure : t.addAzureConnection}</h2><p id="connection-dialog-description">{t.signInDescription}</p></div>
        <button className="subtle-icon dialog-close" aria-label={t.closeConnection} disabled={busy} onClick={onClose}>&times;</button>
      </div>
      {setupError && <div className="connection-message" role="alert"><strong>{t.entraSetupRequired}</strong><p>{t.entraSetupDescription}</p><p>{t.registerRedirect}</p><code>{new URL(`${import.meta.env.BASE_URL}redirect.html`, window.location.origin).href}</code></div>}
      {!signedIn ? (
        <form onSubmit={(event) => { event.preventDefault(); void signIn() }}>
          <label className="field-label" htmlFor="tenant-id">{t.tenantId} <span className="optional-label">{t.optional}</span></label>
          <input id="tenant-id" className="settings-input" value={tenantId} onChange={(event) => setTenantId(event.target.value)} placeholder={t.homeDirectory} disabled={busy || Boolean(connection)} />
          <p className="connection-hint">{t.guestDirectoryHint}</p>
          <button type="submit" className="button button-primary microsoft-button" disabled={busy || Boolean(setupError)}><span className="microsoft-logo" aria-hidden="true"><i /><i /><i /><i /></span>{busy ? t.waitingForMicrosoft : t.signInWithMicrosoft}</button>
        </form>
      ) : (
        <form onSubmit={(event) => { event.preventDefault(); void save() }}>
          <div className="signed-in-account"><strong>{signedIn.account.name || signedIn.account.username}</strong><span>{signedIn.account.username}</span><small>{t.tenant}: {signedIn.tenantId}</small></div>
          <label className="field-label" htmlFor="azure-subscription">{t.azureSubscription}</label>
          <select id="azure-subscription" className="settings-input" value={subscriptionId} onChange={(event) => setSubscriptionId(event.target.value)} disabled={busy || !signedIn.subscriptions.length}>
            {!signedIn.subscriptions.length && <option value="">{t.noEnabledSubscriptions}</option>}
            {signedIn.subscriptions.filter((subscription) => !connection || subscription.subscriptionId === connection.subscriptionId).map((subscription) => <option key={subscription.subscriptionId} value={subscription.subscriptionId}>{subscription.displayName} ({subscription.subscriptionId})</option>)}
          </select>
          <label className="field-label" htmlFor="connection-name">{t.connectionName}</label>
          <input id="connection-name" className="settings-input" value={name} onChange={(event) => setName(event.target.value)} placeholder={signedIn.subscriptions.find((item) => item.subscriptionId === subscriptionId)?.displayName || t.connectionNameExample} maxLength={100} disabled={busy} />
          <div className="connection-permissions"><strong>{t.azurePermissions}</strong><p>{t.azurePermissionsDescription}</p></div>
          <div className="dialog-actions"><button type="button" className="button button-secondary" disabled={busy} onClick={() => { setSignedIn(undefined); setError('') }}>{t.useAnotherAccount}</button><button type="submit" className="button button-primary" disabled={busy || !subscriptionId}>{busy ? t.saving : t.saveConnection}</button></div>
        </form>
      )}
      {error && <div className="connection-message connection-error" role="alert">{error}</div>}
      <p className="connection-privacy">{t.connectionPrivacy}</p>
    </dialog>
  )
}
