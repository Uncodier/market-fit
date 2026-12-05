const fs = require('node:fs/promises')
const os = require('node:os')
const path = require('node:path')
const { webpack } = require('next/dist/compiled/webpack/webpack')

// Bundle only the React harness (not the Next app); don't read any .env or auth state.
module.exports = async function bundle() {
  const out = await fs.mkdtemp(path.join(os.tmpdir(), 'assistant-reload-'))
  const providers = path.join(__dirname, 'providers.js')
  const compiler = webpack({
    mode: 'development', devtool: false, target: 'web',
    entry: path.join(__dirname, 'view.jsx'), output: { path: out, filename: 'fixture.js' },
    module: { parser: { javascript: { dynamicImportMode: 'eager' } }, rules: [
      { test: /\.(tsx?|jsx)$/, exclude: /node_modules/, use: path.join(__dirname, 'transpile.cjs') },
    ] },
    resolve: { extensions: ['.ts', '.tsx', '.js', '.jsx'], alias: {
      '@/lib/supabase/client$': providers, '@/app/context/SiteContext$': providers,
      '@/app/components/ui/use-toast$': providers, '@': path.resolve(__dirname, '../../..'),
      'next/headers$': false, // Unreachable server-only branch of api-client-service.
    } },
    plugins: [new webpack.DefinePlugin({ 'process.env.NEXT_PUBLIC_API_SERVER_URL': '""', 'process.env.API_SERVER_URL': '""' })],
  })
  try {
    await new Promise((resolve, reject) => compiler.run((err, stats) => {
      if (err || stats.hasErrors()) reject(err ?? Error(stats.toString({ all: false, errors: true })))
      else resolve()
    }))
    return await fs.readFile(path.join(out, 'fixture.js'))
  } finally {
    await new Promise(resolve => compiler.close(resolve))
    await fs.rm(out, { recursive: true, force: true })
  }
}