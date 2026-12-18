// Benchmark scenes rendered with real Three.js r187.
//
// Every scene here has a twin in `packages/threep/oracle_scenes.pion` built with
// the same parameters through the ThreeP API. Change both together.

import * as THREE from 'three';
import { RoundedBoxGeometry } from 'three/examples/jsm/geometries/RoundedBoxGeometry.js';
import { HDRLoader } from 'three/examples/jsm/loaders/HDRLoader.js';
import { EffectComposer } from 'three/examples/jsm/postprocessing/EffectComposer.js';
import { RenderPass } from 'three/examples/jsm/postprocessing/RenderPass.js';
import { UnrealBloomPass } from 'three/examples/jsm/postprocessing/UnrealBloomPass.js';
import { OutputPass } from 'three/examples/jsm/postprocessing/OutputPass.js';
import { GLTFLoader } from 'three/examples/jsm/loaders/GLTFLoader.js';
import { MTLLoader } from 'three/examples/jsm/loaders/MTLLoader.js';
import { OBJLoader } from 'three/examples/jsm/loaders/OBJLoader.js';
import { STLLoader } from 'three/examples/jsm/loaders/STLLoader.js';

export const SIZE = 512;

// Khronos glTF 2.0 sample assets and OBJ/MTL/STL oracle assets (scenes/assets),
// parsed once by `prepare()` before any scene renders.
const GLB = {};
const ASSETS = {};
export async function prepare() {
	for (const name of ['BoxTextured', 'RiggedSimple']) {
		const bytes = await (await fetch(`/scenes/assets/${name}.glb`)).arrayBuffer();
		GLB[name] = await new GLTFLoader().parseAsync(bytes, '');
	}
	ASSETS.podiumMtl = await (await fetch('/scenes/assets/podium.mtl')).text();
	ASSETS.podiumObj = await (await fetch('/scenes/assets/podium.obj')).text();
	ASSETS.bracketStl = await (await fetch('/scenes/assets/bracket.stl')).arrayBuffer();
}

function camera(fov, x, y, z, tx = 0, ty = 0, tz = 0) {
	const cam = new THREE.PerspectiveCamera(fov, 1, 0.1, 100);
	cam.position.set(x, y, z);
	cam.lookAt(tx, ty, tz);
	return cam;
}

// Linear-filtered, repeating 64x64 RGBA8 data texture from an integer pixel function.
function dataTexture(fn, colorSpace = THREE.NoColorSpace) {
	const size = 64;
	const data = new Uint8Array(size * size * 4);
	for (let y = 0; y < size; y++) {
		for (let x = 0; x < size; x++) {
			const px = fn(x, y);
			data.set(px, (y * size + x) * 4);
		}
	}
	const tex = new THREE.DataTexture(data, size, size);
	tex.colorSpace = colorSpace;
	tex.wrapS = THREE.RepeatWrapping;
	tex.wrapT = THREE.RepeatWrapping;
	tex.magFilter = THREE.LinearFilter;
	tex.minFilter = THREE.LinearFilter;
	tex.needsUpdate = true;
	return tex;
}

// Tangent-space normal map: a 16-texel tent bump in x and y.
export function bumpNormal(x, y) {
	return [128 + ((x % 16) - 8) * 10, 128 + ((y % 16) - 8) * 10, 255, 255];
}

// Occlusion / roughness / metalness map: R 255, G a roughness ramp, B metal stripes.
export function ormPixel(x, y) {
	return [255, 40 + x * 3, ((y >> 3) & 1) === 1 ? 255 : 0, 255];
}

// Emissive map (sRGB): small bright squares on black.
export function emissivePixel(x, y) {
	return ((x & 15) < 6 && (y & 15) < 6) ? [255, 200, 80, 255] : [0, 0, 0, 255];
}

// Procedural RGBA8 texture: 8x8-texel checker cells, dark cells carry an RG gradient.
export function checkerData(size) {
	const data = new Uint8Array(size * size * 4);
	for (let y = 0; y < size; y++) {
		for (let x = 0; x < size; x++) {
			const i = (y * size + x) * 4;
			const odd = ((x >> 3) + (y >> 3)) & 1;
			if (odd === 1) {
				data[i] = 240; data[i + 1] = 236; data[i + 2] = 228;
			} else {
				data[i] = (x * 255 / (size - 1)) | 0;
				data[i + 1] = (y * 255 / (size - 1)) | 0;
				data[i + 2] = 96;
			}
			data[i + 3] = 255;
		}
	}
	return data;
}

// Procedural equirectangular sky (top-down rows, linear RGB): gradient sky and
// ground, a bright sun and a cyan light, arithmetic only so both sides agree to
// the bit. Encoded as Radiance RGBE exactly like pion-packages `rgbe::encode_rgbe`
// (the smallest exponent k with max <= 2^k, mantissas round(v * 255 / 2^k)),
// written flat; the decoded values are what both sides sample.
export const SKY_W = 128;
export const SKY_H = 64;
export function skyPixel(x, y) {
	const u = (x + 0.5) / SKY_W;
	const v = (y + 0.5) / SKY_H;
	let r, g, b;
	if (v < 0.5) {
		const t = (0.5 - v) * 2;
		r = 0.3 + 0.4 * t; g = 0.5 + 0.5 * t; b = 0.9 + 0.8 * t;
	} else {
		const t = (v - 0.5) * 2;
		r = 0.35 - 0.2 * t; g = 0.25 - 0.1 * t; b = 0.15 - 0.05 * t;
	}
	const du = u - 0.3, dv = v - 0.3;
	const sun = 40 / (1 + (du * du + dv * dv * 4) * 4000);
	const du2 = u - 0.75, dv2 = v - 0.4;
	const cyan = 8 / (1 + (du2 * du2 + dv2 * dv2) * 800);
	return [Math.fround(r + sun + 0.3 * cyan), Math.fround(g + 0.9 * sun + 0.8 * cyan), Math.fround(b + 0.7 * sun + cyan)];
}
function skyHDR() {
	const head = `#?RADIANCE\nFORMAT=32-bit_rle_rgbe\n\n-Y ${SKY_H} +X ${SKY_W}\n`;
	const bytes = new Uint8Array(head.length + SKY_W * SKY_H * 4);
	for (let i = 0; i < head.length; i++) bytes[i] = head.charCodeAt(i);
	const f64 = new Float64Array(1);
	const u64 = new BigUint64Array(f64.buffer);
	let o = head.length;
	for (let y = 0; y < SKY_H; y++) {
		for (let x = 0; x < SKY_W; x++) {
			const [r, g, b] = skyPixel(x, y).map((c) => (c > 0 ? c : 0));
			const d = Math.max(r, g, b);
			if (d === 0) { o += 4; continue; }
			f64[0] = d;
			const bits = u64[0];
			let k = Number((bits >> 52n) & 2047n) - 1023;
			if ((bits & 0xFFFFFFFFFFFFFn) !== 0n) k += 1;
			const s = Math.pow(2, -k) * 255;
			bytes[o] = Math.floor(r * s + 0.5);
			bytes[o + 1] = Math.floor(g * s + 0.5);
			bytes[o + 2] = Math.floor(b * s + 0.5);
			bytes[o + 3] = k + 128;
			o += 4;
		}
	}
	return bytes;
}

const scenes = {

	// Quadrants of pure red / green / blue and a linear-space gray ramp (vertex colors).
	'00_cal_rgb_ramp': () => {
		const scene = new THREE.Scene();
		const cam = new THREE.OrthographicCamera(-1, 1, 1, -1, 0.1, 10);
		cam.position.set(0, 0, 5);
		const quad = (color, x, y) => {
			const m = new THREE.Mesh(new THREE.PlaneGeometry(1, 1), new THREE.MeshBasicMaterial({ color }));
			m.position.set(x, y, 0);
			scene.add(m);
		};
		quad(0xff0000, -0.5, 0.5);
		quad(0x00ff00, 0.5, 0.5);
		quad(0x0000ff, -0.5, -0.5);
		const ramp = new THREE.PlaneGeometry(1, 1, 16, 1);
		const pos = ramp.attributes.position;
		const colors = new Float32Array(pos.count * 3);
		for (let i = 0; i < pos.count; i++) {
			const v = pos.getX(i) + 0.5;
			colors[i * 3] = v; colors[i * 3 + 1] = v; colors[i * 3 + 2] = v;
		}
		ramp.setAttribute('color', new THREE.BufferAttribute(colors, 3));
		const rm = new THREE.Mesh(ramp, new THREE.MeshBasicMaterial({ vertexColors: true }));
		rm.position.set(0.5, -0.5, 0);
		scene.add(rm);
		return { scene, camera: cam, clear: 0x000000, toneMapping: THREE.NoToneMapping };
	},

	// One white standard-material sphere lit by a single directional light.
	'00_cal_single_light': () => {
		const scene = new THREE.Scene();
		const sphere = new THREE.Mesh(
			new THREE.SphereGeometry(1, 64, 32),
			new THREE.MeshStandardMaterial({ color: 0xffffff, roughness: 0.5, metalness: 0.0 })
		);
		scene.add(sphere);
		const light = new THREE.DirectionalLight(0xffffff, 3.0);
		light.position.set(3, 4, 5);
		scene.add(light);
		return { scene, camera: camera(45, 0, 0, 3.2), clear: 0x101010, toneMapping: THREE.NoToneMapping };
	},

	'01_basic_box': () => {
		const scene = new THREE.Scene();
		const box = new THREE.Mesh(new THREE.BoxGeometry(1, 1, 1), new THREE.MeshBasicMaterial({ color: 0x3388ff }));
		box.rotation.set(0.4, 0.7, 0.0);
		scene.add(box);
		const small = new THREE.Mesh(new THREE.BoxGeometry(0.4, 0.4, 0.4), new THREE.MeshBasicMaterial({ color: 0xffaa22 }));
		small.position.set(0.9, 0.6, -0.4);
		small.rotation.set(0.2, -0.5, 0.3);
		scene.add(small);
		return { scene, camera: camera(50, 2, 2, 3), clear: 0x202830, toneMapping: THREE.NoToneMapping };
	},

	'02_transforms_geometries': () => {
		const scene = new THREE.Scene();
		const root = new THREE.Group();
		root.position.set(0, -0.2, 0);
		root.rotation.y = 0.3;
		scene.add(root);

		const plane = new THREE.PlaneGeometry(4, 4, 4, 4);
		const pos = plane.attributes.position;
		const colors = new Float32Array(pos.count * 3);
		for (let i = 0; i < pos.count; i++) {
			colors[i * 3] = (pos.getX(i) + 2) / 4;
			colors[i * 3 + 1] = 0.35;
			colors[i * 3 + 2] = (pos.getY(i) + 2) / 4;
		}
		plane.setAttribute('color', new THREE.BufferAttribute(colors, 3));
		const ground = new THREE.Mesh(plane, new THREE.MeshBasicMaterial({ vertexColors: true }));
		ground.rotation.x = -Math.PI / 2;
		ground.position.y = -0.5;
		root.add(ground);

		const sphere = new THREE.Mesh(new THREE.SphereGeometry(0.5, 32, 16), new THREE.MeshBasicMaterial({ color: 0xe04040 }));
		sphere.position.set(-1.2, 0, 0);
		sphere.scale.set(1, 0.8, 1);
		root.add(sphere);

		const torus = new THREE.Mesh(new THREE.TorusGeometry(0.4, 0.15, 16, 48), new THREE.MeshBasicMaterial({ color: 0x40c060 }));
		torus.quaternion.setFromAxisAngle(new THREE.Vector3(1, 1, 0).normalize(), 0.8);
		root.add(torus);

		const cyl = new THREE.Mesh(new THREE.CylinderGeometry(0.3, 0.3, 0.8, 24), new THREE.MeshBasicMaterial({ color: 0x4060e0 }));
		cyl.position.set(1.2, 0, 0);
		cyl.rotation.order = 'YXZ';
		cyl.rotation.set(0.3, 0.5, 0.1);
		cyl.scale.set(1, 1.2, 1);
		root.add(cyl);

		const sub = new THREE.Group();
		sub.position.set(0, 0, -1.2);
		sub.scale.setScalar(0.8);
		root.add(sub);
		const cone = new THREE.Mesh(new THREE.ConeGeometry(0.4, 0.9, 24), new THREE.MeshBasicMaterial({ color: 0xd0a020 }));
		cone.rotation.z = 0.2;
		sub.add(cone);

		return { scene, camera: camera(50, 0, 2.5, 4.5), clear: 0x181818, toneMapping: THREE.NoToneMapping };
	},

	'03_normal_material': () => {
		const scene = new THREE.Scene();
		const add = (geo, x, y, flat, rx = 0, ry = 0) => {
			const m = new THREE.Mesh(geo, new THREE.MeshNormalMaterial({ flatShading: flat }));
			m.position.set(x, y, 0);
			m.rotation.set(rx, ry, 0);
			scene.add(m);
		};
		add(new THREE.SphereGeometry(0.7, 48, 24), -1.1, -0.4, false);
		add(new THREE.TorusKnotGeometry(0.45, 0.15, 128, 16), 0, -0.4, false, 0.3, 0.2);
		add(new THREE.BoxGeometry(0.9, 0.9, 0.9), 1.1, -0.4, false, 0.5, 0.6);
		add(new THREE.IcosahedronGeometry(0.6, 1), -0.6, 0.9, true);
		add(new THREE.SphereGeometry(0.55, 16, 8), 0.6, 0.9, true, 0.2, 0.3);
		return { scene, camera: camera(50, 0, 0, 4.2), clear: 0x000000, toneMapping: THREE.NoToneMapping };
	},

	'04_textured_srgb': () => {
		const scene = new THREE.Scene();
		const tex = new THREE.DataTexture(checkerData(64), 64, 64);
		tex.colorSpace = THREE.SRGBColorSpace;
		tex.wrapS = THREE.RepeatWrapping;
		tex.wrapT = THREE.RepeatWrapping;
		tex.magFilter = THREE.LinearFilter;
		tex.minFilter = THREE.LinearFilter;
		tex.repeat.set(2, 2);
		tex.offset.set(0.25, 0.1);
		tex.needsUpdate = true;
		const plane = new THREE.Mesh(new THREE.PlaneGeometry(3, 3), new THREE.MeshBasicMaterial({ map: tex }));
		plane.rotation.x = -0.6;
		plane.position.set(-0.4, -0.2, 0);
		scene.add(plane);

		const tex2 = new THREE.DataTexture(checkerData(64), 64, 64);
		tex2.colorSpace = THREE.SRGBColorSpace;
		tex2.magFilter = THREE.NearestFilter;
		tex2.minFilter = THREE.NearestFilter;
		tex2.rotation = 0.3;
		tex2.center.set(0.5, 0.5);
		tex2.needsUpdate = true;
		const box = new THREE.Mesh(new THREE.BoxGeometry(0.9, 0.9, 0.9), new THREE.MeshBasicMaterial({ map: tex2, color: 0xffeedd }));
		box.position.set(1.0, 0.7, 0.5);
		box.rotation.set(0.4, 0.6, 0);
		scene.add(box);
		return { scene, camera: camera(50, 0, 0.5, 3.6), clear: 0x101418, toneMapping: THREE.NoToneMapping };
	},

	'05_lambert_multilight': () => {
		const scene = new THREE.Scene();
		const ground = new THREE.Mesh(new THREE.PlaneGeometry(6, 6), new THREE.MeshLambertMaterial({ color: 0x888888 }));
		ground.rotation.x = -Math.PI / 2;
		ground.position.y = -0.6;
		scene.add(ground);
		const sphere = new THREE.Mesh(new THREE.SphereGeometry(0.6, 48, 24), new THREE.MeshLambertMaterial({ color: 0xffffff }));
		sphere.position.set(-0.9, 0, 0);
		scene.add(sphere);
		const box = new THREE.Mesh(new THREE.BoxGeometry(0.9, 0.9, 0.9), new THREE.MeshLambertMaterial({ color: 0xff8844, emissive: 0x110000 }));
		box.position.set(0.9, -0.15, 0);
		box.rotation.set(0, 0.5, 0);
		scene.add(box);
		const torus = new THREE.Mesh(new THREE.TorusGeometry(0.5, 0.18, 24, 64), new THREE.MeshLambertMaterial({ color: 0x44aaff }));
		torus.position.set(0, 0.2, -1.2);
		scene.add(torus);

		scene.add(new THREE.AmbientLight(0x404040, 0.5));
		const hemi = new THREE.HemisphereLight(0x88aaff, 0x443322, 0.6);
		scene.add(hemi);
		const dir = new THREE.DirectionalLight(0xffffff, 1.5);
		dir.position.set(3, 5, 2);
		scene.add(dir);
		const point = new THREE.PointLight(0xff6633, 8, 0, 2);
		point.position.set(0, 1.2, 1.2);
		scene.add(point);
		const spot = new THREE.SpotLight(0x66ff66, 20, 0, 0.5, 0.3, 2);
		spot.position.set(-2, 3, 1);
		scene.add(spot);
		return { scene, camera: camera(50, 0, 2, 5), clear: 0x000000, toneMapping: THREE.NoToneMapping };
	},

	'06_phong_specular': () => {
		const scene = new THREE.Scene();
		const ground = new THREE.Mesh(new THREE.PlaneGeometry(8, 8), new THREE.MeshPhongMaterial({ color: 0x606060, shininess: 10 }));
		ground.rotation.x = -Math.PI / 2;
		ground.position.y = -0.7;
		scene.add(ground);
		const params = [
			{ x: -1.3, color: 0x2266cc, specular: 0xffffff, shininess: 5, emissive: 0x000000 },
			{ x: 0.0, color: 0xcc3322, specular: 0x888888, shininess: 30, emissive: 0x000000 },
			{ x: 1.3, color: 0x22aa44, specular: 0xffffff, shininess: 200, emissive: 0x220022 },
		];
		for (const p of params) {
			const m = new THREE.Mesh(new THREE.SphereGeometry(0.6, 48, 24), new THREE.MeshPhongMaterial({
				color: p.color, specular: p.specular, shininess: p.shininess, emissive: p.emissive,
			}));
			m.position.set(p.x, 0, 0);
			scene.add(m);
		}
		scene.add(new THREE.AmbientLight(0xffffff, 0.3));
		const dir = new THREE.DirectionalLight(0xffffff, 1.2);
		dir.position.set(-2, 4, 3);
		scene.add(dir);
		const point = new THREE.PointLight(0xffffff, 6, 0, 2);
		point.position.set(1.5, 1.5, 2);
		scene.add(point);
		return { scene, camera: camera(50, 0, 1.2, 4.5), clear: 0x000000, toneMapping: THREE.NoToneMapping };
	},

	'07_alpha_fog': () => {
		const scene = new THREE.Scene();
		scene.background = new THREE.Color(0x334455);
		scene.fog = new THREE.FogExp2(0x334455, 0.12);
		const ground = new THREE.Mesh(new THREE.PlaneGeometry(12, 12), new THREE.MeshBasicMaterial({ color: 0x88aa66 }));
		ground.rotation.x = -Math.PI / 2;
		ground.position.y = -1;
		scene.add(ground);
		const pillar = new THREE.Mesh(new THREE.BoxGeometry(0.5, 2, 0.5), new THREE.MeshBasicMaterial({ color: 0xdddddd }));
		pillar.position.set(1.6, 0, -3);
		scene.add(pillar);

		const s1 = new THREE.Mesh(new THREE.SphereGeometry(0.6, 32, 16), new THREE.MeshBasicMaterial({ color: 0xff4444, transparent: true, opacity: 0.5 }));
		s1.position.set(-0.8, 0, 0);
		scene.add(s1);
		const s2 = new THREE.Mesh(new THREE.SphereGeometry(0.6, 32, 16), new THREE.MeshBasicMaterial({ color: 0x4488ff, transparent: true, opacity: 0.6 }));
		s2.position.set(0.2, 0.1, -1.5);
		scene.add(s2);
		const add = new THREE.Mesh(new THREE.PlaneGeometry(1.4, 1.4), new THREE.MeshBasicMaterial({
			color: 0x886622, transparent: true, opacity: 0.8, blending: THREE.AdditiveBlending, depthWrite: false,
		}));
		add.position.set(0.6, 0.3, 0.8);
		scene.add(add);
		const box = new THREE.Mesh(new THREE.BoxGeometry(0.9, 0.9, 0.9), new THREE.MeshBasicMaterial({
			color: 0x44ff88, transparent: true, opacity: 0.4, side: THREE.DoubleSide,
		}));
		box.position.set(-0.2, -0.3, 1.6);
		box.rotation.set(0.5, 0.7, 0);
		scene.add(box);
		return { scene, camera: camera(50, 0, 1, 6), clear: 0x000000, toneMapping: THREE.NoToneMapping };
	},

	'08_pbr_direct_tonemap': () => {
		const scene = new THREE.Scene();
		const geo = new THREE.SphereGeometry(0.35, 48, 24);
		const roughness = [0.15, 0.5, 0.9];
		for (let row = 0; row < 3; row++) {
			for (let col = 0; col < 5; col++) {
				const m = new THREE.Mesh(geo, new THREE.MeshStandardMaterial({
					color: 0xcc8844, metalness: col / 4, roughness: roughness[row],
				}));
				m.position.set((col - 2) * 0.85, (1 - row) * 0.85, 0);
				scene.add(m);
			}
		}
		const dir = new THREE.DirectionalLight(0xffffff, 2.5);
		dir.position.set(2, 3, 4);
		scene.add(dir);
		scene.add(new THREE.HemisphereLight(0xbbddff, 0x332211, 1.0));
		return { scene, camera: camera(45, 0, 0, 6), clear: 0x202020, toneMapping: THREE.ACESFilmicToneMapping };
	},

	// PBR maps (normal, roughness, metalness, emissive) and MeshPhysicalMaterial layers.
	'09_pbr_maps_physical': () => {
		const scene = new THREE.Scene();
		const nrm = dataTexture(bumpNormal);
		const orm = dataTexture(ormPixel);
		const em = dataTexture(emissivePixel, THREE.SRGBColorSpace);
		const geo = new THREE.SphereGeometry(0.55, 64, 32);
		const add = (material, x, y) => {
			const m = new THREE.Mesh(geo, material);
			m.position.set(x, y, 0);
			scene.add(m);
		};
		add(new THREE.MeshStandardMaterial({
			color: 0xffffff, roughness: 1.0, metalness: 1.0, roughnessMap: orm, metalnessMap: orm, normalMap: nrm,
		}), -1.25, 0.65);
		add(new THREE.MeshStandardMaterial({
			color: 0x8899aa, roughness: 0.4, emissive: 0xffffff, emissiveMap: em, normalMap: nrm, normalScale: new THREE.Vector2(0.5, -0.5),
		}), 0.0, 0.65);
		add(new THREE.MeshPhysicalMaterial({
			color: 0xaa2222, roughness: 0.6, metalness: 0.0, clearcoat: 1.0, clearcoatRoughness: 0.1, normalMap: nrm,
		}), 1.25, 0.65);
		add(new THREE.MeshPhysicalMaterial({
			color: 0x223344, roughness: 0.8, sheen: 1.0, sheenColor: 0xff66aa, sheenRoughness: 0.5,
		}), -0.62, -0.6);
		add(new THREE.MeshPhysicalMaterial({
			color: 0x336633, roughness: 0.35, metalness: 0.2, ior: 2.0, specularIntensity: 0.8, specularColor: 0xffeecc,
		}), 0.62, -0.6);
		const dir = new THREE.DirectionalLight(0xffffff, 2.5);
		dir.position.set(3, 4, 5);
		scene.add(dir);
		const point = new THREE.PointLight(0xffffff, 6, 0, 2);
		point.position.set(-2, 1.5, 2);
		scene.add(point);
		scene.add(new THREE.HemisphereLight(0xaabbff, 0x332211, 0.6));
		return { scene, camera: camera(45, 0, 0.3, 5), clear: 0x101010, toneMapping: THREE.NoToneMapping };
	},

	// Directional + spot light shadows (PCFSoftShadowMap, drawn as PCFShadowMap in r187).
	'10_shadows_pcfsoft': () => {
		const scene = new THREE.Scene();
		const ground = new THREE.Mesh(new THREE.PlaneGeometry(8, 8), new THREE.MeshStandardMaterial({ color: 0x888888, roughness: 0.9 }));
		ground.rotation.x = -Math.PI / 2;
		ground.position.y = -0.6;
		ground.receiveShadow = true;
		scene.add(ground);
		const box = new THREE.Mesh(new THREE.BoxGeometry(0.8, 0.8, 0.8), new THREE.MeshStandardMaterial({ color: 0xdd6644, roughness: 0.5 }));
		box.position.set(-0.9, -0.2, 0);
		box.rotation.y = 0.4;
		box.castShadow = true;
		box.receiveShadow = true;
		scene.add(box);
		const sphere = new THREE.Mesh(new THREE.SphereGeometry(0.5, 48, 24), new THREE.MeshStandardMaterial({ color: 0x44aadd, roughness: 0.3 }));
		sphere.position.set(0.6, -0.1, 0.5);
		sphere.castShadow = true;
		sphere.receiveShadow = true;
		scene.add(sphere);
		const knot = new THREE.Mesh(new THREE.TorusKnotGeometry(0.3, 0.1, 96, 12), new THREE.MeshLambertMaterial({ color: 0x66dd66 }));
		knot.position.set(0.3, 0.7, -0.6);
		knot.castShadow = true;
		scene.add(knot);
		scene.add(new THREE.AmbientLight(0x404040, 0.4));
		const dir = new THREE.DirectionalLight(0xffffff, 2.0);
		dir.position.set(3, 5, 2);
		dir.castShadow = true;
		dir.shadow.camera.left = -4;
		dir.shadow.camera.right = 4;
		dir.shadow.camera.top = 4;
		dir.shadow.camera.bottom = -4;
		dir.shadow.camera.near = 0.5;
		dir.shadow.camera.far = 20;
		dir.shadow.camera.updateProjectionMatrix();
		dir.shadow.bias = -0.0005;
		dir.shadow.normalBias = 0.02;
		dir.shadow.radius = 3;
		scene.add(dir);
		const spot = new THREE.SpotLight(0xffeecc, 30, 0, 0.6, 0.3, 2);
		spot.position.set(-2.5, 4, 2.5);
		spot.castShadow = true;
		spot.shadow.bias = -0.0005;
		scene.add(spot);
		return {
			scene, camera: camera(45, 0, 3, 6), clear: 0x000000, toneMapping: THREE.NoToneMapping,
			shadowMap: { type: THREE.PCFSoftShadowMap },
		};
	},

	// CustomBlending that keeps the target's alpha, polygonOffset decals and the six
	// minification filters.
	'11_ibl_hdr_tonemapping': () => {
		const loader = new HDRLoader();
		const tex = new THREE.DataTexture();
		loader._applyTexData(tex, loader.parse(skyHDR().buffer));
		tex.mapping = THREE.EquirectangularReflectionMapping;
		const scene = new THREE.Scene();
		const top = new THREE.Mesh(new THREE.SphereGeometry(0.5, 48, 24), new THREE.MeshStandardMaterial({ color: 0xffffff, metalness: 1.0, roughness: 0.15 }));
		top.position.set(0, 1.15, 0);
		scene.add(top);
		const mid = new THREE.Mesh(new THREE.SphereGeometry(0.5, 48, 24), new THREE.MeshStandardMaterial({ color: 0xcc4444, metalness: 0.0, roughness: 0.5 }));
		scene.add(mid);
		const low = new THREE.Mesh(new THREE.SphereGeometry(0.5, 48, 24), new THREE.MeshPhysicalMaterial({ color: 0x44aa66, roughness: 0.8, clearcoat: 1.0, clearcoatRoughness: 0.1 }));
		low.position.set(0, -1.15, 0);
		scene.add(low);
		const cam = new THREE.PerspectiveCamera(45, 171 / 512, 0.1, 100);
		cam.position.set(0, 0, 5.2);
		cam.lookAt(0, 0, 0);
		const columns = [[0, 171, THREE.AgXToneMapping], [171, 170, THREE.NeutralToneMapping], [341, 171, THREE.ACESFilmicToneMapping]];
		return {
			scene, camera: cam, clear: 0x000000, toneMapping: THREE.NoToneMapping,
			render: (renderer) => {
				const pmrem = new THREE.PMREMGenerator(renderer);
				scene.environment = pmrem.fromEquirectangular(tex).texture;
				renderer.setScissorTest(true);
				for (const [x, w, tm] of columns) {
					renderer.toneMapping = tm;
					renderer.setViewport(x, 0, w, 512);
					renderer.setScissor(x, 0, w, 512);
					renderer.render(scene, cam);
				}
			},
		};
	},
	'12_instanced_geometries': () => {
		const scene = new THREE.Scene();
		const boxes = new THREE.InstancedMesh(new RoundedBoxGeometry(0.42, 0.42, 0.42, 3, 0.08), new THREE.MeshStandardMaterial({ roughness: 0.4, metalness: 0.1 }), 9);
		const m = new THREE.Matrix4();
		const q = new THREE.Quaternion();
		const colors = [0xe6194b, 0x3cb44b, 0xffe119, 0x4363d8, 0xf58231, 0x911eb4, 0x46f0f0, 0xf032e6, 0xbcf60c];
		for (let i = 0; i < 9; i++) {
			const x = (i % 3) - 1;
			const y = Math.floor(i / 3) - 1;
			q.setFromEuler(new THREE.Euler(0.3 * i, 0.5 + 0.2 * i, 0.1 * i));
			const s = 0.8 + 0.05 * i;
			m.compose(new THREE.Vector3(x * 0.55 - 0.9, y * 0.55 + 0.25, -0.3), q, new THREE.Vector3(s, s, s));
			boxes.setMatrixAt(i, m);
			boxes.setColorAt(i, new THREE.Color(colors[i]));
		}
		scene.add(boxes);
		const shape = new THREE.Shape();
		shape.moveTo(-0.4, -0.35);
		shape.lineTo(0.4, -0.35);
		shape.quadraticCurveTo(0.55, 0, 0.4, 0.35);
		shape.bezierCurveTo(0.15, 0.5, -0.15, 0.2, -0.4, 0.35);
		shape.lineTo(-0.4, -0.35);
		const hole = new THREE.Path();
		hole.absarc(0, 0, 0.12, 0, Math.PI * 2, true);
		shape.holes.push(hole);
		const extrude = new THREE.Mesh(new THREE.ExtrudeGeometry(shape, {
			depth: 0.25, steps: 1, curveSegments: 10, bevelEnabled: true, bevelThickness: 0.06, bevelSize: 0.05, bevelSegments: 3,
		}), new THREE.MeshStandardMaterial({ color: 0xd0a060, roughness: 0.35, metalness: 0.6 }));
		extrude.position.set(0.95, 0.55, 0);
		extrude.rotation.set(-0.4, -0.5, 0.1);
		scene.add(extrude);
		const path = new THREE.CatmullRomCurve3([
			new THREE.Vector3(-1.3, -1.2, 0.2), new THREE.Vector3(-0.6, -0.7, 0.6), new THREE.Vector3(0.1, -1.1, 0.4),
			new THREE.Vector3(0.7, -0.5, 0.1), new THREE.Vector3(1.4, -0.9, 0.5),
		]);
		const tube = new THREE.Mesh(new THREE.TubeGeometry(path, 96, 0.12, 12, false), new THREE.MeshPhongMaterial({ color: 0x40c0a0, shininess: 60 }));
		scene.add(tube);
		scene.add(new THREE.AmbientLight(0xffffff, 0.35));
		const dir = new THREE.DirectionalLight(0xffffff, 2.2);
		dir.position.set(2, 3, 4);
		scene.add(dir);
		const pt = new THREE.PointLight(0x88aaff, 4, 0, 2);
		pt.position.set(-1.5, 0.5, 1.5);
		scene.add(pt);
		return { scene, camera: camera(45, 0, 0, 4.2), clear: 0x101418, toneMapping: THREE.NoToneMapping };
	},
	'13_custom_blend_polygon_offset': () => {
		const scene = new THREE.Scene();
		const cam = new THREE.OrthographicCamera(-1, 1, 1, -1, 0.1, 10);
		cam.position.set(0, 0, 5);
		const base = new THREE.Mesh(new THREE.PlaneGeometry(1.2, 1.0), new THREE.MeshBasicMaterial({ color: 0x808080 }));
		base.position.set(-0.3, 0.45, 0);
		scene.add(base);
		const decal = new THREE.Mesh(new THREE.PlaneGeometry(0.5, 0.4, 3, 2), new THREE.MeshBasicMaterial({
			color: 0xff8800, polygonOffset: true, polygonOffsetFactor: -1, polygonOffsetUnits: -4,
		}));
		decal.position.set(-0.45, 0.55, 0);
		scene.add(decal);
		const blend = (color, x, y, equation) => {
			const m = new THREE.Mesh(new THREE.PlaneGeometry(0.6, 0.5), new THREE.MeshBasicMaterial({
				color, transparent: true, opacity: 0.6, blending: THREE.CustomBlending,
				blendSrc: THREE.SrcAlphaFactor, blendDst: THREE.OneMinusSrcAlphaFactor,
				blendSrcAlpha: THREE.ZeroFactor, blendDstAlpha: THREE.OneFactor, blendEquation: equation,
			}));
			m.position.set(x, y, 0.1);
			scene.add(m);
		};
		blend(0x22ccff, 0.25, 0.65, THREE.AddEquation);
		blend(0xffcc22, 0.55, 0.25, THREE.ReverseSubtractEquation);
		blend(0xcc22ff, 0.7, 0.75, THREE.MaxEquation);
		const filters = [
			THREE.NearestFilter, THREE.LinearFilter, THREE.NearestMipmapNearestFilter,
			THREE.LinearMipmapNearestFilter, THREE.NearestMipmapLinearFilter, THREE.LinearMipmapLinearFilter,
		];
		filters.forEach((f, i) => {
			const tex = new THREE.DataTexture(checkerData(64), 64, 64);
			tex.wrapS = THREE.RepeatWrapping;
			tex.wrapT = THREE.RepeatWrapping;
			tex.repeat.set(2, 2);
			tex.magFilter = THREE.LinearFilter;
			tex.minFilter = f;
			tex.generateMipmaps = true;
			tex.needsUpdate = true;
			const m = new THREE.Mesh(new THREE.PlaneGeometry(0.3, 0.8), new THREE.MeshBasicMaterial({ map: tex }));
			m.position.set(-0.825 + i * 0.33, -0.55, 0);
			m.rotation.x = -1.3;
			scene.add(m);
		});
		return { scene, camera: cam, clear: 0x203040, clearAlpha: 0.5, toneMapping: THREE.NoToneMapping };
	},
	'14_shader_material_glsl': () => {
		const scene = new THREE.Scene();
		const tex = new THREE.DataTexture(checkerData(64), 64, 64);
		tex.wrapS = THREE.RepeatWrapping;
		tex.wrapT = THREE.RepeatWrapping;
		tex.magFilter = THREE.LinearFilter;
		// No mipmaps: the sphere's silhouette quads would pick their level from coarse
		// derivatives, which differ between bottom-up and top-down rasterization.
		tex.minFilter = THREE.LinearFilter;
		tex.needsUpdate = true;
		// Lit, textured, displaced sphere: built-in uniforms, varyings, defines, an include.
		const sphere = new THREE.Mesh(new THREE.SphereGeometry(0.7, 48, 24), new THREE.ShaderMaterial({
			uniforms: {
				map: { value: tex },
				tint: { value: new THREE.Color(0xffcc88) },
				time: { value: 0.75 },
				lightDir: { value: new THREE.Vector3(0.5, 0.8, 0.6).normalize() },
			},
			defines: { STRIPES: 6 },
			vertexShader: [
				'uniform float time;',
				'varying vec2 vUv;',
				'varying vec3 vNormal;',
				'void main() {',
				'	vUv = uv;',
				'	vNormal = normalize( normalMatrix * normal );',
				'	vec3 p = position + normal * 0.03 * sin( time * 4.0 + position.y * 10.0 );',
				'	gl_Position = projectionMatrix * modelViewMatrix * vec4( p, 1.0 );',
				'}',
			].join('\n'),
			fragmentShader: [
				'uniform sampler2D map;',
				'uniform vec3 tint;',
				'uniform vec3 lightDir;',
				'uniform float time;',
				'varying vec2 vUv;',
				'varying vec3 vNormal;',
				'void main() {',
				'	vec3 l = normalize( ( viewMatrix * vec4( lightDir, 0.0 ) ).xyz );',
				'	float d = max( dot( normalize( vNormal ), l ), 0.0 );',
				'	vec3 c = texture2D( map, vUv * 2.0 ).rgb * tint * ( 0.25 + 0.75 * d );',
				'	float s = step( 0.5, fract( vUv.y * float( STRIPES ) + time ) );',
				'	gl_FragColor = vec4( c * ( 0.85 + 0.15 * s ), 1.0 );',
				'	#include <colorspace_fragment>',
				'}',
			].join('\n'),
		}));
		sphere.position.set(-1.0, 0.75, 0);
		scene.add(sphere);
		// InstancedMesh: instanceMatrix, instanceColor and gl_FragCoord.
		const boxes = new THREE.InstancedMesh(new THREE.BoxGeometry(0.3, 0.3, 0.3), new THREE.ShaderMaterial({
			vertexShader: [
				'varying vec3 vColor;',
				'void main() {',
				'	vColor = instanceColor;',
				'	gl_Position = projectionMatrix * modelViewMatrix * instanceMatrix * vec4( position, 1.0 );',
				'}',
			].join('\n'),
			fragmentShader: [
				'varying vec3 vColor;',
				'void main() {',
				'	gl_FragColor = vec4( vColor * ( 0.4 + 0.6 * gl_FragCoord.y / 512.0 ), 1.0 );',
				'}',
			].join('\n'),
		}), 6);
		const m = new THREE.Matrix4();
		const q = new THREE.Quaternion();
		const colors = [0xff4040, 0x40ff40, 0x4040ff, 0xffff40, 0xff40ff, 0x40ffff];
		for (let i = 0; i < 6; i++) {
			q.setFromEuler(new THREE.Euler(0.4 * i, 0.3 + 0.5 * i, 0.2));
			m.compose(new THREE.Vector3(0.55 + (i % 3) * 0.45, 0.45 + Math.floor(i / 3) * 0.5, 0), q, new THREE.Vector3(1, 1, 1));
			boxes.setMatrixAt(i, m);
			boxes.setColorAt(i, new THREE.Color(colors[i]));
		}
		scene.add(boxes);
		// Points: gl_PointSize and gl_PointCoord.
		const pts = [];
		for (let i = 0; i < 40; i++) {
			const a = i * 0.5;
			const r = 0.15 + i * 0.012;
			pts.push(r * Math.cos(a), -0.7 + r * Math.sin(a), 0.2);
		}
		const pgeo = new THREE.BufferGeometry();
		pgeo.setAttribute('position', new THREE.Float32BufferAttribute(pts, 3));
		const points = new THREE.Points(pgeo, new THREE.ShaderMaterial({
			vertexShader: [
				'varying float vK;',
				'void main() {',
				'	vK = position.x * 2.0 + 0.5;',
				'	gl_PointSize = 9.0 + 5.0 * position.y + 6.0;',
				'	gl_Position = projectionMatrix * modelViewMatrix * vec4( position, 1.0 );',
				'}',
			].join('\n'),
			fragmentShader: [
				'varying float vK;',
				'void main() {',
				'	vec2 c = gl_PointCoord - vec2( 0.5 );',
				'	if ( dot( c, c ) > 0.25 ) discard;',
				'	gl_FragColor = vec4( gl_PointCoord.x, clamp( vK, 0.0, 1.0 ), gl_PointCoord.y, 1.0 );',
				'}',
			].join('\n'),
		}));
		scene.add(points);
		// RawShaderMaterial with a custom per-vertex attribute.
		const plane = new THREE.PlaneGeometry(1.0, 0.7, 4, 3);
		const shade = [];
		for (let i = 0; i < plane.attributes.position.count; i++) shade.push((i * 7 % 11) / 10);
		plane.setAttribute('shade', new THREE.Float32BufferAttribute(shade, 1));
		const raw = new THREE.Mesh(plane, new THREE.RawShaderMaterial({
			uniforms: { colorA: { value: new THREE.Color(0x2040a0) }, colorB: { value: new THREE.Color(0xf0a020) } },
			vertexShader: [
				'precision highp float;',
				'uniform mat4 modelViewMatrix;',
				'uniform mat4 projectionMatrix;',
				'attribute vec3 position;',
				'attribute float shade;',
				'varying float vShade;',
				'void main() {',
				'	vShade = shade;',
				'	gl_Position = projectionMatrix * modelViewMatrix * vec4( position, 1.0 );',
				'}',
			].join('\n'),
			fragmentShader: [
				'precision highp float;',
				'uniform vec3 colorA;',
				'uniform vec3 colorB;',
				'varying float vShade;',
				'void main() {',
				'	gl_FragColor = vec4( mix( colorA, colorB, vShade ), 1.0 );',
				'}',
			].join('\n'),
			side: THREE.DoubleSide,
		}));
		raw.position.set(-1.1, -0.85, 0);
		raw.rotation.set(-0.3, 0.4, 0);
		scene.add(raw);
		// InstancedBufferGeometry with a per-instance offset attribute.
		const quad = new THREE.InstancedBufferGeometry().copy(new THREE.PlaneGeometry(0.22, 0.22));
		quad.setAttribute('offset', new THREE.InstancedBufferAttribute(new Float32Array([0, 0, 0, 0.3, 0.1, 0, 0.6, 0.25, 0, 0.15, -0.3, 0, 0.45, -0.25, 0]), 3));
		quad.instanceCount = 5;
		const quads = new THREE.Mesh(quad, new THREE.ShaderMaterial({
			uniforms: { color: { value: new THREE.Color(0x80e0ff) } },
			vertexShader: [
				'attribute vec3 offset;',
				'varying vec2 vUv;',
				'void main() {',
				'	vUv = uv;',
				'	gl_Position = projectionMatrix * modelViewMatrix * vec4( position + offset, 1.0 );',
				'}',
			].join('\n'),
			fragmentShader: [
				'uniform vec3 color;',
				'varying vec2 vUv;',
				'void main() {',
				'	gl_FragColor = vec4( color * ( 0.5 + 0.5 * vUv.x ), 1.0 );',
				'}',
			].join('\n'),
		}));
		quads.position.set(0.75, -0.75, 0);
		scene.add(quads);
		return { scene, camera: camera(45, 0, 0, 4.2), clear: 0x182028, toneMapping: THREE.NoToneMapping };
	},

	// EffectComposer: RenderPass (half-float target), UnrealBloomPass (high pass, five
	// blur mips, composite) and OutputPass (ACES Filmic + sRGB).
	'15_unreal_bloom': () => {
		const scene = new THREE.Scene();
		const box = new THREE.Mesh(new THREE.BoxGeometry(0.9, 0.9, 0.9), new THREE.MeshStandardMaterial({
			color: 0x222222, emissive: 0xff6020, emissiveIntensity: 2.0, roughness: 0.6,
		}));
		box.position.set(-0.9, 0.25, 0);
		box.rotation.set(0.4, 0.6, 0);
		scene.add(box);
		const sphere = new THREE.Mesh(new THREE.SphereGeometry(0.45, 48, 24), new THREE.MeshBasicMaterial({ color: 0x60c0ff }));
		sphere.position.set(0.9, 0.25, 0);
		scene.add(sphere);
		const torus = new THREE.Mesh(new THREE.TorusGeometry(0.35, 0.1, 16, 48), new THREE.MeshStandardMaterial({ color: 0x6080a0, roughness: 0.4 }));
		torus.position.set(0, -0.15, 0.4);
		torus.rotation.set(1.1, 0, 0);
		scene.add(torus);
		const ground = new THREE.Mesh(new THREE.PlaneGeometry(4, 2), new THREE.MeshStandardMaterial({ color: 0x404850, roughness: 0.8 }));
		ground.position.set(0, -0.65, 0);
		ground.rotation.set(-Math.PI / 2, 0, 0);
		scene.add(ground);
		const dotGeo = new THREE.SphereGeometry(0.06, 16, 8);
		const dotMat = new THREE.MeshBasicMaterial({ color: 0xffffff });
		for (let i = 0; i < 3; i++) {
			const dot = new THREE.Mesh(dotGeo, dotMat);
			dot.position.set(-0.6 + i * 0.6, 1.05, -0.3);
			scene.add(dot);
		}
		const dir = new THREE.DirectionalLight(0xffffff, 1.5);
		dir.position.set(1, 2, 3);
		scene.add(dir);
		scene.add(new THREE.AmbientLight(0xffffff, 0.3));
		const cam = camera(45, 0, 0.6, 4.5);
		return {
			scene, camera: cam, clear: 0x050608, toneMapping: THREE.ACESFilmicToneMapping,
			render: (renderer) => {
				const composer = new EffectComposer(renderer);
				composer.addPass(new RenderPass(scene, cam));
				composer.addPass(new UnrealBloomPass(new THREE.Vector2(SIZE, SIZE), 0.5, 0.1, 0.6));
				composer.addPass(new OutputPass());
				composer.render(0);
			},
		};
	},

	// Line, LineSegments (vertex colors), LineLoop and Sprites (map, rotation, opacity,
	// sizeAttenuation off) mixed with a mesh: depth tests both ways and sprite sorting.
	'16_lines_sprites': () => {
		const scene = new THREE.Scene();
		const box = new THREE.Mesh(new THREE.BoxGeometry(1, 1, 1), new THREE.MeshNormalMaterial());
		box.rotation.set(0.5, 0.7, 0);
		scene.add(box);
		const wave = [];
		for (let i = 0; i < 64; i++) wave.push(-2 + i * 4 / 63, 0.9 * Math.sin(i * 0.3), 0.6 * Math.cos(i * 0.2));
		const waveGeo = new THREE.BufferGeometry();
		waveGeo.setAttribute('position', new THREE.Float32BufferAttribute(wave, 3));
		scene.add(new THREE.Line(waveGeo, new THREE.LineBasicMaterial({ color: 0xffcc00 })));
		const burst = [];
		const burstColors = [];
		for (let i = 0; i < 24; i++) {
			const a = i * Math.PI / 12;
			burst.push(0.15 * Math.cos(a), 0.15 * Math.sin(a), 0, 0.6 * Math.cos(a), 0.6 * Math.sin(a), 0.2);
			burstColors.push(1, 1, 1, 0.2 + 0.8 * (i % 3) / 2, 0.9 - 0.03 * i, 0.3 + 0.025 * i);
		}
		const burstGeo = new THREE.BufferGeometry();
		burstGeo.setAttribute('position', new THREE.Float32BufferAttribute(burst, 3));
		burstGeo.setAttribute('color', new THREE.Float32BufferAttribute(burstColors, 3));
		const segments = new THREE.LineSegments(burstGeo, new THREE.LineBasicMaterial({ vertexColors: true }));
		segments.position.set(1.4, -0.8, 0);
		scene.add(segments);
		const ring = [];
		for (let i = 0; i < 32; i++) ring.push(0.5 * Math.cos(i * Math.PI / 16), 0.5 * Math.sin(i * Math.PI / 16), 0);
		const ringGeo = new THREE.BufferGeometry();
		ringGeo.setAttribute('position', new THREE.Float32BufferAttribute(ring, 3));
		const loop = new THREE.LineLoop(ringGeo, new THREE.LineBasicMaterial({ color: 0xff4080 }));
		loop.position.set(-1.4, -0.8, 0.3);
		loop.rotation.set(0.6, 0, 0);
		scene.add(loop);
		const textured = new THREE.Sprite(new THREE.SpriteMaterial({ map: dataTexture(emissivePixel, THREE.SRGBColorSpace) }));
		textured.position.set(-1.2, 0.8, 0.5);
		textured.scale.set(0.8, 0.8, 1);
		scene.add(textured);
		const front = new THREE.Sprite(new THREE.SpriteMaterial({ color: 0xff8040, opacity: 0.6, rotation: 0.5 }));
		front.position.set(0.3, 0.2, 0.8);
		front.scale.set(0.9, 0.5, 1);
		scene.add(front);
		const behind = new THREE.Sprite(new THREE.SpriteMaterial({ color: 0x80ff80 }));
		behind.position.set(0.2, -0.1, -1.0);
		behind.scale.set(1.2, 1.2, 1);
		scene.add(behind);
		const fixed = new THREE.Sprite(new THREE.SpriteMaterial({ color: 0x8080ff, sizeAttenuation: false }));
		fixed.position.set(1.4, 0.9, 0);
		fixed.scale.set(0.06, 0.06, 1);
		fixed.center.set(0, 0);
		scene.add(fixed);
		return { scene, camera: camera(45, 0, 0.5, 5), clear: 0x101418, toneMapping: THREE.NoToneMapping };
	},

	// glTF 2.0 PBR: BoxTextured.glb (embedded PNG base color, sampler with mipmaps,
	// node matrix) through GLTFLoader, lit by a directional and a hemisphere light.
	'17_gltf_pbr': () => {
		const scene = new THREE.Scene();
		const gltf = GLB.BoxTextured;
		gltf.scene.rotation.set(0.4, 0.7, 0);
		gltf.scene.scale.set(1.6, 1.6, 1.6);
		scene.add(gltf.scene);
		const dir = new THREE.DirectionalLight(0xffffff, 2.0);
		dir.position.set(2, 4, 3);
		scene.add(dir);
		scene.add(new THREE.HemisphereLight(0xddeeff, 0x302820, 0.8));
		return { scene, camera: camera(40, 0, 0.4, 4.5), clear: 0x1a1d22, toneMapping: THREE.NoToneMapping };
	},

	// glTF 2.0 skinning: RiggedSimple.glb (two bones, LINEAR translation / rotation /
	// scale channels) posed by AnimationMixer.setTime(1.25) and drawn with GPU skinning.
	'18_gltf_skinned_anim': () => {
		const scene = new THREE.Scene();
		const gltf = GLB.RiggedSimple;
		const mixer = new THREE.AnimationMixer(gltf.scene);
		mixer.clipAction(gltf.animations[0]).play();
		mixer.setTime(1.25);
		scene.add(gltf.scene);
		const dir = new THREE.DirectionalLight(0xffffff, 2.5);
		dir.position.set(3, 5, 8);
		scene.add(dir);
		scene.add(new THREE.HemisphereLight(0xffffff, 0x404040, 0.6));
		return { scene, camera: camera(40, 6, 2, 14), clear: 0x22252a, toneMapping: THREE.NoToneMapping };
	},

	// Wavefront OBJ + MTL: multi-material podium + gold collar (quads, computed
	// normals) + emerald octahedron gem (explicit normals and UVs) loaded through
	// MTLLoader + OBJLoader from the exact same bytes as ThreeP.
	'19_obj_mtl': () => {
		const scene = new THREE.Scene();
		const materials = new MTLLoader().parse(ASSETS.podiumMtl, '');
		materials.preload();
		const group = new OBJLoader().setMaterials(materials).parse(ASSETS.podiumObj);
		group.rotation.set(0.18, 0.55, 0.0);
		scene.add(group);
		const dir = new THREE.DirectionalLight(0xffffff, 2.2);
		dir.position.set(2.5, 4.0, 3.5);
		scene.add(dir);
		scene.add(new THREE.HemisphereLight(0xd8e8ff, 0x382820, 0.7));
		return { scene, camera: camera(40, 0, 0.45, 4.2), clear: 0x181c24, toneMapping: THREE.NoToneMapping };
	},

	// Binary STL (with a "solid " 80-byte header) loaded through STLLoader from the
	// exact same bytes as ThreeP, shaded with MeshStandardMaterial.
	'20_stl_binary': () => {
		const scene = new THREE.Scene();
		const geom = new STLLoader().parse(ASSETS.bracketStl);
		const mat = new THREE.MeshStandardMaterial({ color: 0x5c8fd6, metalness: 0.45, roughness: 0.32 });
		const mesh = new THREE.Mesh(geom, mat);
		mesh.rotation.set(0.55, 0.42, 0.15);
		scene.add(mesh);
		const dir = new THREE.DirectionalLight(0xffffff, 2.4);
		dir.position.set(2.2, 3.8, 3.0);
		scene.add(dir);
		scene.add(new THREE.HemisphereLight(0xe4eeff, 0x26242c, 0.75));
		return { scene, camera: camera(40, 0, 0.25, 3.8), clear: 0x161a20, toneMapping: THREE.NoToneMapping };
	},
};

export const SCENE_NAMES = Object.keys(scenes);

// Renders one scene and returns its pixels top-down as RGBA8. A scene may set
// `clearAlpha`, `shadowMap` ({ type }) and its own `render(renderer)` (several
// viewports, PMREM generation, ...).
export function renderScene(renderer, name) {
	const s = scenes[name]();
	renderer.toneMapping = s.toneMapping;
	renderer.toneMappingExposure = 1.0;
	renderer.setClearColor(s.clear, s.clearAlpha === undefined ? 1 : s.clearAlpha);
	if (s.shadowMap) {
		renderer.shadowMap.enabled = true;
		renderer.shadowMap.type = s.shadowMap.type;
	}
	if (s.render) s.render(renderer);
	else renderer.render(s.scene, s.camera);
	const gl = renderer.getContext();
	const raw = new Uint8Array(SIZE * SIZE * 4);
	gl.readPixels(0, 0, SIZE, SIZE, gl.RGBA, gl.UNSIGNED_BYTE, raw);
	const out = new Uint8Array(SIZE * SIZE * 4);
	const row = SIZE * 4;
	for (let y = 0; y < SIZE; y++) out.set(raw.subarray((SIZE - 1 - y) * row, (SIZE - y) * row), y * row);
	return out;
}
