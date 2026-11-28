// Apache-2.0; moss-image-community/moss-image-layout-editor @ a67b5af7cfcae93fe54675f570af3aa4cd0c7784
// Adaptation: extensionless relative imports for Electron/TypeScript. Original license in licenses/.
/** Error raised for the same cases as ValueError in compile_prompt.py. */
export class CompileError extends Error {
  constructor(message: string) {
    super(message);
    this.name = "CompileError";
  }
}

/** Python `str(['a', 'b'])` for sorted field names. */
export function formatPyList(items: readonly string[]): string {
  return `[${items.map((item) => `'${item}'`).join(", ")}]`;
}
