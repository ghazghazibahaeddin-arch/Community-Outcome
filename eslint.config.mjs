import { defineConfig } from "eslint/config";
import next from "eslint-config-next";

export default defineConfig([
  {
    ignores: ["worker-configuration.d.ts", ".next/**", ".next-prod/**", ".next-test/**", ".open-next/**", ".wrangler/**", "data/**"]
  },
  {
    extends: [...next],
  }
]);
