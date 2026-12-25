/**
 * Electron 45 no longer downloads its binary during `npm install`; it does it
 * the first time something asks for it. electron-vite can ask too late and stop
 * with "Electron uninstall". This makes sure the binary is there, so a fresh
 * `npm install && npm run dev` just works. Runs after install and before dev.
 */
const fs = require('node:fs')
const path = require('node:path')

if (process.env.ELECTRON_SKIP_BINARY_DOWNLOAD === '1') {
  console.log('ELECTRON_SKIP_BINARY_DOWNLOAD=1, not downloading Electron')
  process.exit(0)
}

try {
  const exe = require('electron') // downloads the binary if it's missing
  if (typeof exe !== 'string' || !fs.existsSync(exe)) throw new Error(`not found at ${exe}`)
  console.log(`Electron is ready (${path.relative(process.cwd(), exe)})`)
} catch (e) {
  console.error('\nElectron could not be downloaded:', e && e.message ? e.message : e)
  console.error(
    'Check your internet connection, then run:  rm -rf node_modules/electron && npm install\n'
  )
  // Don't fail `npm install` itself (CI without network still installs); `npm run dev` fails instead.
  process.exit(process.env.npm_lifecycle_event === 'postinstall' ? 0 : 1)
}
