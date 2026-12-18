import Markdown from 'react-markdown'
import english from '../docs/user-guide.md?raw'
import dutch from '../docs/user-guide.nl.md?raw'
import german from '../docs/user-guide.de.md?raw'
import french from '../docs/user-guide.fr.md?raw'
import type { Language, Locale } from './locales'

const guides: Record<Language, string> = { en: english, nl: dutch, de: german, fr: french }

export default function DocumentationContent({ locale }: { locale: Locale }) {
  return (
    <Markdown
      skipHtml
      components={{
        a: ({ href, children }) => /^https?:\/\//i.test(href ?? '')
          ? <a href={href} target="_blank" rel="noreferrer">{children}<span className="visually-hidden"> ({locale.messages.opensNewTab})</span></a>
          : <a href={href}>{children}</a>,
      }}
    >
      {guides[locale.language]}
    </Markdown>
  )
}
