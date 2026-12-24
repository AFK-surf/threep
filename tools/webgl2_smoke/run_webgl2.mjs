#!/usr/bin/env node
// Renders tools/webgl2_smoke (built for wasm32) in headless Chrome over WebGL2
// (SwiftShader), with the Pion web runtime and the pion-native gpu WebGL2 bridge of the
// gpu revision pinned in tools/webgl2_smoke/pion.lock. Fails unless the page reports
// ALL_PASS (exact pixel checks in src/main.pion) and, given the native run's output,
// the two frames agree pixel by pixel within the cross-rasterizer tolerance below.
//
// The page then runs the same program once per entry of FAULTS, each time with one WebGL2
// call spoilt. WebGL2 tells of most errors only at the next read back, so a run that passes
// proves nothing unless these fail, with the error named.
//
//   node tools/webgl2_smoke/run_webgl2.mjs <pion_wasm_rt_web.mjs> <smoke.wasm> [native.txt]
//
// The bridge comes from the gpu package that `pionc fetch --locked` names (PIONC overrides
// the compiler), so it is the revision the wasm was built with and nothing is downloaded here.
// CHROME_BIN overrides the browser.

import http from "node:http";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { spawn, spawnSync } from "node:child_process";
import { fileURLToPath } from "node:url";

const [rtPath, wasmPath, nativePath] = process.argv.slice(2);
if (!rtPath || !wasmPath) {
  console.error("usage: node run_webgl2.mjs <pion_wasm_rt_web.mjs> <smoke.wasm> [native.txt]");
  process.exit(2);
}
const here = path.dirname(fileURLToPath(import.meta.url));

// Cross-rasterizer tolerance (llvmpipe / Metal vs SwiftShader): edge coverage and
// lighting rounding differ, the frame must not.
const TOL_CHANNEL = 8;
const TOL_SHARE = 0.01;

// `method`: the WebGL2 call spoilt, the first time `when` accepts it (`always`: every time);
// `args` changes its arguments, so the browser itself finds the error. Only memory that ran out
// cannot be had on demand: there `result` answers for `getError`. `reads`: `readPixels` calls
// that come before it. `says`: what the program must print.
const FAULTS = [
  {
    name: "shader that does not compile",
    method: "shaderSource",
    // (pipelines of a batch that failed are made again one by one)
    always: true,
    args: "(a) => [a[0], a[1] + '\\nthis is no GLSL']",
    says: /^FAIL render: .*(vertex|fragment) shader: ERROR/m,
  },
  {
    name: "render target without storage",
    method: "texStorage2D",
    when: "(a) => a[3] === 64 && a[4] === 64",
    args: "(a) => [a[0], 0, ...a.slice(2)]",
    says: /^FAIL read: .*GL error 0x0501 in one of: .*render target/m,
  },
  {
    name: "draw with a mode that does not exist",
    method: "drawElementsInstanced",
    args: "(a) => [0xdead, ...a.slice(1)]",
    says: /^FAIL read: .*GL error 0x0500 in one of: .*render pass/m,
  },
  {
    name: "the same in a frame read into the caller's buffer",
    method: "drawElementsInstanced",
    reads: 2,
    args: "(a) => [0xdead, ...a.slice(1)]",
    says: /^FAIL BasicShadowMap: .*GL error 0x0500 in one of: .*render pass/m,
  },
  {
    name: "memory that ran out",
    method: "getError",
    reads: 1,
    result: "(gl) => gl.OUT_OF_MEMORY",
    says: /^FAIL read: out of .*/m,
  },
];

// The bridge as it lies in the locked gpu package: `pionc` has it already, since it built the
// smoke with it.
function gpuBridge() {
  const pionc = process.env.PIONC || "pionc";
  const r = spawnSync(pionc, ["fetch", "--locked", "--json", here], { encoding: "utf8", maxBuffer: 64 << 20 });
  if (r.error) throw new Error(`${pionc} fetch: ${r.error.message}`);
  if (r.status !== 0) throw new Error(`${pionc} fetch: exit code ${r.status}\n${r.stderr}${r.stdout}`);
  const gpu = JSON.parse(r.stdout).packages.find((p) => p.name === "gpu");
  if (!gpu) throw new Error("tools/webgl2_smoke depends on no package gpu");
  const file = path.join(gpu.dir, "web", "pion_gpu_webgl2.mjs");
  return { text: fs.readFileSync(file, "utf8"), from: file };
}

function findChrome() {
  if (process.env.CHROME_BIN && fs.existsSync(process.env.CHROME_BIN)) return process.env.CHROME_BIN;
  for (const name of ["google-chrome", "google-chrome-stable", "chromium", "chromium-browser"]) {
    const r = spawnSync("which", [name], { encoding: "utf8" });
    if (r.status === 0 && r.stdout.trim()) return r.stdout.trim();
  }
  return null;
}

function parseFrame(text, what) {
  const size = text.match(/^SIZE=(\d+)x(\d+)$/m);
  const pixels = text.match(/^PIXELS=([0-9a-f]*)$/m);
  if (!size || !pixels) throw new Error(`${what}: no SIZE= / PIXELS= line`);
  const w = Number(size[1]);
  const h = Number(size[2]);
  const bytes = Buffer.from(pixels[1], "hex");
  if (bytes.length !== w * h * 4) throw new Error(`${what}: ${bytes.length} bytes for ${w}x${h}`);
  return { w, h, bytes };
}

// Every live process of Chrome: its process group, and any helper that left the group but
// was started for this profile. A zombie holds no files, and may never be reaped where
// process 1 of a container does not do it, so it does not count.
function chromeProcesses(pgid, profile) {
  const r = spawnSync("ps", ["-A", "-ww", "-o", "pid=,pgid=,stat=,args="], { encoding: "utf8", maxBuffer: 64 << 20 });
  if (r.error || r.status !== 0) throw new Error(`ps failed: ${r.error || r.stderr}`);
  const found = [];
  for (const line of r.stdout.split("\n")) {
    const m = line.match(/^\s*(\d+)\s+(\d+)\s+(\S+)\s+(.*)$/);
    if (!m || m[3].startsWith("Z")) continue;
    if (Number(m[2]) === pgid || m[4].includes(profile)) found.push({ pid: Number(m[1]), line: line.trim() });
  }
  return found;
}

// Kills all of them and returns once none is left, so that nothing can write to the
// profile any more. Throws with the list of those still alive after `limitMs`.
async function endChrome(pgid, profile, limitMs) {
  const deadline = Date.now() + limitMs;
  for (;;) {
    const left = chromeProcesses(pgid, profile);
    if (left.length === 0) return;
    if (Date.now() >= deadline) {
      throw new Error(`Chrome processes still alive ${limitMs} ms after SIGKILL:\n${left.map((p) => p.line).join("\n")}`);
    }
    for (const { pid } of left) {
      try {
        process.kill(pid, "SIGKILL");
      } catch (err) {
        if (err.code !== "ESRCH") throw err;
      }
    }
    await new Promise((r) => setTimeout(r, 20));
  }
}

const started = Date.now();
const bridge = gpuBridge();
const chromeBin = findChrome();
if (!chromeBin) {
  console.error("ERROR: no Chrome / Chromium (CHROME_BIN, google-chrome, chromium, chromium-browser)");
  process.exit(1);
}

const html = `<!doctype html>
<html><body><pre id="out"></pre><script type="module">
import { createPionRuntime } from "/pion_wasm_rt_web.mjs";
import { attachGpuBridge } from "/pion_gpu_webgl2.mjs";
const keepAlive = setInterval(() => {}, 50);
const faults = [${FAULTS.map((f) => `{ method: "${f.method}", reads: ${f.reads ?? 0}, always: ${f.always ?? false}, when: ${f.when ?? "null"}, args: ${f.args ?? "null"}, result: ${f.result ?? "null"} }`).join(",\n  ")}];
async function run(module) {
  const rt = createPionRuntime();
  const bridge = attachGpuBridge(rt);
  const instance = await WebAssembly.instantiate(module, rt.imports);
  rt.bindExports(instance.exports);
  const rc = (instance.exports.main || instance.exports._start)(0, 0n);
  bridge.dispose();
  return { exitCode: typeof rc === "number" ? rc : 0, stdout: rt.getStdout(), stderr: rt.getStderr() };
}
// \`run\` with one call spoilt; \`hits\` tells whether it came to that call.
async function runSpoilt(module, f) {
  const gl2 = WebGL2RenderingContext.prototype;
  const { [f.method]: call, readPixels } = gl2;
  let hits = 0;
  let reads = 0;
  gl2[f.method] = function (...a) {
    if ((hits > 0 && !f.always) || reads < f.reads || (f.when && !f.when(a, this))) return call.apply(this, a);
    hits++;
    return f.result ? f.result(this) : call.apply(this, f.args(a));
  };
  gl2.readPixels = function (...a) {
    reads++;
    return readPixels.apply(this, a);
  };
  try {
    return { ...(await run(module)), hits };
  } catch (err) {
    return { exitCode: -1, stdout: "", stderr: String(err && err.stack ? err.stack : err), hits };
  } finally {
    gl2[f.method] = call;
    gl2.readPixels = readPixels;
  }
}
let result;
try {
  const module = await WebAssembly.compile(await (await fetch("/app.wasm")).arrayBuffer());
  result = { ok: true, ...(await run(module)), spoilt: [] };
  for (const f of faults) result.spoilt.push(await runSpoilt(module, f));
} catch (err) {
  result = { ok: false, error: String(err && err.stack ? err.stack : err) };
}
document.getElementById("out").textContent = result.ok ? "done" : "ERROR";
await fetch("/done", { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify(result) });
clearInterval(keepAlive);
</script></body></html>`;

let resolveResult;
const resultPromise = new Promise((r) => (resolveResult = r));
const files = {
  "/pion_wasm_rt_web.mjs": ["application/javascript; charset=utf-8", () => fs.readFileSync(rtPath)],
  "/pion_gpu_webgl2.mjs": ["application/javascript; charset=utf-8", () => bridge.text],
  "/app.wasm": ["application/wasm", () => fs.readFileSync(wasmPath)],
};
const server = http.createServer((req, res) => {
  if (req.url === "/") {
    res.writeHead(200, { "content-type": "text/html; charset=utf-8" });
    res.end(html);
  } else if (files[req.url]) {
    res.writeHead(200, { "content-type": files[req.url][0] });
    res.end(files[req.url][1]());
  } else if (req.url === "/done" && req.method === "POST") {
    let body = "";
    req.on("data", (c) => (body += c));
    req.on("end", () => {
      res.writeHead(200);
      res.end("ok");
      resolveResult(JSON.parse(body));
    });
  } else {
    res.writeHead(404);
    res.end("not found");
  }
});
await new Promise((r) => server.listen(0, "127.0.0.1", r));
const { port } = server.address();
const userDataDir = fs.mkdtempSync(path.join(os.tmpdir(), "threep-webgl2-"));
const chrome = spawn(
  chromeBin,
  [
    "--headless=new",
    "--no-sandbox",
    "--disable-gpu-sandbox",
    "--no-first-run",
    "--no-default-browser-check",
    "--disable-extensions",
    "--disable-background-networking",
    "--disable-dev-shm-usage",
    "--use-gl=angle",
    "--use-angle=swiftshader",
    "--enable-unsafe-swiftshader",
    `--user-data-dir=${userDataDir}`,
    "--virtual-time-budget=60000",
    "--dump-dom",
    `http://127.0.0.1:${port}/`,
  ],
  // A process group of its own, whose id is Chrome's pid.
  { stdio: ["ignore", "pipe", "pipe"], detached: true },
);
let chromeErr = "";
chrome.stderr.on("data", (d) => (chromeErr += d.toString()));
chrome.on("exit", (code) => resolveResult({ ok: false, error: `Chrome exited (${code}) before the page reported\n${chromeErr}` }));
const timer = setTimeout(() => resolveResult({ ok: false, error: `timed out after 60 s\n${chromeErr}` }), 60000);

const res = await resultPromise;
clearTimeout(timer);
server.close();
// Chrome's children outlive its main process and still write to the profile.
await endChrome(chrome.pid, userDataDir, 10000);
fs.rmSync(userDataDir, { recursive: true, force: true });

if (!res.ok) {
  console.error("WEBGL2 SMOKE ERROR: " + res.error);
  process.exit(1);
}
const out = res.stdout || "";
for (const line of out.split("\n")) {
  if (line && !line.startsWith("PIXELS=")) console.log(line);
}
if (res.stderr) console.error(res.stderr);
let failed = res.exitCode !== 0 || !/^BACKEND=webgl2$/m.test(out) || !/^ALL_PASS$/m.test(out);
FAULTS.forEach((f, i) => {
  const got = res.spoilt[i];
  const said = got.stdout.split("\n").filter((l) => l && !l.startsWith("PIXELS=")).join("\n  ");
  const told = (f.always ? got.hits > 0 : got.hits === 1) && got.exitCode === 1 && f.says.test(got.stdout) && !/^ALL_PASS$/m.test(got.stdout);
  if (told) {
    console.log(`fault told: ${f.name}: ${got.stdout.match(f.says)[0].slice(0, 160)}`);
  } else {
    console.error(`FAULT NOT TOLD: ${f.name}: calls spoilt ${got.hits}, exit code ${got.exitCode}\n  ${said}\n  ${got.stderr}`);
    failed = true;
  }
});
if (nativePath) {
  const web = parseFrame(out, "webgl2");
  const nat = parseFrame(fs.readFileSync(nativePath, "utf8"), "native");
  if (web.w !== nat.w || web.h !== nat.h) {
    console.error(`frame sizes differ: webgl2 ${web.w}x${web.h}, native ${nat.w}x${nat.h}`);
    failed = true;
  } else {
    let off = 0;
    let max = 0;
    let sum = 0;
    const n = web.w * web.h;
    for (let i = 0; i < n; i++) {
      let d = 0;
      for (let c = 0; c < 4; c++) d = Math.max(d, Math.abs(web.bytes[i * 4 + c] - nat.bytes[i * 4 + c]));
      max = Math.max(max, d);
      sum += d;
      if (d > TOL_CHANNEL) off++;
    }
    const backend = (fs.readFileSync(nativePath, "utf8").match(/^BACKEND=(.*)$/m) || [, "?"])[1];
    const share = off / n;
    console.log(
      `webgl2 vs native ${backend}: ${off}/${n} pixels (${(share * 100).toFixed(2)} %) differ by more than ${TOL_CHANNEL}, ` +
        `max ${max}, mean ${(sum / n).toFixed(3)} (limit ${(TOL_SHARE * 100).toFixed(0)} %)`,
    );
    if (share > TOL_SHARE) failed = true;
  }
}
console.log(`webgl2 smoke: ${failed ? "FAILED" : "ok"} in ${((Date.now() - started) / 1000).toFixed(1)} s (bridge ${bridge.from})`);
process.exit(failed ? 1 : 0);
