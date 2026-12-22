import { defineConfig } from "oxlint";
import solidV2 from "eslint-plugin-solid/configs/v2";

export default defineConfig({
  jsPlugins: ["eslint-plugin-solid"],
  ignorePatterns: ["**/*.gen.*", "dist"],
  settings: solidV2.settings,
  rules: solidV2.rules,
  overrides: [
    {
      // Document inlines the repo's own stylesheet and pre-paint theme script;
      // both are trusted local sources, never user input.
      files: ["src/Document.tsx"],
      rules: { "solid/no-innerhtml": "off" },
    },
  ],
});
