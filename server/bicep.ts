import { execFile } from 'node:child_process'
import { existsSync } from 'node:fs'
import { mkdtemp, readdir, readFile, rm, writeFile } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { promisify } from 'node:util'
import { fileURLToPath } from 'node:url'
import express from 'express'
import type { ErrorRequestHandler } from 'express'

const exec = promisify(execFile)
const maxBytes = 8 * 1024 * 1024
const localExecutable = fileURLToPath(new URL(process.platform === 'win32' ? '../.tools/bicep.exe' : '../.tools/bicep', import.meta.url))

function isRecord(value: unknown): value is Record<string, unknown> {
  return value !== null && typeof value === 'object' && !Array.isArray(value)
}

function compilationInputError(template: unknown): string | undefined {
  if (!isRecord(template) || typeof template.$schema !== 'string' ||
    (!Array.isArray(template.resources) && !isRecord(template.resources))) {
    return 'Send a valid ARM deployment template.'
  }
  const pending: unknown[] = [template]
  while (pending.length) {
    const value = pending.pop()
    if (typeof value === 'string' && /^\s*\[(?!\[)/.test(value) &&
      /\b(?:loadTextContent|loadFileAsBase64|loadJsonContent|loadYamlContent|loadDirectoryFileInfo|fileExists)\s*\(/i.test(value)) {
      return 'Templates with local file references cannot be converted.'
    }
    if (isRecord(value) && Object.keys(value).some((key) => key.toLowerCase() === 'templatelink')) {
      return 'Templates with linked deployments cannot be converted on the server. Export as ARM JSON instead.'
    }
    if (Array.isArray(value) || isRecord(value)) {
      for (const child of Object.values(value)) pending.push(child)
    }
  }
}

async function decompileTemplate(template: unknown) {
  const directory = await mkdtemp(join(tmpdir(), 'azmergy-bicep-'))
  try {
    await writeFile(join(directory, 'main.json'), JSON.stringify(template))
    await writeFile(join(directory, 'bicepconfig.json'), '{}')
    const executable = process.env.BICEP_EXECUTABLE || (existsSync(localExecutable) ? localExecutable : 'bicep')
    const warnings: string[] = []
    try {
      await exec(executable, ['decompile', 'main.json'], {
        cwd: directory,
        windowsHide: true,
        timeout: 60_000,
        maxBuffer: 1024 * 1024,
      })
    } catch (error) {
      const diagnostics = isRecord(error) && error.code === 1 && typeof error.stderr === 'string'
        ? [...new Set([...error.stderr.matchAll(/\bError (BCP\d{3}):/gi)].map((match) => match[1]))]
        : []
      if (!diagnostics.length) throw error
      // The CLI writes decompiled source even if recompiling that source reports errors.
      warnings.push(`Bicep compiler errors (${diagnostics.join(', ')}). This is a draft; fix the errors before deploying.`)
    }
    const entries = await readdir(directory, { withFileTypes: true })
    const files = []
    let remaining = maxBytes
    for (const entry of entries) {
      if (entry.name === 'main.json' || entry.name === 'bicepconfig.json') continue
      if (!entry.isFile() || !/^[a-z0-9_-]+\.bicep$/i.test(entry.name)) {
        throw new Error('Bicep returned an unsupported module path.')
      }
      const contents = await readFile(join(directory, entry.name))
      remaining -= contents.length
      if (remaining < 0) throw new Error('Bicep output exceeds the size limit.')
      files.push({ name: entry.name, content: contents.toString('utf8') })
    }
    if (!files.some((file) => file.name === 'main.bicep' && file.content.trim())) {
      throw new Error('The Bicep CLI did not produce an entry file.')
    }
    return { files, warnings }
  } finally {
    await rm(directory, { recursive: true, force: true })
  }
}

export function createBicepApp() {
  const app = express()
  app.disable('x-powered-by')
  let busy = false
  app.use((req, res, next) => {
    res.set('Cache-Control', 'no-store')
    const host = req.get('host')
    const origin = req.get('origin')
    const local = ['127.0.0.1', '::1', '::ffff:127.0.0.1'].includes(req.socket.remoteAddress ?? '')
    const localHost = host && /^(?:localhost|127\.0\.0\.1|\[::1\])(?::\d+)?$/i.test(host)
    if (!local || !localHost || (origin !== `http://${host}` && origin !== `https://${host}`)) {
      res.status(403).json({ error: 'Bicep conversion requires same-origin access through the local AzMergy server.' })
    } else {
      next()
    }
  })
  app.post('/', express.json({ limit: maxBytes }), async (req, res) => {
    const template: unknown = req.body
    const error = compilationInputError(template)
    if (error) {
      res.status(400).json({ error })
      return
    }
    if (busy) {
      res.status(429).json({ error: 'The Bicep converter is busy. Try again shortly.' })
      return
    }
    busy = true
    try {
      res.json(await decompileTemplate(template))
    } catch (error) {
      if (isRecord(error) && error.code === 'ENOENT' && typeof error.syscall === 'string' && error.syscall.startsWith('spawn')) {
        res.status(503).json({ error: 'The Bicep CLI is missing. Install it on the AzMergy server and restart the app.' })
      } else if (isRecord(error) && error.killed === true) {
        res.status(504).json({ error: 'Bicep conversion did not finish in time. Try again with fewer resources.' })
      } else {
        const diagnostics = isRecord(error) && typeof error.stderr === 'string' ? [...new Set(error.stderr.match(/\bBCP\d{3}\b/g) ?? [])] : []
        res.status(422).json({ error: `The Bicep CLI could not convert this template${diagnostics.length ? ` (${diagnostics.join(', ')})` : ''}. Try a smaller selection or export as ARM JSON.` })
      }
    } finally {
      busy = false
    }
  })
  const invalidBody: ErrorRequestHandler = (error: unknown, _req, res, next) => {
    if (res.headersSent) {
      next(error)
    } else if (isRecord(error) && error.type === 'entity.too.large') {
      res.status(413).json({ error: 'This template is too large to convert. Select fewer resources.' })
    } else if (isRecord(error) && error.type === 'entity.parse.failed') {
      res.status(400).json({ error: 'The Bicep converter received invalid JSON.' })
    } else {
      res.status(500).json({ error: 'The server could not process the Bicep conversion request.' })
    }
  }
  app.use(invalidBody)
  return app
}
