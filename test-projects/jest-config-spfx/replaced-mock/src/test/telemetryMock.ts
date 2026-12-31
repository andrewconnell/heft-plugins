export const names: string[] = [];

/** Keeps the names that SPFx logs. */
export class _QosMonitor {
  public constructor(name: string) {
    names.push(name);
  }
}
