/** A name as npm accepts it, and an exact version if there is one. */
const EXCEPTION: RegExp = /^((?:@[\w.~-]+\/)?[\w.~-]+)(?:@(\d+\.\d+\.\d+(?:[-+][\w.+-]+)?))?$/;

/** The "exceptions" option, which also keeps track of what was of use. */
export class Exceptions {
  private readonly _entries: { text: string; name: string; version: string | undefined }[];
  private readonly _used: Set<string> = new Set();

  public constructor(entries: string[]) {
    this._entries = entries.map((text) => {
      const [, name, version] = EXCEPTION.exec(text) ?? [];
      if (name === undefined) {
        throw new Error(
          `The "exceptions" option has "${text}". Use the name of a package, or its name and exact version, such as "raw-loader" or "raw-loader@0.5.1".`
        );
      }
      return { text, name, version };
    });
  }

  /** Without a version, as for a package that is not installed, only a name fits. */
  public has(name: string, version?: string): boolean {
    const fitting = this._entries.filter((entry) => entry.name === name && (entry.version === undefined || entry.version === version));
    for (const { text } of fitting) this._used.add(text);
    return fitting.length > 0;
  }

  /** The entries that `has` never found. */
  public get unused(): string[] {
    return this._entries.map(({ text }) => text).filter((text) => !this._used.has(text));
  }
}
