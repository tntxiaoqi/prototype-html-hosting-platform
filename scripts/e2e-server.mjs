import { spawn } from "node:child_process";
import path from "node:path";
import { createServer, request as forwardRequest } from "node:http";

const nextBin = path.join(process.cwd(), "node_modules", "next", "dist", "bin", "next");
const port = process.env.E2E_PORT ?? "3100";
const origin = `http://127.0.0.1:${port}`;
const basePath = process.env.E2E_BASE_PATH ?? "";
const previewPort = process.env.E2E_REVIEW_VIEWER_PORT;
const previewOrigin = previewPort ? `http://127.0.0.1:${previewPort}` : origin;
const previewProxy = previewPort ? createServer((incoming, outgoing) => {
  const upstream = forwardRequest(origin + incoming.url, { method: incoming.method, headers: incoming.headers }, (response) => {
    outgoing.writeHead(response.statusCode ?? 502, response.headers);
    response.pipe(outgoing);
  });
  upstream.on("error", () => { outgoing.writeHead(502).end(); });
  incoming.pipe(upstream);
}).listen(Number(previewPort), "127.0.0.1") : null;
const child = spawn(process.execPath, [nextBin, "dev", "--hostname", "127.0.0.1", "--port", port], {
  env: {
    ...process.env,
    DEMO_MODE: "true",
    E2E_TEST_MODE: "true",
    NEXT_DIST_DIR: process.env.E2E_DIST_DIR ?? ".next-e2e",
    NEXT_PUBLIC_BASE_PATH: basePath,
    DEEPSEEK_API_KEY: "",
    MANAGE_URL: origin + basePath,
    DEMO_URL: previewOrigin + basePath,
  },
  stdio: "inherit",
});

for (const signal of ["SIGINT", "SIGTERM"]) {
  process.on(signal, () => {
    previewProxy?.close();
    child.kill(signal);
  });
}

child.on("exit", (code) => process.exit(code ?? 0));
