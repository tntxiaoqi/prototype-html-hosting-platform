import { execFileSync } from "node:child_process";
import { copyFile, mkdir, mkdtemp, readdir, readFile, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { build } from "esbuild";
import connector from "../src/mcp-client/version.json" with { type: "json" };

const root = fileURLToPath(new URL("../", import.meta.url));
const workspace = await mkdtemp(path.join(tmpdir(), "oxygen-mcp-build-"));
const artifactDirectory = path.join(root, "public", "mcp-client");

try {
  const bundle = await build({
    absWorkingDir: root,
    entryPoints: ["src/mcp-client/index.ts"],
    outfile: path.join(workspace, "connector.cjs"),
    bundle: true,
    platform: "node",
    target: "node22",
    format: "cjs",
    banner: { js: "#!/usr/bin/env node" },
    minify: true,
    metafile: true,
  });
  const packageDirectories = new Set();
  for (const source of Object.keys(bundle.metafile.inputs)) {
    const packageDirectory = source.match(/^(.*\bnode_modules\/(?:@[^/]+\/)?[^/]+)\//)?.[1];
    if (packageDirectory) packageDirectories.add(packageDirectory);
  }
  const notices = [];
  for (const directory of [...packageDirectories].sort()) {
    const location = path.join(root, directory);
    const { name, version, license } = JSON.parse(await readFile(path.join(location, "package.json"), "utf8"));
    const filenames = (await readdir(location)).filter((file) => /^(?:licen[sc]e|notice|copying)(?:[.-].*)?$/i.test(file));
    const texts = await Promise.all(filenames.sort().map((file) => readFile(path.join(location, file), "utf8")));
    notices.push([`${name} ${version} (${license ?? "See license terms"})`, ...texts].join("\n\n"));
  }

  await writeFile(path.join(workspace, "THIRD_PARTY_NOTICES"), notices.join("\n\n"));
  await copyFile(path.join(root, "LICENSE"), path.join(workspace, "LICENSE"));
  const manifest = {
    ...connector,
    description: "MCP connector for the Oxygen Prototype Hosting Platform",
    license: "MIT",
    engines: { node: ">=22" },
    bin: { [connector.name]: "./connector.cjs" },
    files: ["connector.cjs", "THIRD_PARTY_NOTICES"],
  };
  await writeFile(path.join(workspace, "package.json"), JSON.stringify(manifest, null, 2));
  await mkdir(artifactDirectory, { recursive: true });
  execFileSync(process.execPath, [process.env.npm_execpath, "pack", "--ignore-scripts", "--pack-destination", artifactDirectory], {
    cwd: workspace,
    stdio: "inherit",
  });
} finally {
  await rm(workspace, { recursive: true, force: true });
}
