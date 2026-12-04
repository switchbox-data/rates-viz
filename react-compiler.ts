import { transformAsync } from '@babel/core'
import type { BunPlugin } from 'bun'

// Bun's bundler has no Babel step, so run React Compiler over the components here.
// Babel only parses and re-prints; Bun still does the TypeScript and JSX transform after.
const reactCompiler: BunPlugin = {
  name: 'react-compiler',
  setup(build) {
    build.onLoad({ filter: /\/src\/.*\.tsx$/ }, async ({ path }) => {
      const result = await transformAsync(await Bun.file(path).text(), {
        filename: path,
        babelrc: false,
        configFile: false,
        parserOpts: { plugins: ['jsx', 'typescript'] },
        plugins: ['babel-plugin-react-compiler'],
      })
      if (!result?.code) throw new Error(`React Compiler produced no output for ${path}`)
      return { contents: result.code, loader: 'tsx' }
    })
  },
}

export default reactCompiler
