// Module resolve hook for the offline check scripts: maps the app's "@/..."
// path alias onto src/ so plain Node can import app modules directly.
import { existsSync } from 'node:fs'
import path from 'node:path'
import { fileURLToPath, pathToFileURL } from 'node:url'

const SRC = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '../src')

export async function resolve(specifier, context, nextResolve) {
  if (specifier.startsWith('@/')) {
    const rel = specifier.slice(2)
    for (const candidate of [`${rel}.ts`, `${rel}.tsx`, `${rel}/index.ts`, `${rel}/index.tsx`, rel]) {
      const full = path.join(SRC, candidate)
      if (existsSync(full)) {
        return { shortCircuit: true, url: pathToFileURL(full).href }
      }
    }
  }
  return nextResolve(specifier, context)
}
