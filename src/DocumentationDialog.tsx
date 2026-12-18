import { lazy, Suspense, useEffect, useRef } from 'react'
import type { Locale } from './locales'

function GuideLoadError({ locale }: { locale: Locale }) {
  return <p role="alert">{locale.messages.guideLoadError}</p>
}

const DocumentationContent = lazy(() => import('./DocumentationContent').catch((error: unknown) => {
  console.error('Could not load the AzMergy user guide.', error)
  return { default: GuideLoadError }
}))

export default function DocumentationDialog({ locale, onClose }: { locale: Locale; onClose: () => void }) {
  const t = locale.messages
  const dialog = useRef<HTMLDialogElement>(null)

  useEffect(() => {
    const element = dialog.current
    const previousFocus = document.activeElement
    element?.showModal()
    return () => {
      element?.close()
      if (previousFocus instanceof HTMLElement) previousFocus.focus()
    }
  }, [])

  return (
    <dialog
      ref={dialog}
      className="connection-dialog documentation-dialog"
      aria-labelledby="documentation-title"
      onCancel={(event) => { event.preventDefault(); onClose() }}
      onKeyDown={(event) => {
        if (event.key === 'Escape') {
          event.preventDefault()
          onClose()
        }
      }}
    >
      <header className="connection-dialog-heading documentation-header">
        <div><h2 id="documentation-title">{t.userGuide}</h2></div>
        <button type="button" className="subtle-icon dialog-close" aria-label={t.closeDocumentation} onClick={onClose}>&times;</button>
      </header>
      <div className="documentation-content" role="region" aria-label={t.userGuideContent} tabIndex={0}>
        <Suspense fallback={<p role="status">{t.loadingGuide}</p>}>
          <DocumentationContent locale={locale} />
        </Suspense>
      </div>
    </dialog>
  )
}
