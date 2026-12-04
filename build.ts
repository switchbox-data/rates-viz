import reactCompiler from './react-compiler.ts'

await Bun.$`rm -rf dist`

const result = await Bun.build({
  entrypoints: ['./index.html'],
  outdir: './dist',
  publicPath: './', // served from a subpath on GitHub Pages
  minify: true,
  define: { 'process.env.NODE_ENV': '"production"' },
  plugins: [reactCompiler],
})

if (!result.success) {
  for (const log of result.logs) console.error(log)
  process.exit(1)
}
for (const output of result.outputs) console.log(output.path.replace(`${process.cwd()}/`, ''), `${(output.size / 1024).toFixed(1)} kB`)
