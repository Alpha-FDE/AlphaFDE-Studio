// ESLint flat config — bug-focused rules only, no formatting opinions.
// The project ships zero production dependencies; everything here is a devDependency.
import js from "@eslint/js";
import tseslint from "typescript-eslint";

export default tseslint.config(
  {
    ignores: [
      "node_modules/**",
      "dist/**",
      // Generated or vendored browser bundles, served verbatim.
      "alpha_db.js",
      "static_db.js",
      "data.json",
      "static_db.json"
    ]
  },
  js.configs.recommended,
  ...tseslint.configs.recommended,
  {
    files: ["**/*.ts"],
    languageOptions: {
      ecmaVersion: 2022,
      sourceType: "module"
    },
    rules: {
      // The HTTP and SQLite layers deliberately use `any` for row payloads.
      "@typescript-eslint/no-explicit-any": "off",
      // TypeScript already checks globals and types; no-undef misfires on them.
      "no-undef": "off",
      "@typescript-eslint/no-unused-vars": [
        "error",
        { argsIgnorePattern: "^_", caughtErrors: "none", varsIgnorePattern: "^_" }
      ],
      // `catch {}` is used on purpose for optional migrations and JSON columns.
      "no-empty": ["error", { allowEmptyCatch: true }],
      eqeqeq: ["error", "smart"],
      "no-var": "error",
      "prefer-const": "error",
      "no-throw-literal": "error"
    }
  },
  {
    files: ["scripts/**/*.mjs"],
    languageOptions: {
      ecmaVersion: 2022,
      sourceType: "module",
      globals: { console: "readonly", process: "readonly" }
    },
    rules: {
      "no-console": "off"
    }
  }
);
