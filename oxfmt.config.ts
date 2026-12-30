import { defineConfig } from "oxfmt";

// oxlint-disable-next-line import/no-default-export -- Oxfmt reads the default export.
export default defineConfig({
    printWidth: 80,
    tabWidth: 4,
    sortImports: true,
    sortPackageJson: true,
    ignorePatterns: ["src/__fixtures__/Documents/"],
});
