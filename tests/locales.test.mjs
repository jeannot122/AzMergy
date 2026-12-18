import assert from 'node:assert/strict'
import test from 'node:test'
import { changeLocale, restoreLocale } from '../src/locales/index.ts'

function installStorage(t, localStorage) {
  const original = globalThis.window
  globalThis.window = { localStorage }
  t.after(() => {
    if (original === undefined) delete globalThis.window
    else globalThis.window = original
  })
}

test('defaults to English and restores the chosen language from browser storage', async (t) => {
  const saved = new Map()
  installStorage(t, {
    getItem: (key) => saved.get(key) ?? null,
    setItem: (key, value) => saved.set(key, value),
  })

  const initial = await restoreLocale()
  assert.equal(initial.language, 'en')
  assert.equal(initial.error, undefined)
  await changeLocale('nl', initial)

  const restored = await restoreLocale()
  assert.equal(restored.language, 'nl')
  assert.equal(restored.messages.pages.Settings, 'Instellingen')
  assert.equal(restored.error, undefined)
})

test('reports an invalid saved language and restores a usable English interface', async (t) => {
  installStorage(t, { getItem: () => 'constructor' })
  t.mock.method(console, 'error', () => {})

  const restored = await restoreLocale()
  assert.equal(restored.language, 'en')
  assert.equal(restored.error, 'languageReadError')
})

test('reports a storage failure without undoing the session language change', async (t) => {
  installStorage(t, {
    getItem: () => null,
    setItem: () => { throw new Error('Browser storage is disabled') },
  })
  t.mock.method(console, 'error', () => {})

  const changed = await changeLocale('fr', await restoreLocale())
  assert.equal(changed.language, 'fr')
  assert.equal(changed.messages.pages.Settings, 'Paramètres')
  assert.equal(changed.error, 'languageSaveError')
})
