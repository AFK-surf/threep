// Renders every benchmark scene with Three.js r187 in headless Chromium (WebGL2)
// and writes top-down RGBA8 PNGs plus `manifest.json` to `ref/<angle>/` (or the
// directory given with --out).
//
//   node render.mjs --angle gl-egl       primary reference: ANGLE on the system
//                                        EGL/GLES driver (Mesa llvmpipe in CI and
//                                        here), the same rasterizer ThreeP's GLES3
//                                        backend renders on
//   node render.mjs --angle swiftshader  secondary reference: SwiftShader, a
//                                        different rasterizer (cross-check)
//
// Usage: node render.mjs [--angle gl-egl|swiftshader] [--out dir] [--chromium path] [scene ...]

import { spawn } from 'node:child_process';
import { createServer } from 'node:http';
import { mkdtempSync, readFileSync, writeFileSync, mkdirSync, existsSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join, dirname, extname, normalize } from 'node:path';
import { fileURLToPath } from 'node:url';
import { deflateSync, crc32 } from 'node:zlib';

const here = dirname(fileURLToPath(import.meta.url));
const args = process.argv.slice(2);
let outDir = null;
let angle = 'swiftshader';
let chromium = process.env.CHROMIUM || 'chromium';
const only = [];
for (let i = 0; i < args.length; i++) {
	if (args[i] === '--out') outDir = args[++i];
	else if (args[i] === '--angle') angle = args[++i];
	else if (args[i] === '--chromium') chromium = args[++i];
	else only.push(args[i]);
}
if (angle !== 'gl-egl' && angle !== 'swiftshader') {
	console.error(`unknown --angle ${angle} (gl-egl or swiftshader)`);
	process.exit(2);
}
if (outDir === null) outDir = join(here, 'ref', angle);

function png(width, height, rgba) {
	const chunk = (type, data) => {
		const len = Buffer.alloc(4); len.writeUInt32BE(data.length);
		const td = Buffer.concat([Buffer.from(type, 'ascii'), data]);
		const crc = Buffer.alloc(4); crc.writeUInt32BE(crc32(td) >>> 0);
		return Buffer.concat([len, td, crc]);
	};
	const ihdr = Buffer.alloc(13);
	ihdr.writeUInt32BE(width, 0); ihdr.writeUInt32BE(height, 4);
	ihdr[8] = 8; ihdr[9] = 6; ihdr[10] = 0; ihdr[11] = 0; ihdr[12] = 0;
	const raw = Buffer.alloc((width * 4 + 1) * height);
	for (let y = 0; y < height; y++) {
		raw[y * (width * 4 + 1)] = 0;
		rgba.copy(raw, y * (width * 4 + 1) + 1, y * width * 4, (y + 1) * width * 4);
	}
	return Buffer.concat([
		Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]),
		chunk('IHDR', ihdr), chunk('IDAT', deflateSync(raw, { level: 9 })), chunk('IEND', Buffer.alloc(0)),
	]);
}

const types = { '.html': 'text/html', '.js': 'text/javascript', '.mjs': 'text/javascript', '.json': 'application/json' };
const server = createServer((req, res) => {
	const path = normalize(decodeURIComponent(new URL(req.url, 'http://x').pathname)).replace(/^(\.\.[/\\])+/, '');
	const file = join(here, path === '/' ? 'page.html' : path);
	if (!file.startsWith(here) || !existsSync(file)) { res.writeHead(404); res.end(); return; }
	res.writeHead(200, { 'content-type': types[extname(file)] || 'application/octet-stream' });
	res.end(readFileSync(file));
});
await new Promise((r) => server.listen(0, '127.0.0.1', r));
const port = server.address().port;

const profile = mkdtempSync(join(tmpdir(), 'threep-oracle-'));
const browser = spawn(chromium, [
	'--headless=new', '--no-first-run', '--no-default-browser-check', '--disable-extensions',
	`--use-angle=${angle}`, ...(angle === 'swiftshader' ? ['--enable-unsafe-swiftshader'] : []), '--ignore-gpu-blocklist',
	'--force-device-scale-factor=1', `--user-data-dir=${profile}`, '--remote-debugging-port=0', 'about:blank',
], { stdio: ['ignore', 'ignore', 'pipe'] });

let stopped = false;
function stop(code) {
	if (stopped) return; stopped = true;
	try { browser.kill('SIGTERM'); } catch {}
	server.close();
	setTimeout(() => { try { rmSync(profile, { recursive: true, force: true }); } catch {} process.exit(code); }, 300);
}
const timer = setTimeout(() => { console.error('oracle: timed out'); stop(2); }, 120000);

const wsUrl = await new Promise((resolve, reject) => {
	let buf = '';
	browser.stderr.on('data', (d) => {
		buf += d.toString();
		const m = buf.match(/DevTools listening on (ws:\/\/\S+)/);
		if (m) resolve(m[1]);
	});
	browser.on('exit', (c) => reject(new Error(`chromium exited ${c}: ${buf}`)));
});

const targets = await (await fetch(wsUrl.replace('ws://', 'http://').replace(/\/devtools\/browser\/.*/, '/json/list'))).json();
const pageTarget = targets.find((t) => t.type === 'page');
const ws = new WebSocket(pageTarget.webSocketDebuggerUrl);
await new Promise((r) => ws.addEventListener('open', r, { once: true }));
let nextId = 1;
const pending = new Map();
ws.addEventListener('message', (ev) => {
	const msg = JSON.parse(ev.data);
	if (msg.id && pending.has(msg.id)) { pending.get(msg.id)(msg); pending.delete(msg.id); }
});
const send = (method, params = {}) => new Promise((resolve) => {
	const id = nextId++;
	pending.set(id, resolve);
	ws.send(JSON.stringify({ id, method, params }));
});
const evaluate = async (expression) => {
	const r = await send('Runtime.evaluate', { expression, awaitPromise: true, returnByValue: true });
	if (r.result.exceptionDetails) throw new Error(JSON.stringify(r.result.exceptionDetails));
	return r.result.result.value;
};

await send('Page.navigate', { url: `http://127.0.0.1:${port}/` });
for (let i = 0; i < 200 && !(await evaluate('window.oracleReady === true')); i++) await new Promise((r) => setTimeout(r, 50));
const names = only.length ? only : await evaluate('window.sceneNames');
const t0 = Date.now();
const result = await evaluate(`window.renderAll(${JSON.stringify(names)})`);
mkdirSync(outDir, { recursive: true });
for (const name of names) {
	const rgba = Buffer.from(result.images[name], 'base64');
	writeFileSync(join(outDir, `${name}.png`), png(512, 512, rgba));
}
const gl = await evaluate(`(() => {
	const g = document.createElement('canvas').getContext('webgl2');
	const e = g.getExtension('WEBGL_debug_renderer_info');
	return { renderer: g.getParameter(e ? e.UNMASKED_RENDERER_WEBGL : g.RENDERER), version: g.getParameter(g.VERSION) };
})()`);
const browserVersion = (await send('Browser.getVersion')).result.product;
writeFileSync(join(outDir, 'manifest.json'), JSON.stringify({
	three: `r${result.revision}`, angle, browser: browserVersion, gl_renderer: gl.renderer, gl_version: gl.version,
	size: [512, 512], antialias: false, scenes: names,
}, null, '\t') + '\n');
console.log(`gl: ${gl.renderer}`);
console.log(`three r${result.revision}: rendered ${names.length} scenes in ${Date.now() - t0} ms -> ${outDir}`);
clearTimeout(timer);
stop(0);
