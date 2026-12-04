// Bun's bundler turns these imports into URLs; Vite's client types used to declare them.
declare module '*.css'
declare module '*.svg' {
  const url: string
  export default url
}
