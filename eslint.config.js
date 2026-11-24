import js from "@eslint/js";
import globals from "globals";

export default [
  js.configs.recommended,
  {
    files: ["**/*.js", "**/*.mjs"],
    languageOptions: {
      ecmaVersion: 2022,
      sourceType: "module",
      globals: {
        ...globals.browser,
        ...globals.node,
        chrome: "readonly",
        browser: "readonly",
        wgExt: "readonly",
        wgSettings: "readonly",
      },
    },
    rules: {
      "no-unused-vars": ["error", { argsIgnorePattern: "^_" }],
    },
  },
  {
    files: [
      "src/content.js",
      "src/content-start.js",
      "src/ext.js",
      "src/settings.js",
      "popup/popup.js",
    ],
    languageOptions: {
      sourceType: "script",
    },
  },
  {
    files: ["test/**/*.js"],
    languageOptions: {
      sourceType: "commonjs",
    },
  },
  {
    ignores: ["node_modules/**"],
  },
];