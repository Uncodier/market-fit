const fs = require('node:fs/promises')
const os = require('node:os')
const path = require('node:path')
const { webpack } = require('next/dist/compiled/webpack/webpack')

// Bundle only the test entry and its actual hooks, not the application or its config.
module.exports = async function historyBundle() {
  const out = await fs.mkdtemp(path.join(os.tmpdir(), 'robots-lazy-history-'))
  try {
    await new Promise((resolve, reject) => webpack({
      target: 'web', mode: 'development', cache: false, devtool: false,
      plugins: [new webpack.ProvidePlugin({ process: 'next/dist/compiled/process/browser' })],
      entry: path.join(__dirname, 'history-view.jsx'), output: { path: out, filename: 'fixture.js' },
      module: { rules: [{ test: /\.(tsx?|jsx)$/, exclude: /node_modules/,
        use: require.resolve('../assistant-reload-fixture/transpile.cjs') }] },
      resolve: { extensions: ['.ts', '.tsx', '.js', '.jsx'], alias: {
        '@/lib/supabase/client$': path.join(__dirname, 'history-client.js'),
        // Omit unrelated branch/feedback actions (and their auth/router providers).
        './InstanceNodeChildren$': path.join(__dirname, 'read-only-actions.js'),
        './InstanceLogCopyFeedbackBar$': path.join(__dirname, 'read-only-actions.js'),
        './components/ZipViewer$': false, // Unused archive preview, pulls in the Monaco editor.
        '@': path.resolve(__dirname, '../../..'),
      } },
    }, (err, stats) => {
      if (err || stats.hasErrors()) reject(err ?? Error(stats.toString({ all: false, errors: true })))
      else resolve()
    }))
    return await fs.readFile(path.join(out, 'fixture.js'))
  } finally { await fs.rm(out, { recursive: true, force: true }) }
}