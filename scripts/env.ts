import { config } from "dotenv";
import { existsSync } from "node:fs";

// Scripts and the worker run outside Next, so they load .env themselves.
for (const file of [".env.local", ".env"]) {
  if (existsSync(file)) config({ path: file, override: false, quiet: true });
}
