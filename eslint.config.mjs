import { defineConfig, globalIgnores } from "eslint/config";
import nextVitals from "eslint-config-next/core-web-vitals";
import nextTypeScript from "eslint-config-next/typescript";
import prettierRecommended from "eslint-plugin-prettier/recommended";
import noExitWithPipedOutput from "./eslint/no-exit-with-piped-output.mjs";
import noFixedSleep from "./eslint/no-fixed-sleep.mjs";

const PUBLIC_PAYLOAD_BUILDERS = ["src/lib/public-calibration.ts"];
const LIST_EACH_PUBLIC_FIELD =
  "Public payloads list each field. A spread or Object.assign copies every private field added later (86a6dbc, b11fc35, db37fc7). Write the public field out.";

const config = defineConfig([
  ...nextVitals,
  ...nextTypeScript,
  prettierRecommended,
  {
    files: PUBLIC_PAYLOAD_BUILDERS,
    rules: {
      "no-restricted-syntax": [
        "error",
        { selector: "ObjectExpression > SpreadElement", message: LIST_EACH_PUBLIC_FIELD },
        {
          selector: "CallExpression[callee.object.name='Object'][callee.property.name='assign']",
          message: LIST_EACH_PUBLIC_FIELD,
        },
      ],
    },
  },
  {
    files: ["src/components/**/*.{ts,tsx}"],
    rules: {
      "no-restricted-syntax": [
        "error",
        {
          selector:
            "AssignmentExpression[left.property.name='volume']:not([right.callee.name=/^(roundClipVolume|elementClipVolume)$/])",
          message:
            "Set a round clip's volume with elementClipVolume or roundClipVolume (src/lib/round-clip-volume.mjs), so the clip's loudness gain survives a canplay or a slider move (b143c53).",
        },
      ],
    },
  },
  {
    files: ["src/components/**/*.{ts,tsx}"],
    rules: {
      "no-restricted-imports": [
        "error",
        {
          patterns: [
            {
              group: ["**/question-locale", "**/question-locale.ts", "**/i18n/questions.ru.json"],
              message:
                "Russian question text stays on the server, like the catalog. Call localizeQuestion in the route or server lib and send the localized question in the payload.",
            },
          ],
        },
      ],
    },
  },
  {
    files: ["scripts/check-*.mjs", "scripts/*-smoke.mjs", "scripts/visual-*.mjs", "scripts/lib/*.mjs"],
    plugins: { arcade: { rules: { "no-fixed-sleep": noFixedSleep } } },
    rules: { "arcade/no-fixed-sleep": "error" },
  },
  {
    files: ["scripts/**/*.mjs", "tests/**/*.mjs"],
    plugins: { process: { rules: { "no-exit-with-piped-output": noExitWithPipedOutput } } },
    rules: { "process/no-exit-with-piped-output": "error" },
  },
  globalIgnores([
    ".next/**",
    ".next-check/**",
    ".next-*/**",
    "node_modules/**",
    "out/**",
    "build/**",
    "coverage/**",
    ".local/**",
    "next-env.d.ts",
    "src/data/*.generated.json",
  ]),
]);

export default config;
