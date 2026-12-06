import stylistic from "@stylistic/eslint-plugin";
import perfectionist from "eslint-plugin-perfectionist";

export default [
    {
        ignores: ["node_modules/**", "coverage/**", ".nyc_output/**"],
    },
    {
        files: ["**/*.js"],
        languageOptions: { ecmaVersion: "latest", sourceType: "module" },
        plugins: { perfectionist, "@stylistic": stylistic },
        rules: {
            curly: ["error", "all"],
            "@stylistic/padding-line-between-statements": [
                "error",
                {
                    blankLine: "always",
                    prev: "*",
                    next: [
                        "if",
                        "for",
                        "while",
                        "do",
                        "switch",
                        "try",
                        "return",
                        "throw",
                    ],
                },
                {
                    blankLine: "always",
                    prev: ["if", "for", "while", "do", "switch", "try"],
                    next: "*",
                },
                {
                    blankLine: "always",
                    prev: ["const", "let", "var"],
                    next: "*",
                },
                {
                    blankLine: "any",
                    prev: ["const", "let", "var"],
                    next: ["const", "let", "var"],
                },
            ],
            "perfectionist/sort-imports": [
                "error",
                {
                    type: "alphabetical",
                    order: "asc",
                    ignoreCase: true,
                    locales: "en-US",
                    sortSideEffects: false,
                    newlinesBetween: 1,
                    groups: [
                        "builtin",
                        "external",
                        {
                            // Relative module order is significant in the existing circular graph.
                            group: ["internal", "parent", "sibling", "index"],
                            type: "unsorted",
                        },
                        "unknown",
                    ],
                },
            ],
            "perfectionist/sort-named-imports": [
                "error",
                {
                    type: "alphabetical",
                    order: "asc",
                    ignoreCase: true,
                    locales: "en-US",
                },
            ],
        },
    },
];
