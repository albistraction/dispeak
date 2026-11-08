import { defineConfig, globalIgnores } from "eslint/config";
import eslint from "@eslint/js";
import next from "@next/eslint-plugin-next";
import jsxA11y from "eslint-plugin-jsx-a11y";
import react from "eslint-plugin-react";
import reactHooks from "eslint-plugin-react-hooks";
import globals from "globals";
import tseslint from "typescript-eslint";

const eslintConfig = defineConfig([
  globalIgnores([
    ".next/**",
    "dist/**",
    "out/**",
    "build/**",
    "next-env.d.ts",
    // Worktrees paralelos de outros agentes (git worktree) — cada um tem seu
    // próprio checkout e não deve ser varrido pelo lint desta sessão.
    ".claude/worktrees/**",
  ]),
  eslint.configs.recommended,
  ...tseslint.configs.recommended,
  react.configs.flat.recommended,
  react.configs.flat["jsx-runtime"],
  reactHooks.configs.flat["recommended-latest"],
  jsxA11y.flatConfigs.recommended,
  next.configs["core-web-vitals"],
  {
    languageOptions: {
      globals: {
        ...globals.browser,
        ...globals.node,
        ...globals.serviceworker,
      },
    },
    settings: {
      react: {
        version: "detect",
      },
      // app/ui/field.tsx envolve <input>/<select>/<textarea> nativos —
      // sem isto o jsx-a11y não enxerga o controle dentro do <label>.
      "jsx-a11y": {
        components: {
          TextInput: "input",
          TextArea: "textarea",
          Select: "select",
        },
      },
    },
  },
]);

export default eslintConfig;
