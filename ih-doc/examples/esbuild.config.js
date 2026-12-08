import * as esbuild from 'esbuild';
import ihEARP from '@inebhedj/ih-earp';
/* other codes */

await esbuild.build({
  entryPoints: ['src/main.js'],
  outdir: 'dist',
  /* other esbuild options... */
  plugins: [
    ihEARP({
      htmlFiles: ['src/index.html'],
      assetPaths: ['./src/assets'],
      exceptHTML: ['ignore-this.html'],
      exceptAssets: ['ignore-this.png'],
      mapExtensions: ['.css', '.js'],
      verbose: true
    })
    /* other plugins... */
  ]
  /* other configuration settings... */
});
