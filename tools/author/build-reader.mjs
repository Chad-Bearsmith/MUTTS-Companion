import { build } from 'esbuild';
import { fileURLToPath } from 'node:url';
import { mkdir, copyFile, writeFile, readFile } from 'node:fs/promises';

const data = fileURLToPath(new URL('../../packages/data', import.meta.url));
const output = new URL('./generated/', import.meta.url);
const result = await build({
  entryPoints: [fileURLToPath(new URL('./reader.tsx', import.meta.url))],
  bundle: true, minify: true, jsx: 'automatic', format: 'iife',
  define: { 'process.env.NODE_ENV': '"production"' },
  outfile: 'reader.js', write: false,
  plugins: [{
    name: 'private-rulebook',
    setup(builder) {
      // Substitute just the release input. The reader and catalog code are the same as on Pages.
      builder.onResolve({ filter: /^\.\/releases\/srd\.json$/ }, args =>
        args.resolveDir === data ? { path: 'release', namespace: 'draft' } : undefined);
      builder.onLoad({ filter: /.*/, namespace: 'draft' }, () => ({
        contents: 'export default window.draftRelease', loader: 'js',
      }));
    },
  }],
});
await mkdir(output, { recursive: true });
for (const file of result.outputFiles) {
  const filename = file.path.endsWith('.css') ? 'reader.css.txt' : 'reader.js.txt';
  await writeFile(new URL(filename, output), file.contents);
}

await copyFile(new URL('../../apps/companion/src/app/desktop-layout.css', import.meta.url), new URL('desktop-layout.css.txt', output));


// Build the private Editor with the same changelog generator used by the public reader.
const editor = await build({
  stdin: {contents: await readFile(new URL('./author.js.txt', import.meta.url), 'utf8'),
    resolveDir: fileURLToPath(new URL('./', import.meta.url))},
  bundle: true, minify: true, format: 'esm', write: false,
});
await writeFile(new URL('author.js.txt', output), editor.outputFiles[0].contents);
