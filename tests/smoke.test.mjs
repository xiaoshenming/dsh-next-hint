import test from "node:test";
import assert from "node:assert/strict";
import { readFileSync, existsSync } from "node:fs";
import { fileURLToPath, pathToFileURL } from "node:url";
import path from "node:path";

const root = path.dirname(path.dirname(fileURLToPath(import.meta.url)));
const pkg = JSON.parse(readFileSync(path.join(root, "package.json"), "utf8"));

test("manifest declares a dual-face dsh plugin", () => {
  assert.equal(pkg.type, "module");
  assert.equal(pkg.exports["."], "./plugin/index.mjs");
  assert.equal(pkg.exports["./client"], "./plugin/client.js");
  assert.equal(pkg.dsh.bundle.patch, "./cordis.patch.yml");
  assert.equal(pkg.dsh.client.platform, "web");
  assert.ok(Array.isArray(pkg.dsh.client.inject), "client.inject must be an array");
  assert.equal(pkg.dsh.engines.dsh, ">=0.4.0-rc.1", "the auxiliary-model task needs DSH 0.4");
});

test("every path the manifest points at exists", () => {
  const paths = [
    pkg.exports["."],
    pkg.exports["./client"],
    pkg.dsh.bundle.patch,
    "README.md",
    "README.zh.md",
    "CHANGELOG.md",
    "LICENSE",
  ];
  for (const rel of paths) assert.ok(existsSync(path.join(root, rel)), rel + " is missing");
});

test("bundle patch inserts the plugin row and its auxiliary-model preference row", () => {
  const patch = readFileSync(path.join(root, pkg.dsh.bundle.patch), "utf8");
  assert.equal(patch.match(/- id: next-hint\b/g)?.length ?? 0, 1);
  assert.equal(patch.match(/- id: auxiliary-model-next-hint\b/g)?.length ?? 0, 1);
  assert.equal(patch.match(/- id: /g)?.length ?? 0, 2);
  assert.match(patch, /name: dsh-next-hint/);
  assert.match(patch, /name: '@deepseek-ai\/dsh-auxiliary-model\/slot'/);
});

test("host half keeps the host plugin shape", () => {
  // The host entry imports official packages the repository cannot resolve, so
  // this checks the exported shape from source; tests/host/routes.test.mjs
  // executes the real seam.
  const host = readFileSync(path.join(root, pkg.exports["."]), "utf8");
  assert.match(host, /export const name = "next-hint"/u);
  assert.match(host, /export const inject = \[/u);
  assert.match(host, /export let Config;/u);
  assert.match(host, /Config = z\.object/u);
  assert.match(host, /export function apply\(ctx, config\)/u);
});

test("host route module loads without official packages", async () => {
  const routes = await import(pathToFileURL(path.join(root, "plugin/routes.mjs")).href);
  assert.equal(typeof routes.registerHintRoute, "function");
  assert.equal(typeof routes.createHintHandler, "function");
  assert.equal(routes.isLoopbackAddress("127.0.0.1"), true);
  assert.equal(routes.isLoopbackAddress("::ffff:127.0.0.1"), true);
  assert.equal(routes.isLoopbackAddress("192.168.1.5"), false);
});

test("browser half registers one module factory", () => {
  const client = readFileSync(path.join(root, pkg.exports["./client"]), "utf8");
  assert.match(client, /window\.__ModuleLoader__\.load\(/);
  assert.match(client, /id: "dsh-next-hint"/);
  assert.match(client, /exports\.inject = /);
  assert.match(client, /exports\.apply = /);
  assert.match(client, /"data-composer-ghost": ""/, "the shared ghost marker is published");
  assert.match(client, /event\.isComposing/, "an IME composition owns Tab");
  assert.match(client, /compositionstart/, "a starting composition dismisses the ghost");
});

test("plugin manager display metadata is exported", () => {
  assert.equal(pkg.exports["./icon"], "./icon.svg");
  assert.equal(pkg.exports["./locale/*.json"], "./locale/*.json");
  for (const rel of ["icon.svg", "locale/en.json", "locale/zh.json", "docs/DETAIL.md", "docs/DETAIL.zh.md", "docs/preview.svg"]) {
    assert.ok(existsSync(path.join(root, rel)), rel + " is missing");
  }
  const en = JSON.parse(readFileSync(path.join(root, "locale/en.json"), "utf8"));
  assert.ok(en.meta?.title && en.meta?.description, "meta.title and meta.description are set");
  assert.ok(existsSync(path.join(root, en.meta.detail)), "meta.detail points at an existing document");
  assert.ok(pkg.files.includes("locale") && pkg.files.includes("icon.svg"), "packaged files include metadata");
});

test("documentation set is present", () => {
  for (const rel of [
    "docs/PLAN.md",
    "docs/RESEARCH.md",
    "docs/ARCHITECTURE.md",
    "docs/IMPLEMENTATION-CONTRACT.md",
    "docs/TASKS.md",
    "docs/OPEN-QUESTIONS.md",
    "docs/TESTING.md",
    "docs/RELEASE.md",
    "docs/adr/0001-dual-face-plugin.md",
    "docs/adr/0002-auxiliary-llm-request.md",
    "docs/adr/0003-ui-placement.md",
    "docs/adr/0004-client-triggered-request.md",
    "docs/adr/0005-rendering-seams.md",
    "docs/adr/0006-official-placeholder-slot.md",
    "docs/adr/0007-multi-candidate-hints.md",
    "docs/adr/0008-auxiliary-model-task.md",
    "docs/adr/0009-settings-form.md",
    "skills/dsh-next-hint-update/SKILL.md",
  ]) assert.ok(existsSync(path.join(root, rel)), rel + " is missing");
});