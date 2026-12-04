import { spawn } from "node:child_process";
import path from "node:path";

const nextBin = path.join(process.cwd(), "node_modules", "next", "dist", "bin", "next");
const port = process.env.E2E_PORT ?? "3100";
const origin = `http://127.0.0.1:${port}`;
const basePath = process.env.E2E_BASE_PATH ?? "";
const child = spawn(process.execPath, [nextBin, "dev", "--hostname", "127.0.0.1", "--port", port], {
  env: {
    ...process.env,
    DEMO_MODE: "true",
    E2E_TEST_MODE: "true",
    NEXT_DIST_DIR: process.env.E2E_DIST_DIR ?? ".next-e2e",
    NEXT_PUBLIC_BASE_PATH: basePath,
    DEEPSEEK_API_KEY: "",
    MANAGE_URL: origin + basePath,
    DEMO_URL: origin + basePath,
  },
  stdio: "inherit",
});

for (const signal of ["SIGINT", "SIGTERM"]) {
  process.on(signal, () => child.kill(signal));
}

child.on("exit", (code) => process.exit(code ?? 0));
