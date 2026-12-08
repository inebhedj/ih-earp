import type { Plugin } from 'esbuild';
import type { IhEarpOptions } from './ih-earp.js';

export type { IhEarpOptions };
export declare function ihEARP(options: IhEarpOptions): Plugin;
export default ihEARP;
