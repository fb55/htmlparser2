// oxlint-disable-next-line import/no-nodejs-modules -- Oxlint reads this file in Node.js.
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

// oxlint-disable-next-line import/no-default-export -- Oxlint reads the default export.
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
    // Every rule of these plugins is on, except for the ones turned off below.
    categories: {
        correctness: "error",
        suspicious: "error",
        pedantic: "error",
        perf: "error",
        style: "error",
        restriction: "error",
        nursery: "error",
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
        // `c` is a code unit, and `p` a parser.
        "id-length": ["error", { exceptions: ["c", "p"] }],
        "one-var": ["error", "never"],
        "func-style": ["error", "declaration", { allowTypeAnnotation: true }],
        // Contradicts func-style, which asks for declarations. In a module, one in a block is scoped to that block.
        "no-inner-declarations": [
            "error",
            "functions",
            { blockScopedFunctions: "allow" },
        ],
        "no-use-before-define": ["error", { functions: false }],
        yoda: ["error", "never"],
        "no-unused-vars": [
            "error",
            { argsIgnorePattern: "^_", varsIgnorePattern: "^_" },
        ],
        "import/consistent-type-specifier-style": [
            "error",
            "prefer-top-level-if-only-type-imports",
        ],
        "jsdoc/require-hyphen-before-param-description": ["error", "never"],
        // Files are named after the class they export.
        "unicorn/filename-case": [
            "error",
            { cases: { camelCase: true, pascalCase: true } },
        ],
        "unicorn/no-array-reduce": ["error", { allowSimpleOperations: true }],
        "typescript/explicit-function-return-type": [
            "error",
            { allowExpressions: true },
        ],
        "typescript/explicit-member-accessibility": [
            "error",
            { accessibility: "no-public" },
        ],
        // Property signatures would reject handlers that narrow a parameter.
        "typescript/method-signature-style": ["error", "method"],
        "typescript/no-confusing-void-expression": [
            "error",
            { ignoreArrowShorthand: true },
        ],
        // An option or callback result that is missing counts as `false`.
        "typescript/strict-boolean-expressions": [
            "error",
            { allowNullableBoolean: true },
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

        // Code units and offsets are written as numbers.
        "no-magic-numbers": "off",
        // `undefined` is what handlers receive for a missing value.
        "no-undefined": "off",
        // TypeScript reports names that are not defined.
        "no-undef": "off",
        // Counters are incremented with `++`.
        "no-plusplus": "off",
        // A conditional expression is the short form for a choice between two values.
        "no-ternary": "off",
        // A state or a test can take many small steps.
        "max-statements": "off",
        // The parser and the tokenizer are one class each, and their tests one file each.
        "max-lines": "off",
        // A `describe` callback holds all the tests of its subject.
        "max-lines-per-function": "off",
        // Oxfmt sorts imports, in its own order.
        "sort-imports": "off",
        // Keys are in the order that explains them, such as an opening before its closing.
        "sort-keys": "off",
        // The package's API consists of named exports.
        "import/no-named-export": "off",
        // `import/no-default-export` asks for the opposite.
        "import/prefer-default-export": "off",
        // Each declaration says itself whether it is exported.
        "import/group-exports": "off",
        // Exported declarations stand next to the code that uses them.
        "import/exports-last": "off",
        // TypeScript has the types of the parameters.
        "jsdoc/require-param-type": "off",
        // TypeScript has the return types.
        "jsdoc/require-returns-type": "off",
        // Every supported version of Node.js has object rest and spread.
        "oxc/no-rest-spread-properties": "off",
        // Every supported version of Node.js has optional chaining.
        "oxc/no-optional-chaining": "off",
        // Read-only parameter types would change the published declarations.
        "typescript/prefer-readonly-parameter-types": "off",
        // Oxfmt writes the digits of hexadecimal numbers in lowercase.
        "unicorn/number-literal-case": "off",
    },
    overrides: [
        {
            // The published parser also runs in browsers.
            files: ["src/**/*.ts"],
            excludeFiles: ["**/*.spec.ts", "src/__fixtures__/**"],
            rules: {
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
            files: ["src/WritableStream.ts"],
            rules: {
                // `_parser` and `_decoder` are existing private fields.
                "no-underscore-dangle": [
                    "error",
                    { allow: ["_parser", "_decoder"] },
                ],
                // Node.js passes callbacks to `_write` and `_final`.
                "promise/prefer-await-to-callbacks": "off",
            },
        },
        {
            files: ["src/Parser.ts"],
            rules: {
                // The quote of an attribute and the name of a declaration each depend on more than two cases.
                "no-nested-ternary": "off",
                // Oxfmt removes the parentheses that this rule wants around a nested conditional.
                "unicorn/no-nested-ternary": "off",
                // Handlers receive `null` as the quote of an unquoted attribute.
                "unicorn/no-null": "off",
                // `at` may return `undefined`, which the lookups of these elements don't accept.
                "unicorn/prefer-at": "off",
            },
        },
        {
            files: ["src/Tokenizer.ts"],
            rules: {
                // `| 0x20` lowercases an ASCII letter.
                "no-bitwise": "off",
                // The comments beside code units and states show the characters.
                "no-inline-comments": "off",
                // `CharCodes` names code units, which the tokenizer compares with the ones it reads.
                "typescript/no-unsafe-enum-comparison": "off",
                // Oxfmt removes the parentheses that this rule wants around a nested conditional.
                "unicorn/no-nested-ternary": "off",
                // The tokenizer reads UTF-16 code units, one at a time.
                "unicorn/prefer-code-point": "off",
            },
        },
        {
            files: ["src/Parser.ts", "src/Tokenizer.ts"],
            rules: {
                // The compiler replaces the members of a `const enum` with their numbers.
                "oxc/no-const-enum": "off",
                // States and contexts are numbered in order; their values do not matter.
                "typescript/prefer-enum-initializers": "off",
            },
        },
        {
            files: ["**/*.spec.ts", "src/__fixtures__/**"],
            rules: {
                // `vitest/prefer-describe-function-title` asks for the function itself.
                "vitest/valid-title": [
                    "error",
                    { ignoreTypeOfDescribeName: true },
                ],
                // These helpers contain the assertions of the tests that call them.
                "vitest/expect-expect": [
                    "error",
                    {
                        assertFunctionNames: [
                            "expect",
                            "runTest",
                            "testStream",
                        ],
                    },
                ],
                // One test follows a parser from its creation through pauses and a reset.
                "vitest/max-expects": ["error", { max: 10 }],

                // Variables that a callback fills start without a value.
                "init-declarations": "off",
                // The tests run on Node.js.
                "import/no-nodejs-modules": "off",
                // The tests wait for streams.
                "oxc/no-async-await": "off",
                // The tests turn callbacks into promises.
                "promise/avoid-new": "off",
                // The parser under test reports to callbacks.
                "promise/prefer-await-to-callbacks": "off",
                // The tests reach private fields and stand in for handlers with proxies.
                "typescript/no-unsafe-type-assertion": "off",
                // Most tests are one call that returns a promise.
                "typescript/promise-function-async": "off",
                // Handlers receive `null` when there is no error.
                "unicorn/no-null": "off",
                // Handlers are objects with `on…` methods and have no `addEventListener`.
                "unicorn/prefer-add-event-listener": "off",
                // Handlers in the tests act on some events only.
                "vitest/no-conditional-in-test": "off",
                // `vitest/prefer-importing-vitest-globals` asks for the opposite.
                "vitest/no-importing-vitest-globals": "off",
                // It includes the two rules below.
                "vitest/padding-around-all": "off",
                // An assertion stands right below the call that it checks.
                "vitest/padding-around-expect-groups": "off",
                // Tests of one line stand together without blank lines.
                "vitest/padding-around-test-blocks": "off",
                // `vitest/prefer-called-times` asks for the opposite.
                "vitest/prefer-called-once": "off",
                // Snapshots are stored under the titles, some of which start with a name.
                "vitest/prefer-lowercase-title": "off",
                // The tests return or await their promises, so no assertion is skipped.
                "vitest/prefer-expect-assertions": "off",
                // `vitest/prefer-strict-boolean-matchers` asks for the opposite.
                "vitest/prefer-to-be-truthy": "off",
                // The default timeout suits every test.
                "vitest/require-test-timeout": "off",
            },
        },
    ],
});
