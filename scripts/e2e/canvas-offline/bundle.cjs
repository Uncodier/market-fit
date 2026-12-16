const fs = require('node:fs/promises')
const path = require('node:path')
const { webpack } = require('next/dist/compiled/webpack/webpack')
const postcss = require('postcss')
const tailwind = require('tailwindcss')
const autoprefixer = require('autoprefixer')
const root = path.resolve(__dirname, '../../..')

// Transpile just this test entry in a private temp directory. No next.config,
// dotenv, Next server/build, remote fonts, package installation or disk cache.
async function components() {
  const out = await fs.mkdtemp('/tmp/canvas-test-bundle-')
  const shell = path.join(__dirname, 'shell.js')
  const compiler = webpack({
    context: root, mode: 'none', devtool: false, cache: false, target: 'web',
    optimization: { nodeEnv: 'production', minimize: false }, performance: false,
    // next/link expects the browser process shim. Never inject host process.env.
    plugins: [new webpack.ProvidePlugin({ process: require.resolve('next/dist/compiled/process') })],
    entry: path.join(__dirname, 'host.jsx'), output: { path: out, filename: 'fixture.js', cssFilename: 'modules.css' },
    experiments: { css: true },
    module: { parser: { javascript: { dynamicImportMode: 'eager' } }, rules: [
      { test: /\.module\.css$/, type: 'css/module', parser: { namedExports: false } },
      { test: /\.(tsx?|jsx)$/, exclude: /node_modules/, use: require.resolve('../assistant-reload-fixture/transpile.cjs') },
    ] },
    resolve: { extensions: ['.ts', '.tsx', '.js', '.jsx', '.json'], alias: {
      'next/navigation$': shell, 'next/headers$': false, '@/lib/supabase/client$': shell,
      './SiteContext$': shell, '@/app/context/SiteContext$': shell, '@': root,
    } },
  })
  try {
    await new Promise((ok, fail) => compiler.run((err, stats) => {
      if (err || stats.hasErrors() || stats.hasWarnings()) fail(err || Error(stats.toString({all: false, errors: true, warnings: true})))
      else ok()
    }))
    return { js: await fs.readFile(path.join(out, 'fixture.js')), modules: await fs.readFile(path.join(out, 'modules.css')) }
  } finally {
    await new Promise(ok => compiler.close(ok)); await fs.rm(out, {recursive: true, force: true})
  }
}

async function styles() {
  const layout = await fs.readFile(path.join(root, 'app/layout.tsx'), 'utf8')
  const globals = [...layout.matchAll(/^import ["'](\.\/[^"']+\.css)["']/gm)].filter(m => !m[1].endsWith('.module.css')).map(m => path.join(root, 'app', m[1]))
  const css = (await Promise.all(globals.map(p => fs.readFile(p, 'utf8')))).join('\n')
  const config = require(path.join(root, 'tailwind.config.js'))
  // Same tokens, utilities, plugins, global cascade and component CSS modules;
  // limit candidate detection to this surface rather than scanning the entire app.
  const content = ['app/canvas', 'app/components/canvas', 'app/components/screen-assistant', 'app/components/simple-messages-view', 'app/components/ui'].map(dir => path.join(root, dir, '**/*.{ts,tsx}'))
  content.push(...['app/components/navigation/topbar-primary-actions.tsx', 'app/components/navigation/canvas-breadcrumb.tsx', 'app/components/view-selector.tsx', 'app/robots/EmbeddedRobotsApp.tsx'].map(file => path.join(root, file)))
  const result = await postcss([tailwind({...config, content}), autoprefixer()]).process(css, {from: globals[0]})
  return result.css
}

module.exports = async () => {
  const [entry, css] = await Promise.all([components(), styles()]); return {...entry, css}
}
