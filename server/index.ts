import { access } from 'node:fs/promises'
import { fileURLToPath } from 'node:url'
import express from 'express'
import { createBicepApp } from './bicep.ts'

const dist = fileURLToPath(new URL('../dist', import.meta.url))
try {
  await access(fileURLToPath(new URL('../dist/index.html', import.meta.url)))
} catch (error) {
  throw new Error('Build AzMergy with npm run build before starting the server.', { cause: error })
}

const app = express()
app.disable('x-powered-by')
app.use('/api/bicep', createBicepApp())
app.use(express.static(dist))
const port = Number(process.env.PORT ?? '5173')
app.listen(port, 'localhost', () => console.log(`AzMergy is listening at http://localhost:${port}`))
