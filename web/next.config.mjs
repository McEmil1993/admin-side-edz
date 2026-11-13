import { dirname, resolve } from "node:path";
import { fileURLToPath } from "node:url";
export default {
  poweredByHeader: false,
  outputFileTracingRoot: resolve(dirname(fileURLToPath(import.meta.url)), ".."),
  async redirects() {
    return [{ source: "/", destination: "/admin", permanent: false }];
  },
};
