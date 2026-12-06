import { defineConfig, globalIgnores } from "eslint/config";
import nextVitals from "eslint-config-next/core-web-vitals";
import nextTs from "eslint-config-next/typescript";

const eslintConfig = defineConfig([
  ...nextVitals,
  ...nextTs,
  // Override default ignores of eslint-config-next.
  globalIgnores([
    // Default ignores of eslint-config-next:
    ".next/**",
    "out/**",
    "build/**",
    "next-env.d.ts",
    // Vendored agent-skill tooling — not project code.
    ".agents/**",
    // Tauri desktop build artifacts — not project code.
    "src-tauri/target/**",
    "src-tauri/gen/**",
    // Test coverage report — generated, not project code.
    "coverage/**",
  ]),
  {
    // The search overlay's "filter results" button needs a full page load.
    // A static export has no RSC payload for a query-string route, so
    // router.push hangs on the loading boundary instead of opening the
    // filter page — the rule's suggested fix would break the button.
    files: ["src/components/nav/search-overlay.tsx"],
    rules: {
      "@next/next/no-location-assign-relative-destination": "off",
    },
  },
]);

export default eslintConfig;
