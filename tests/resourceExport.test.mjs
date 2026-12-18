import assert from 'node:assert/strict'
import { test } from 'node:test'
import { strFromU8, unzipSync } from 'fflate'
import { AzureSignInRequiredError, exportArmTemplates } from '../src/azure.ts'
import { buildExport } from '../src/resourceExport.ts'

const subscription = '11111111-2222-3333-4444-555555555555'
const resourceId = (group, name = 'example') => `/subscriptions/${subscription}/resourceGroups/${group}/providers/Microsoft.Logic/workflows/${name}`
const resource = { name: 'example', type: 'Microsoft.Logic/workflows', apiVersion: '2019-05-01', location: 'westeurope' }
const template = { $schema: 'https://schema.management.azure.com/schemas/2019-04-01/deploymentTemplate.json#', contentVersion: '1.0.0.0', resources: [resource] }
const run = (ids, format, request) => buildExport('token', subscription, ids, format, 'test-export', {
  signal: new AbortController().signal, request, bicepUrl: '/api/bicep',
})

test('exports all selected ARM resources into one JSON file with their resource group scopes', async () => {
  const first = resourceId('prod')
  const second = resourceId('dev')
  const third = resourceId('prod', 'another')
  const prodTemplate = { ...template, resources: [resource, { ...resource, name: 'another' }] }
  const devTemplate = { ...template, resources: [{ ...resource, location: 'eastus' }] }
  const calls = []
  const result = await run([first, second, third], 'ARM JSON', async (url, init) => {
    calls.push([new URL(url).pathname, init.method, init.body ? JSON.parse(init.body).resources : undefined])
    assert.equal(init.headers.Authorization, 'Bearer token')
    if (calls.length === 1) {
      return new Response(null, { status: 202, headers: { Location: `/subscriptions/${subscription}/operationresults/example`, 'Retry-After': '0' } })
    }
    return Response.json(calls.length === 2 ? { template: prodTemplate } : { template: devTemplate, error: { message: 'A dependency was skipped.' } })
  })
  assert.deepEqual(calls, [
    [`/subscriptions/${subscription}/resourcegroups/prod/exportTemplate`, 'POST', [first, third]],
    [`/subscriptions/${subscription}/operationresults/example`, 'GET', undefined],
    [`/subscriptions/${subscription}/resourcegroups/dev/exportTemplate`, 'POST', [second]],
  ])
  assert.equal(result.filename, 'test-export.json')
  assert.equal(result.blob.type, 'application/json')
  const combined = await new Response(result.blob).json()
  assert.match(combined.$schema, /\/subscriptionDeploymentTemplate\.json#$/)
  assert.deepEqual(combined.resources.map(({ resourceGroup, properties }) => [resourceGroup, properties.template]), [
    ['prod', prodTemplate],
    ['dev', devTemplate],
  ])
  for (const deployment of combined.resources) {
    assert.equal(deployment.type, 'Microsoft.Resources/deployments')
    assert.equal(deployment.properties.mode, 'Incremental')
    assert.equal(deployment.properties.expressionEvaluationOptions.scope, 'inner')
  }
  assert.notEqual(combined.resources[0].name, combined.resources[1].name)
  assert.deepEqual(result.warnings, ['dev: A dependency was skipped.'])
})

test('downloads the original Azure template when all selected resources are in one group', async () => {
  const ids = [resourceId('prod'), resourceId('prod', 'another')]
  const multiResourceTemplate = { ...template, resources: [resource, { ...resource, name: 'another' }] }
  let requests = 0
  const result = await run(ids, 'ARM JSON', async (_url, init) => {
    requests++
    assert.deepEqual(JSON.parse(init.body).resources, ids)
    return Response.json({ template: multiResourceTemplate })
  })
  assert.equal(requests, 1)
  assert.equal(result.filename, 'test-export.json')
  assert.deepEqual(await new Response(result.blob).json(), multiResourceTemplate)
})

test('keeps required ARM inputs separate and evaluates defaults within each resource group', async () => {
  const groupTemplate = {
    ...template,
    parameters: { password: { type: 'secureString' }, location: { type: 'string', defaultValue: '[resourceGroup().location]' } },
    resources: [{ ...resource, location: "[parameters('location')]" }],
  }
  const result = await run([resourceId('prod'), resourceId('dev')], 'ARM JSON', async () => Response.json({ template: groupTemplate }))
  const combined = await new Response(result.blob).json()
  assert.deepEqual(Object.keys(combined.parameters), ['group1_password', 'group2_password'])
  for (const [index, { properties }] of combined.resources.entries()) {
    const name = `group${index + 1}_password`
    assert.equal(combined.parameters[name].type, 'secureString')
    assert.deepEqual(properties.parameters, { password: { value: `[parameters('${name}')]` } })
    assert.deepEqual(properties.template, groupTemplate)
  }
})

test('keeps the subscription scope and warns if a selected group has no exportable template', async () => {
  const result = await run([resourceId('prod'), resourceId('dev')], 'ARM JSON', async (url) =>
    Response.json(url.includes('/prod/') ? { template } : { error: { message: 'No resources supported.' } }))
  const combined = await new Response(result.blob).json()
  assert.match(combined.$schema, /subscriptionDeploymentTemplate/)
  assert.deepEqual(combined.resources.map((deployment) => deployment.resourceGroup), ['prod'])
  assert.match(result.warnings.join(' '), /dev: No resources supported/)
})

test('keeps multi-group Bicep exports and their modules in one ZIP without sharing the Azure token', async () => {
  const result = await run([resourceId('prod'), resourceId('dev')], 'Bicep', async (url, init) => {
    if (url !== '/api/bicep') return Response.json({ template })
    assert.equal(init.headers.Authorization, undefined)
    assert.deepEqual(JSON.parse(init.body), template)
    return Response.json({ warnings: ['Draft: BCP080'], files: [
      { name: 'main.bicep', content: "module nested './nested_example.bicep' = { name: 'nested' }" },
      { name: 'nested_example.bicep', content: 'param location string' },
    ] })
  })
  assert.equal(result.filename, 'test-export.zip')
  const files = unzipSync(new Uint8Array(await result.blob.arrayBuffer()))
  assert.deepEqual(Object.keys(files), ['1-prod/main.bicep', '1-prod/nested_example.bicep', '2-dev/main.bicep', '2-dev/nested_example.bicep'])
  for (const folder of ['1-prod', '2-dev']) assert.match(strFromU8(files[`${folder}/main.bicep`]), /\.\/nested_example\.bicep/)
  assert.deepEqual(result.warnings, ['prod: Draft: BCP080', 'dev: Draft: BCP080'])
})

test('polls Terraform export for native HCL and surfaces skipped resources', async () => {
  const id = resourceId('prod')
  const config = 'resource "azapi_resource" "example" {}\n'
  let polls = 0
  const result = await run([id], 'Terraform', async (url, init) => {
    if (init.method === 'POST') {
      assert.match(url, /\/providers\/Microsoft\.AzureTerraform\/exportTerraform\?/)
      assert.deepEqual(JSON.parse(init.body).resourceIds, [id])
      assert.equal(JSON.parse(init.body).maskSensitive, true)
      return new Response(null, { status: 202, headers: { 'Azure-AsyncOperation': `/subscriptions/${subscription}/operationStatuses/example`, 'Retry-After': '0' } })
    }
    polls++
    return polls === 1
      ? Response.json({ status: 'InProgress' }, { headers: { 'Retry-After': '0' } })
      : Response.json({ status: 'Succeeded', properties: { configuration: config, skippedResources: [id] } })
  })
  assert.equal(polls, 2)
  assert.equal(result.filename, 'test-export.tf')
  assert.equal(await result.blob.text(), config)
  assert.match(result.warnings.join(' '), /skipped 1 resource/)
})

test('rejects unexpected polling hosts, inaccessible selections and denied sessions', async () => {
  let calls = 0
  const ids = [resourceId('prod')]
  await assert.rejects(exportArmTemplates('token', subscription, ids, {
    request: async () => {
      calls++
      return new Response(null, { status: 202, headers: { Location: 'https://untrusted.example/azure' } })
    },
  }), /unexpected export status endpoint/)
  assert.equal(calls, 1)
  await assert.rejects(exportArmTemplates('token', subscription, [`/subscriptions/${subscription}/providers/example`], {
    request: () => assert.fail('Out-of-scope selections must not be sent to Azure'),
  }), /resource group/)
  await assert.rejects(run(ids, 'ARM JSON', async () => new Response(null, { status: 401 })), AzureSignInRequiredError)
  await assert.rejects(run(ids, 'Terraform', async () => Response.json({ error: { code: 'MissingSubscriptionRegistration' } }, { status: 409 })), /registered/)
})
