// Syntax-check every supabase/functions/*/index.ts with esbuild.
// Run locally and in CI so broken edge functions cannot be merged.
import { transform } from 'esbuild'
import { readFileSync, readdirSync } from 'node:fs'
import { join } from 'node:path'

const functionsDir = join(process.cwd(), 'supabase', 'functions')
let failed = 0

for (const entry of readdirSync(functionsDir, { withFileTypes: true })) {
  if (!entry.isDirectory() || entry.name.startsWith('.') || entry.name === '_shared') continue
  const file = join(functionsDir, entry.name, 'index.ts')
  try {
    const source = readFileSync(file, 'utf8')
    await transform(source, { loader: 'ts' })
    console.log(`OK   ${entry.name}`)
  } catch (error) {
    failed += 1
    console.error(`FAIL ${entry.name}: ${String(error).split('\n')[0]}`)
  }
}

process.exit(failed === 0 ? 0 : 1)
