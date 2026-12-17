import { rename } from "node:fs/promises";
import { setTimeout as delay } from "node:timers/promises";

// On Windows a concurrent reader or indexer can briefly deny replacement.
// Keep the old record intact until the atomic rename succeeds.
export async function publishJobFile(temp: string, file: string) {
  for (let attempt = 0; ; attempt++) {
    try {
      await rename(temp, file);
      return;
    } catch (error) {
      const code = (error as NodeJS.ErrnoException).code;
      if (process.platform !== "win32" || attempt >= 5 ||
          (code !== "EPERM" && code !== "EBUSY" && code !== "EACCES"))
        throw error;
      await delay(10 * 2 ** attempt);
    }
  }
}
