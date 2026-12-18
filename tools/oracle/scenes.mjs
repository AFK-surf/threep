// Benchmark scenes rendered with real Three.js r187.
//
// Every scene here has a twin in `packages/threep/oracle_scenes.pion` built with
// the same parameters through the ThreeP API. Change both together.

import * as THREE from 'three';

export const SIZE = 512;

function camera(fov, x, y, z, tx = 0, ty = 0, tz = 0) {
	const cam = new THREE.PerspectiveCamera(fov, 1, 0.1, 100);
	cam.position.set(x, y, z);
	cam.lookAt(tx, ty, tz);
	return cam;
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
};

export const SCENE_NAMES = Object.keys(scenes);

// Renders one scene and returns its pixels top-down as RGBA8.
export function renderScene(renderer, name) {
	const s = scenes[name]();
	renderer.toneMapping = s.toneMapping;
	renderer.toneMappingExposure = 1.0;
	renderer.setClearColor(s.clear, 1);
	renderer.render(s.scene, s.camera);
	const gl = renderer.getContext();
	const raw = new Uint8Array(SIZE * SIZE * 4);
	gl.readPixels(0, 0, SIZE, SIZE, gl.RGBA, gl.UNSIGNED_BYTE, raw);
	const out = new Uint8Array(SIZE * SIZE * 4);
	const row = SIZE * 4;
	for (let y = 0; y < SIZE; y++) out.set(raw.subarray((SIZE - 1 - y) * row, (SIZE - y) * row), y * row);
	return out;
}
