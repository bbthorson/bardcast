import js from "@eslint/js";
import tseslint from "typescript-eslint";
import reactHooks from "eslint-plugin-react-hooks";
import globals from "globals";

/**
 * ESLint for every workspace, run once from the root (`npm run lint`, which CI
 * runs with `--max-warnings=0`, so a warning fails it too).
 *
 * The baseline matches Antiphony's: `@eslint/js` and `typescript-eslint`
 * recommended, and `_`-prefixed names may go unused. On top of it, rules that
 * hold CLAUDE.md's load-bearing principles where a reviewer could miss them:
 *
 *  - Record URIs are spelled only in `packages/domain/src/space-uri.ts`: no
 *    hand-written `startsWith("at://")` (docs/spaces-beta-readiness.md).
 *  - Use-cases reach the outside world only through ports: no vendor SDK,
 *    framework or adapter imports in `services/orchestrator/src/use-cases`.
 *    Pure atproto libraries (`TID`, `cidForLex`) are fine there.
 *  - The apps follow the rules of hooks, and take every colour from
 *    `@bardcast/brand` (docs/brand.md), and every button and dialog from
 *    `@bardcast/app-kit` (docs/ui.md). A class names a size from the theme, not
 *    a number of its own, and `style` only holds what's worked out as it runs.
 *  - The app talks to the orchestrator only through `apps/web/src/request.ts`.
 */
const uriRule = {
  selector: "CallExpression[callee.property.name='startsWith'][arguments.0.value=/^at:/]",
  message:
    "Check record URIs with isRecordUri / parseSpaceRecordUri from @bardcast/domain (space-uri.ts): the space URI format may change.",
};
const RAW_COLOR = "/#([0-9a-fA-F]{3,4}|[0-9a-fA-F]{6}|[0-9a-fA-F]{8})\\b|\\b(rgba?|hsla?|oklch|oklab)\\(/";
const colorMessage = "Colours come from @bardcast/brand (color, shadow, wash, scene). Add one there if nothing fits.";
const colorRules = [
  { selector: `Literal[value=${RAW_COLOR}]`, message: colorMessage },
  { selector: `TemplateElement[value.raw=${RAW_COLOR}]`, message: colorMessage },
];
/** `p-[13px]` is a size nobody else knows about. `p-3` is one of ours. */
const OWN_SIZE = "/-\\[[^\\]]*\\d(px|rem|em)\\b[^\\]]*\\]/";
const sizeMessage = "Use a size from the theme (packages/brand/theme.css): `p-3`, `text-body`, `rounded-card`. Add one there if nothing fits.";
const sizeRules = [
  { selector: `Literal[value=${OWN_SIZE}]`, message: sizeMessage },
  { selector: `TemplateElement[value.raw=${OWN_SIZE}]`, message: sizeMessage },
];
/** `style` is for what's worked out as it runs: where somebody stands, whose colour it is. */
const styleRule = {
  selector: "JSXAttribute[name.name='style'] ObjectExpression > Property[value.type='Literal']",
  message: "A value that never changes is a class (docs/ui.md). `style` is for what's worked out as it runs.",
};
/** One implementation of each, so every button has a type and a look, every link is a link, and every dialog traps focus. */
const elementRules = [
  { selector: "JSXOpeningElement[name.name='button']", message: "Use Button from @bardcast/app-kit (docs/ui.md)." },
  { selector: "JSXOpeningElement[name.name='dialog']", message: "Use Dialog from @bardcast/app-kit (docs/ui.md)." },
];

export default tseslint.config(
  {
    ignores: ["**/node_modules/", "**/dist/", "**/dev-dist/", "**/.wrangler/", "packages/srd/src/generated/"],
  },
  js.configs.recommended,
  ...tseslint.configs.recommended,
  {
    languageOptions: {
      globals: { ...globals.node },
    },
    rules: {
      "@typescript-eslint/no-unused-vars": [
        "error",
        { argsIgnorePattern: "^_", varsIgnorePattern: "^_", caughtErrorsIgnorePattern: "^_" },
      ],
      "no-restricted-syntax": ["error", uriRule],
    },
  },
  {
    // The one file allowed to know how a record URI is spelled.
    files: ["packages/domain/src/space-uri.ts"],
    rules: { "no-restricted-syntax": "off" },
  },
  {
    files: ["apps/**/*.{ts,tsx}"],
    plugins: { "react-hooks": reactHooks },
    languageOptions: {
      globals: { ...globals.browser },
    },
    rules: {
      "react-hooks/rules-of-hooks": "error",
      "react-hooks/exhaustive-deps": "error",
      "react-hooks/set-state-in-effect": "error",
      "react-hooks/refs": "error",
    },
  },
  {
    files: ["apps/*/src/**/*.{ts,tsx}", "packages/app-kit/src/**/*.{ts,tsx}"],
    rules: { "no-restricted-syntax": ["error", uriRule, ...colorRules, ...sizeRules, styleRule, ...elementRules] },
  },
  {
    // Every call the app makes to the orchestrator goes through one place, which checks it.
    files: ["apps/*/src/**/*.{ts,tsx}"],
    ignores: ["apps/web/src/request.ts", "apps/web/src/session.ts", "**/*.test.ts"],
    rules: {
      "no-restricted-globals": ["error", { name: "fetch", message: "Use request, find or send from request.ts, with a schema from @bardcast/domain's api.ts." }],
    },
  },
  {
    // Where those two are made.
    files: ["packages/app-kit/src/{Button,Dialog}.tsx"],
    rules: { "no-restricted-syntax": ["error", uriRule, ...colorRules, ...sizeRules, styleRule] },
  },
  {
    files: ["services/orchestrator/src/use-cases/**/*.ts"],
    ignores: ["**/*.test.ts"],
    rules: {
      "no-restricted-imports": [
        "error",
        {
          patterns: [
            {
              group: [
                "@anthropic-ai/*",
                "@atproto/oauth-client*",
                "@phonicfactory/atproto-cf-auth*",
                "@neondatabase/*",
                "pg",
                "hono",
                "hono/*",
                "**/adapters/*",
              ],
              message: "Use-cases speak to the outside world through ports (src/ports). Put vendor code in an adapter.",
            },
          ],
        },
      ],
    },
  },
  {
    // Tests stub fetch and SDK clients with loose shapes.
    files: ["**/*.test.ts"],
    rules: { "@typescript-eslint/no-explicit-any": "off" },
  },
);
