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
        wgBgIdb: "readonly",
        wgBgValidate: "readonly",
        wgSvgSanitize: "readonly",
        wgSurfaceGuard: "readonly",
        wgStorageMigrate: "readonly",
        importScripts: "readonly",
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
      "src/settings-modal.js",
      "src/background.js",
      "src/bg-idb.js",
      "src/bg-validate.js",
      "src/svg-sanitize.js",
      "popup/popup.js",
      "popup/i18n.js",
      "upload/upload.js",
      "src/surface-guard.js",
      "src/storage-migrate.js",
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