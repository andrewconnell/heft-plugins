// The package has no types of its own, and those in @types bring a second
// webpack. This is the part that writeReport.ts uses.
declare module 'webpack-bundle-analyzer' {
  import type { Stats } from 'webpack';

  interface ICompiler {
    outputPath: string;
    outputFileSystem: object | null;
    getInfrastructureLogger(name: string): Record<'debug' | 'info' | 'warn' | 'error', (message: unknown) => void>;
    hooks: { done: { tapAsync(name: string, tap: (stats: Stats, callback: (error?: unknown) => void) => void): void } };
  }

  const analyzer: {
    BundleAnalyzerPlugin: new (options: { analyzerMode: 'static'; openAnalyzer: false; reportFilename: string }) => {
      apply(compiler: ICompiler): void;
    };
  };
  export default analyzer;
}
