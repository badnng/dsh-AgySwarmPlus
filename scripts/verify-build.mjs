#!/usr/bin/env node
/**
 * Delivery checks for dsh-agyswarmplus: built host/client artifacts, manifest
 * exports, display resources, bundle patch, and DSH compatibility when a DSH
 * installation is discoverable. Exits non-zero on any failed check.
 */
import { existsSync, readFileSync, statSync } from 'node:fs'
import { dirname, join, resolve } from 'node:path'
import { fileURLToPath, pathToFileURL } from 'node:url'

const root = resolve(dirname(fileURLToPath(import.meta.url)), '..')
const failures = []
const notes = []
const ok = (condition, message) => {
  if (!condition) failures.push(message)
}

const pkg = JSON.parse(readFileSync(join(root, 'package.json'), 'utf8'))
const exists = path => existsSync(join(root, path))

// --- manifest / bundle shape -------------------------------------------------
ok(pkg.name === 'dsh-agyswarmplus', 'package name must be dsh-agyswarmplus')
ok(typeof pkg.version === 'string' && pkg.version.length > 0, 'version missing')
ok(pkg.type === 'module', 'package must be ESM')
ok(typeof pkg.engines?.dsh === 'string' && /\^0\.[34]\./.test(pkg.engines.dsh), 'engines.dsh must declare a supported ^0.3.x/^0.4.x range')
ok(pkg.dsh?.bundle?.patch === './cordis.patch.yml', 'dsh.bundle.patch missing')
ok(pkg.dsh?.client?.platform === 'web', 'dsh.client.platform must be web')
ok(Array.isArray(pkg.dsh?.client?.inject), 'dsh.client.inject must be an array')
ok(pkg.exports?.['.'] !== undefined, 'exports["."] missing')
ok(pkg.exports?.['./client'] !== undefined, 'exports["./client"] missing')
ok(pkg.exports?.['./locale/*.json'] !== undefined, 'exports["./locale/*.json"] missing')
ok(pkg.exports?.['./icon'] !== undefined, 'exports["./icon"] missing')
const clientEntry = typeof pkg.exports?.['./client'] === 'string'
  ? pkg.exports['./client']
  : pkg.exports?.['./client']?.default
const hostEntry = typeof pkg.exports?.['.'] === 'string'
  ? pkg.exports['.']
  : pkg.exports?.['.']?.default
ok(typeof hostEntry === 'string' && exists(hostEntry), `host export missing: ${hostEntry}`)
ok(typeof clientEntry === 'string' && exists(clientEntry), `client export missing: ${clientEntry}`)
for (const file of ['cordis.patch.yml', 'icon.svg', 'locale/en.json', 'locale/zh.json', 'docs/DETAIL.md', 'docs/DETAIL.zh.md', 'docs/preview.svg', 'README.md', 'LICENSE']) {
  ok(exists(file), `required file missing: ${file}`)
}
const filesList = Array.isArray(pkg.files) ? pkg.files : []
for (const required of ['lib', 'cordis.patch.yml', 'locale/*.json', 'icon.svg', 'docs', 'README.md']) {
  ok(filesList.includes(required), `package files[] missing: ${required}`)
}

// --- built artifacts ---------------------------------------------------------
if (exists(hostEntry ?? '')) {
  const host = readFileSync(join(root, hostEntry), 'utf8')
  ok(/export\s*\{[^}]*\bapply\b/.test(host) || /export\s+function\s+apply\b/.test(host), 'host bundle does not export apply')
  ok(/export\s*\{[^}]*\bConfig\b/.test(host) || /export\s+const\s+Config\b/.test(host), 'host bundle does not export Config')
  ok(host.length < 2_000_000, 'host bundle unexpectedly large')
  ok(!host.includes('antigravity'), 'host bundle must not reference Antigravity')
}
if (exists(clientEntry ?? '')) {
  const client = readFileSync(join(root, clientEntry), 'utf8')
  ok(client.includes('__ModuleLoader__'), 'client bundle is not a DSH module-loader artifact')
  ok(client.includes('dsh-agyswarmplus'), 'client bundle id missing')
  ok(client.includes('swarm_start') || client.includes('swarm'), 'client bundle looks empty')
  ok(!/\bimport\s+[^('"]*from\s+['"]@deepseek-ai\//.test(client), 'client bundle has a runtime @deepseek-ai import; keep those type-only')
  ok(!client.includes('antigravity'), 'client bundle must not reference Antigravity')
  notes.push(`client: ${(client.length / 1024).toFixed(1)} KiB`)
} else {
  failures.push('client bundle missing; run pnpm run build')
}

// --- display metadata / icon -------------------------------------------------
for (const [locale, expected] of [['en', 'docs/DETAIL.md'], ['zh', 'docs/DETAIL.zh.md']]) {
  const file = join(root, 'locale', `${locale}.json`)
  if (existsSync(file)) {
    const data = JSON.parse(readFileSync(file, 'utf8'))
    ok(typeof data.meta?.title === 'string' && data.meta.title.length > 0, `${locale}.json meta.title missing`)
    ok(typeof data.meta?.description === 'string' && data.meta.description.length > 80, `${locale}.json meta.description too short`)
    ok(data.meta?.detail === expected, `${locale}.json meta.detail must be ${expected}`)
    if (typeof data.meta?.detail === 'string') {
      ok(exists(data.meta.detail), `${locale}.json detail missing: ${data.meta.detail}`)
      const detail = readFileSync(join(root, data.meta.detail), 'utf8').trim()
      const lines = detail.split(/\r?\n/).filter(line => line.trim() !== '')
      ok(lines.length === 1 && /^!\[[^\]]+\]\(preview\.svg\)$/.test(lines[0]), `${data.meta.detail} must contain exactly one preview image line`)
    }
  }
}
if (exists('icon.svg')) {
  const icon = readFileSync(join(root, 'icon.svg'), 'utf8')
  ok(icon.includes('<svg') && icon.includes('viewBox="0 0 36 36"'), 'icon.svg must be a 36x36 SVG')
  ok(statSync(join(root, 'icon.svg')).size < 256 * 1024, 'icon.svg exceeds 256 KiB')
  ok(!/<script|<foreignObject|<image/i.test(icon), 'icon.svg must be self-contained geometry')
}

// --- bundle patch -------------------------------------------------------------
if (exists('cordis.patch.yml')) {
  const patch = readFileSync(join(root, 'cordis.patch.yml'), 'utf8')
  ok(/id:\s*dsh-agyswarmplus\b/.test(patch), 'cordis.patch.yml must insert id dsh-agyswarmplus')
  ok(/name:\s*['"]?dsh-agyswarmplus['"]?/.test(patch), 'cordis.patch.yml must name dsh-agyswarmplus')
  ok(/dataDir:/.test(patch), 'cordis.patch.yml must expose dataDir')
}

for (const entry of [pkg.types, pkg.exports['./client'].types, 'lib/client.js.map']) {
  ok(typeof entry === 'string' && exists(entry), 'Missing release file: ' + entry)
}
for (const file of ['lib/index.js', 'lib/client.js', 'lib/client.js.map']) {
  if (!exists(file)) continue
  const data = readFileSync(join(root, file), 'utf8')
  ok(![root, root.replaceAll('\\', '/'), JSON.stringify(root).slice(1,-1)].some(path => data.includes(path)), file + ' exposes the build directory')
}

// --- optional DSH compatibility gate -----------------------------------------
const dshCandidates = [process.env.DSH_INSTALL_DIR].filter(Boolean)
let compatChecked = false
for (const candidate of dshCandidates) {
  const boot = join(candidate, 'node_modules', '@deepseek-ai', 'dsh-app-boot', 'lib', 'index.js')
  if (!existsSync(boot)) continue
  try {
    const mod = await import(pathToFileURL(boot).href)
    if (typeof mod.evaluatePluginCompatibility === 'function') {
      const result = mod.evaluatePluginCompatibility(pkg)
      ok(result === undefined, `evaluatePluginCompatibility rejected the manifest: ${JSON.stringify(result)}`)
      compatChecked = true
    }
  } catch (error) {
    notes.push(`compatibility check could not run: ${error instanceof Error ? error.message : String(error)}`)
  }
  break
}
if (!compatChecked) notes.push('DSH install not found; skipped evaluatePluginCompatibility')

if (notes.length > 0) for (const note of notes) console.log(`note: ${note}`)
if (failures.length > 0) {
  console.error(`verify-build: ${failures.length} check(s) failed:`)
  for (const failure of failures) console.error(`  - ${failure}`)
  process.exit(1)
}
console.log(`verify-build: OK (${pkg.name}@${pkg.version}, engines.dsh ${pkg.engines.dsh}${compatChecked ? ', compatibility accepted' : ''})`)
