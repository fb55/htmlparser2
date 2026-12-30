import { defineConfig } from "oxfmt";

export default defineConfig({
    printWidth: 80,
    tabWidth: 4,
    sortImports: true,
    sortPackageJson: true,
    ignorePatterns: ["src/__fixtures__/Documents/"],
});
