import { broadcastResponseToMainFrame } from '@azure/msal-browser/redirect-bridge'

broadcastResponseToMainFrame().catch(() => {
  const status = document.getElementById('status')
  if (status) {
    status.textContent = 'Microsoft sign-in could not be completed. Close this window and try again in AzMergy.'
    status.setAttribute('role', 'alert')
  }
})
