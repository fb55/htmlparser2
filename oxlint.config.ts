import { builtinModules } from "node:module";

import { defineConfig } from "oxlint";

import manifest from "./package.json" with { type: "json" };

const dependencyGroups: {
    dependencies?: Record<string, string>;
    devDependencies?: Record<string, string>;
    optionalDependencies?: Record<string, string>;
    peerDependencies?: Record<string, string>;
} = manifest;
const publishedImports = [
    "**",
    "!./**",
    "!../**",
    ...[
        manifest.name,
        ...Object.keys({
            ...dependencyGroups.dependencies,
            ...dependencyGroups.optionalDependencies,
            ...dependencyGroups.peerDependencies,
        }),
    ].map((name) => `!${name}{,/**}`),
];
const toolingImports = [
    ...publishedImports,
    "!node:*{,/**}",
    ...[
        ...builtinModules,
        ...Object.keys(dependencyGroups.devDependencies ?? {}),
    ].map((name) => `!${name}{,/**}`),
];

/**
 * Rules turned off (each group says why they do not fit this code).
 *
 * @param rules - The names of the rules.
 * @returns The rules, each turned off.
 */
function off(...rules: string[]): Record<string, "off"> {
    return Object.fromEntries(rules.map((rule) => [rule, "off"]));
}

export default defineConfig({
    plugins: [
        "eslint",
        "typescript",
        "unicorn",
        "oxc",
        "import",
        "jsdoc",
        "node",
        "promise",
        "vitest",
    ],
    // Enable these categories broadly and opt in to restriction rules individually.
    categories: {
        correctness: "error",
        suspicious: "error",
        pedantic: "error",
        perf: "error",
        style: "error",
    },
    options: { typeAware: true, reportUnusedDisableDirectives: "error" },
    rules: {
        "no-restricted-imports": [
            "error",
            {
                patterns: [
                    {
                        group: toolingImports,
                        message:
                            "Declare tooling dependencies in package.json before importing them.",
                    },
                ],
            },
        ],
        curly: ["error", "multi-line"],
        eqeqeq: ["error", "smart"],
        "one-var": ["error", "never"],
        "func-style": ["error", "declaration", { allowTypeAnnotation: true }],
        // In a module, a function declared in a block is scoped to that block.
        "no-inner-declarations": [
            "error",
            "functions",
            { blockScopedFunctions: "allow" },
        ],
        "prefer-arrow-callback": ["error", { allowNamedFunctions: true }],
        "prefer-destructuring": ["error", { object: true, array: false }],
        "capitalized-comments": [
            "error",
            "always",
            // (Lines continuing a comment continue its sentence.)
            { ignorePattern: "oxfmt-ignore", ignoreConsecutiveComments: true },
        ],
        yoda: ["error", "never"],
        "no-unused-vars": [
            "error",
            { argsIgnorePattern: "^_", varsIgnorePattern: "^_" },
        ],
        // `_write` and `_final` are Node.js stream methods.
        "no-underscore-dangle": [
            "error",
            { allow: ["_write", "_final", "_parser", "_decoder"] },
        ],
        // Files are named after the class they export.
        "unicorn/filename-case": [
            "error",
            { cases: { camelCase: true, pascalCase: true } },
        ],
        "unicorn/numeric-separators-style": [
            "error",
            { hexadecimal: { onlyIfContainsSeparator: true } },
        ],
        "typescript/explicit-member-accessibility": [
            "error",
            { accessibility: "no-public" },
        ],
        "typescript/no-confusing-void-expression": [
            "error",
            { ignoreArrowShorthand: true },
        ],
        "typescript/no-unnecessary-condition": [
            "error",
            { allowConstantLoopConditions: "only-allowed-literals" },
        ],
        "typescript/switch-exhaustiveness-check": [
            "error",
            { considerDefaultExhaustiveForUnions: true },
        ],
        "vitest/consistent-test-filename": [
            "error",
            { pattern: String.raw`\.spec\.ts$` },
        ],
        "vitest/consistent-test-it": ["error", { fn: "it" }],

        // Opt in to individual restriction rules.
        "no-alert": "error",
        "no-console": "error",
        "no-div-regex": "error",
        "no-empty": "error",
        "no-empty-function": "error",
        "no-implicit-globals": "error",
        "no-proto": "error",
        "no-regex-spaces": "error",
        "no-restricted-globals": "error",
        "no-restricted-properties": "error",
        "no-sequences": "error",
        "no-use-before-define": ["error", { functions: false }],
        "no-var": "error",
        "no-void": "error",
        "unicode-bom": "error",
        "import/extensions": "error",
        "import/no-amd": "error",
        "import/no-commonjs": "error",
        "import/no-cycle": "error",
        "import/no-dynamic-require": "error",
        "import/no-webpack-loader-syntax": "error",
        "import/unambiguous": "error",
        "jsdoc/check-access": "error",
        "jsdoc/empty-tags": "error",
        "node/handle-callback-err": "error",
        "node/no-new-require": "error",
        "node/no-path-concat": "error",
        "node/no-process-env": "error",
        "oxc/bad-bitwise-operator": "error",
        "oxc/no-barrel-file": "error",
        "promise/catch-or-return": "error",
        "promise/spec-only": "error",
        "typescript/explicit-module-boundary-types": "error",
        "typescript/no-dynamic-delete": "error",
        "typescript/no-empty-object-type": "error",
        "typescript/no-explicit-any": "error",
        "typescript/no-import-type-side-effects": "error",
        "typescript/no-invalid-void-type": "error",
        "typescript/no-namespace": "error",
        "typescript/no-non-null-assertion": "error",
        "typescript/no-require-imports": "error",
        "typescript/no-restricted-types": "error",
        "typescript/no-var-requires": "error",
        "typescript/prefer-literal-enum-member": "error",
        "typescript/prefer-optional-chain": "error",
        "typescript/use-unknown-in-catch-callback-variable": "error",
        "unicorn/import-style": "error",
        "unicorn/no-abusive-eslint-disable": "error",
        "unicorn/no-anonymous-default-export": "error",
        "unicorn/no-array-for-each": "error",
        "unicorn/no-array-reduce": ["error", { allowSimpleOperations: true }],
        "unicorn/no-document-cookie": "error",
        "unicorn/no-length-as-slice-end": "error",
        "unicorn/no-magic-array-flat-depth": "error",
        "unicorn/no-process-exit": "error",
        "unicorn/no-useless-iterator-to-array": "error",
        "unicorn/prefer-modern-math-apis": "error",
        "unicorn/prefer-module": "error",
        "unicorn/prefer-node-protocol": "error",
        "unicorn/prefer-number-properties": "error",

        // Numbers, such as code units and offsets, are intentional literals.
        ...off("no-magic-numbers", "id-length"),
        // Handlers receive `null` where a value is missing.
        ...off("unicorn/no-null"),
        // Some regexes match UTF-16 code units.
        ...off("require-unicode-regexp"),
        // Modern syntax is fine.
        ...off(
            "no-ternary",
            "no-nested-ternary",
            "unicorn/no-nested-ternary",
            "promise/avoid-new",
            "import/no-nodejs-modules",
        ),
        // Sizes, and orders that do not follow the code's structure.
        ...off(
            "max-statements",
            "max-lines",
            "max-lines-per-function",
            "sort-keys",
            "no-inline-comments",
            "init-declarations",
        ),
        // Title capitalization and test padding do not affect assertions.
        ...off(
            "vitest/prefer-lowercase-title",
            "vitest/padding-around-test-blocks",
            "vitest/padding-around-all",
            "vitest/padding-around-expect-groups",
        ),
        // Oxfmt orders imports. Leave export order and module structure to each file.
        ...off(
            "sort-imports",
            "import/consistent-type-specifier-style",
            "import/no-named-export",
            "import/prefer-default-export",
            "import/group-exports",
            "import/exports-last",
        ),
        // The formatter writes hex digits in lowercase.
        ...off("unicorn/number-literal-case"),
        // TypeScript declares types for parameters and returns.
        ...off("jsdoc/require-param-type", "jsdoc/require-returns-type"),
        // Keep existing parameter types.
        ...off("typescript/prefer-readonly-parameter-types"),
        // Keep Vitest's explicit imports and direct assertions.
        ...off(
            "vitest/prefer-expect-assertions",
            "vitest/no-importing-vitest-globals",
            "vitest/prefer-describe-function-title",
        ),
        // Existing suites use structural and truthiness assertions.
        ...off(
            "vitest/prefer-strict-equal",
            "vitest/max-expects",
            "vitest/prefer-to-be-truthy",
        ),
        // Not yet applied to this code: each needs its own change to it.
        ...off(
            "import/first",
            "jsdoc/require-hyphen-before-param-description",
            "jsdoc/require-returns",
            "typescript/consistent-indexed-object-style",
            "typescript/method-signature-style",
            "typescript/no-deprecated",
            "typescript/no-duplicate-type-constituents",
            "typescript/parameter-properties",
            "typescript/restrict-plus-operands",
            "typescript/strict-boolean-expressions",
            "unicorn/prefer-at",
            "unicorn/prefer-string-slice",
        ),
    },
    overrides: [
        {
            // The published parser also runs in browsers.
            files: ["src/**/*.ts"],
            excludeFiles: ["**/*.spec.ts", "src/__fixtures__/**"],
            rules: {
                "import/no-nodejs-modules": "error",
                "no-restricted-imports": [
                    "error",
                    {
                        patterns: [
                            {
                                group: publishedImports,
                                message:
                                    "Published source may only import runtime dependencies.",
                            },
                        ],
                    },
                ],
            },
        },
        {
            // The Node.js stream wraps the parser for `node:stream`.
            files: ["src/WritableStream.ts"],
            rules: {
                "import/no-nodejs-modules": "off",
                "no-restricted-imports": "off",
                "promise/prefer-await-to-callbacks": "off",
            },
        },
        {
            // `createDocumentStream` reports the document to a callback.
            files: ["src/index.ts"],
            rules: { "promise/prefer-await-to-callbacks": "off" },
        },
        {
            files: ["src/Parser.ts"],
            rules: {
                // `popElement` shortens the stack that the loop tests.
                "no-unmodified-loop-condition": "off",
            },
        },
        {
            files: ["src/Parser.ts", "src/Tokenizer.ts"],
            rules: {
                // States and quote types are numbered in order; their values do not matter.
                "typescript/prefer-enum-initializers": "off",
                // `CharCodes` names code units, which the tokenizer compares with the ones it reads.
                "typescript/no-unsafe-enum-comparison": "off",
                // The tokenizer reads UTF-16 code units, one at a time.
                "unicorn/prefer-code-point": "off",
            },
        },
        {
            files: ["**/*.spec.ts", "src/__fixtures__/**"],
            rules: {
                // Not yet applied to the tests: each needs its own change to them.
                ...off(
                    "func-style",
                    "no-empty-function",
                    "import/no-namespace",
                    "node/callback-return",
                    "promise/prefer-await-to-callbacks",
                    "typescript/consistent-return",
                    "typescript/no-confusing-void-expression",
                    "typescript/no-unsafe-argument",
                    "typescript/no-unsafe-member-access",
                    "typescript/no-unsafe-return",
                    "typescript/no-unsafe-type-assertion",
                    "typescript/prefer-optional-chain",
                    "typescript/strict-void-return",
                    "unicorn/prefer-add-event-listener",
                    "unicorn/prefer-spread",
                    "vitest/expect-expect",
                    "vitest/no-conditional-expect",
                    "vitest/no-conditional-in-test",
                    "vitest/prefer-called-once",
                    "vitest/prefer-expect-resolves",
                    "vitest/prefer-spy-on",
                    "vitest/require-hook",
                    "vitest/require-mock-type-parameters",
                ),
            },
        },
    ],
});
