import { RuleTester } from "eslint";
import { describe, it } from "vitest";
import noExitWithPipedOutput from "../eslint/no-exit-with-piped-output.mjs";

RuleTester.describe = describe;
RuleTester.it = it;

new RuleTester({ languageOptions: { ecmaVersion: 2024, sourceType: "module" } }).run(
  "no-exit-with-piped-output",
  noExitWithPipedOutput,
  {
    valid: [
      'const child = spawn("x"); let out = ""; child.stdout.on("data", (d) => (out += d)); child.once("close", (code) => done(code, out));',
      'const child = spawn("x", [], { stdio: "inherit" }); child.on("exit", (code) => done(code));',
      'const server = spawn("x"); const stopped = new Promise((resolve) => server.once("exit", resolve));',
      'function a() { const child = spawn("x"); child.stdout.on("data", read); } function b() { const child = spawn("y"); child.on("exit", done); }',
    ],
    invalid: [
      {
        code: 'const child = spawn("x"); let out = ""; child.stdout.on("data", (d) => (out += d)); child.on("exit", (code) => done(code, out));',
        errors: [{ messageId: "exit" }],
      },
      {
        code: 'const child = spawn("x"); child.stderr.on("data", read); await new Promise((resolve) => child.once("exit", resolve));',
        errors: [{ messageId: "exit" }],
      },
      {
        code: 'function run(captureOutput) { const child = spawn("x"); return new Promise((resolve) => { if (captureOutput) child.stdout.on("data", read); child.once("exit", resolve); }); }',
        errors: [{ messageId: "exit" }],
      },
    ],
  },
);
