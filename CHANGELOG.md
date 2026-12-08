# Changelog

## 1.0.0

### Added

- Initial release of `@inebhedj/ih-earp` (IH Esbuild Assets Replicator Plugin), supporting esbuild `>=0.17.0 <0.29.0`.
- Copies the specified `htmlFiles` (using their common directory as output root) and assets referenced in them (`src`, `href`, `srcset`, `poster`, `og:image` / `twitter:image` meta tags, and quoted `src="..."` / `href="..."`) from `assetPaths` or next to the HTML file into the output directory.
- Supports `<base href>`, esbuild `publicPath`, query strings, fragments, percent-encoded and entity-encoded references, `../` above output, large-file streaming, and `.map` files via `mapExtensions`.
- Supports `outdir`, `outfile`, `write: false`, multiple `entryPoints`, `absWorkingDir`, `esbuild` watch mode (`ctx.watch()`), and `esbuild` serve mode (`ctx.serve()`).
- Never overwrites esbuild's own generated outputs and writes nothing on failed builds.
- Never copies `.env`, `.env.*`, `*.pem`, or `*.crt` files (case-insensitive by filename, logging a warning even when `verbose` is `false`).
- Supports both ESM `import` and CommonJS `require`, with TypeScript type declarations.
