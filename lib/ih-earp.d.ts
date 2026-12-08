import type { Plugin } from 'esbuild';

interface IhEarpOptions {
  htmlFiles: string | string[];
  assetPaths?: string | string[];
  exceptHTML?: string | string[];
  exceptAssets?: string | string[];
  mapExtensions?: string | string[];
  verbose?: boolean;
}

declare function ihEARP(options: IhEarpOptions): Plugin;

declare namespace ihEARP {
  export type { IhEarpOptions };
  export { ihEARP };
}

export = ihEARP;
