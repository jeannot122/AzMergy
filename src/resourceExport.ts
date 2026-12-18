import { exportArmTemplates, exportTerraform, getArmAccessToken } from './azure.ts'
import type { ArmGroupTemplate, AzureConnection } from './azure.ts'

export const exportFormats = ['ARM JSON', 'Bicep', 'Terraform'] as const
export type ExportFormat = (typeof exportFormats)[number]
type ExportFile = { name: string; content: string }

export function isExportFormat(value: string): value is ExportFormat {
  return exportFormats.some((format) => format === value)
}

function safeName(value: string, fallback: string): string {
  const name = value.trim().replace(/[^a-z0-9._-]+/gi, '-').slice(0, 80).replace(/^[.-]+|[.-]+$/g, '')
  if (!name) return fallback
  return /^(?:con|prn|aux|nul|com[0-9]|lpt[0-9])(?:\.|$)/i.test(name) ? `export-${name}` : name
}

function isRecord(value: unknown): value is Record<string, unknown> {
  return value !== null && typeof value === 'object' && !Array.isArray(value)
}

function combineArmTemplates(templates: ArmGroupTemplate[]) {
  const parameters: Record<string, { type: string; metadata: { description: string } }> = {}
  const resources = templates.map(({ resourceGroup, template }, index) => {
    const groupNumber = index + 1
    const nestedParameters: [string, { value: string }][] = []
    const definitions = template.parameters
    if (definitions !== undefined) {
      if (!isRecord(definitions)) throw new Error(`Azure returned invalid template parameters for ${resourceGroup}.`)
      for (const [name, definition] of Object.entries(definitions)) {
        if (!isRecord(definition)) throw new Error(`Azure returned an invalid definition for ${resourceGroup}: ${name}.`)
        // Default expressions must stay in the original resource-group scope.
        if (Object.hasOwn(definition, 'defaultValue')) continue
        if (typeof definition.type !== 'string' || !/^(?:string|securestring|int|bool|object|secureobject|array)$/i.test(definition.type)) {
          throw new Error(`Cannot combine templates: ${resourceGroup} has an unsupported required parameter (${name}). Export that resource group on its own.`)
        }
        const outerName = `group${groupNumber}_${name}`
        parameters[outerName] = {
          type: definition.type,
          metadata: { description: `Value for ${name} in resource group ${resourceGroup}.` },
        }
        nestedParameters.push([name, { value: `[parameters('${outerName.replaceAll("'", "''")}')]` }])
      }
    }

    return {
      type: 'Microsoft.Resources/deployments',
      apiVersion: '2025-04-01',
      name: `[format('azmergy-{0}-${groupNumber}', uniqueString(deployment().name))]`,
      resourceGroup,
      properties: {
        mode: 'Incremental',
        expressionEvaluationOptions: { scope: 'inner' },
        parameters: Object.fromEntries(nestedParameters),
        template,
      },
    }
  })

  return {
    $schema: 'https://schema.management.azure.com/schemas/2018-05-01/subscriptionDeploymentTemplate.json#',
    contentVersion: '1.0.0.0',
    parameters,
    resources,
  }
}

async function toBicep(template: object, url: string, request: typeof fetch, signal: AbortSignal) {
  const response = await request(url, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify(template),
    redirect: 'error',
    signal: AbortSignal.any([signal, AbortSignal.timeout(90_000)]),
  })
  if (!response.headers.get('Content-Type')?.includes('application/json')) {
    throw new Error('The Bicep conversion service is unavailable. Run AzMergy with its Node server.')
  }
  const result: unknown = await response.json()
  if (!response.ok) {
    throw new Error(isRecord(result) && typeof result.error === 'string'
      ? result.error : `Bicep conversion failed (HTTP ${response.status}).`)
  }
  if (!isRecord(result) || !Array.isArray(result.files)) throw new Error('The Bicep server returned an invalid response.')
  const files = result.files.map((file: unknown) => {
    if (!isRecord(file) || typeof file.name !== 'string' || !/^[a-z0-9_-]+\.bicep$/i.test(file.name) ||
      typeof file.content !== 'string' || !file.content.trim()) {
      throw new Error('The Bicep server returned an invalid file.')
    }
    return { name: file.name, content: file.content }
  })
  if (!files.some((file) => file.name === 'main.bicep') || new Set(files.map((file) => file.name.toLowerCase())).size !== files.length) {
    throw new Error('The Bicep server returned an incomplete or duplicate set of files.')
  }
  const warnings = result.warnings
  if (!Array.isArray(warnings) || !warnings.every((warning: unknown): warning is string => typeof warning === 'string')) {
    throw new Error('The Bicep server returned invalid warnings.')
  }
  return { files, warnings }
}

export async function buildExport(
  token: string, subscriptionId: string, ids: string[], format: ExportFormat, name: string,
  { signal, bicepUrl, request = fetch }: { signal: AbortSignal; bicepUrl: string; request?: typeof fetch },
) {
  const stem = safeName(name.replace(/\.(?:json|bicep|tf|zip)$/i, ''), 'azure-export')
  const options = { signal, request }
  if (format === 'Terraform') {
    const { configuration, warnings } = await exportTerraform(token, subscriptionId, ids, options)
    return { filename: `${stem}.tf`, blob: new Blob([configuration], { type: 'text/plain' }), warnings }
  }
  const { templates, warnings, resourceGroupCount } = await exportArmTemplates(token, subscriptionId, ids, options)
  if (format === 'ARM JSON') {
    const template = resourceGroupCount === 1 ? templates[0].template : combineArmTemplates(templates)
    return {
      filename: `${stem}.json`,
      blob: new Blob([`${JSON.stringify(template, null, 2)}\n`], { type: 'application/json' }),
      warnings,
    }
  }

  const files: ExportFile[] = []
  for (const [index, { resourceGroup, template }] of templates.entries()) {
    const folder = templates.length > 1 ? `${index + 1}-${safeName(resourceGroup, 'resource-group')}/` : ''
    const converted = await toBicep(template, bicepUrl, request, signal)
    warnings.push(...converted.warnings.map((warning) => `${resourceGroup}: ${warning}`))
    for (const file of converted.files) files.push({ name: `${folder}${file.name}`, content: file.content })
  }
  if (files.length === 1) {
    return { filename: `${stem}.bicep`, blob: new Blob([files[0].content], { type: 'text/plain' }), warnings }
  }
  const { strToU8, zipSync } = await import('fflate')
  const zipped = zipSync(Object.fromEntries(files.map(({ name, content }) => [name, strToU8(content)])), { level: 0 })
  return { filename: `${stem}.zip`, blob: new Blob([Uint8Array.from(zipped)], { type: 'application/zip' }), warnings }
}

export async function downloadResourceExport(
  connection: AzureConnection, ids: string[], format: ExportFormat, name: string, signal: AbortSignal,
) {
  const token = await getArmAccessToken(connection, { interactive: false })
  signal.throwIfAborted()
  const result = await buildExport(token, connection.subscriptionId, ids, format, name, {
    signal, bicepUrl: `${import.meta.env.BASE_URL}api/bicep`,
  })
  signal.throwIfAborted()
  const url = URL.createObjectURL(result.blob)
  const link = document.createElement('a')
  link.href = url
  link.download = result.filename
  document.body.append(link)
  try {
    link.click()
  } finally {
    link.remove()
    window.setTimeout(() => URL.revokeObjectURL(url), 30_000)
  }
  return { filename: result.filename, warnings: result.warnings }
}
