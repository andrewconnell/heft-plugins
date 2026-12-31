import type { Compiler, Stats } from 'webpack';

/**
 * Writes the report of one webpack build to `file`, and returns what
 * webpack-bundle-analyzer had to say about it. It rejects when the file
 * cannot be written.
 */
export async function writeReport(stats: Stats, { outputPath, outputFileSystem }: Compiler, file: string): Promise<string[]> {
  // Loaded late, so that a build without a report does not pay for it.
  const { default: analyzer } = await import('webpack-bundle-analyzer');
  const messages: string[] = [];
  const note = (message: unknown): void => void messages.push(String(message).trim());
  const ignore = (): void => {};

  // It gets a stand-in for the compiler. With the real one, its errors
  // would go to webpack, which in watch mode leaves Heft waiting, and its
  // messages would not say which task they come from.
  let run: ((stats: Stats, callback: (error?: unknown) => void) => void) | undefined;
  new analyzer.BundleAnalyzerPlugin({
    // Both are needed: the defaults start a server and open a browser.
    analyzerMode: 'static',
    openAnalyzer: false,
    reportFilename: file
  }).apply({
    outputPath,
    outputFileSystem,
    getInfrastructureLogger: () => ({ debug: ignore, info: ignore, warn: note, error: note }),
    hooks: { done: { tapAsync: (_name, tap) => (run = tap) } }
  });
  await new Promise<void>((resolve, reject) => {
    if (!run) throw new Error('webpack-bundle-analyzer did not use the done hook');
    run(stats, (error) => (error ? reject(error) : resolve()));
  });
  return messages;
}
