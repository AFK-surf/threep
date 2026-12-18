// Prints vertex / index counts and FNV-1a hashes (float32 bits of position, normal,
// uv, then indices and groups) of the M2 geometries for packages/geometries tests.
import * as THREE from 'three';
import { RoundedBoxGeometry } from 'three/examples/jsm/geometries/RoundedBoxGeometry.js';
function fnv(g) {
  let h = 0x811c9dc5n;
  const mix = (v) => { h = ((h ^ (BigInt(v) & 0xFFFFFFFFn)) * 0x01000193n) & 0xFFFFFFFFn; };
  for (const name of ['position', 'normal', 'uv']) {
    const a = g.attributes[name].array;
    const f = new Float32Array(a); const u = new Uint32Array(f.buffer);
    for (const x of u) mix(x);
  }
  if (g.index) for (const i of g.index.array) mix(i);
  for (const gr of g.groups) { mix(gr.start); mix(gr.count); mix(gr.materialIndex ?? 0); }
  return h;
}
const out = (n, g) => console.log(n, g.attributes.position.count, g.index ? g.index.count : 0, String(fnv(g)) + 'L');
const shape = () => {
  const s = new THREE.Shape();
  s.moveTo(-0.5, -0.4); s.lineTo(0.5, -0.4); s.quadraticCurveTo(0.7, 0, 0.5, 0.4);
  s.bezierCurveTo(0.2, 0.6, -0.2, 0.2, -0.5, 0.4); s.lineTo(-0.5, -0.4);
  const h = new THREE.Path(); h.absarc(0, 0, 0.15, 0, Math.PI * 2, true); s.holes.push(h);
  return s;
};
out('extrude_bevel', new THREE.ExtrudeGeometry(shape(), { depth: 0.4, steps: 2, curveSegments: 8, bevelEnabled: true, bevelThickness: 0.1, bevelSize: 0.08, bevelSegments: 3 }));
out('extrude_flat', new THREE.ExtrudeGeometry(shape(), { depth: 0.3, bevelEnabled: false }));
out('extrude_default', new THREE.ExtrudeGeometry(new THREE.Shape([new THREE.Vector2(0.5, 0.5), new THREE.Vector2(-0.5, 0.5), new THREE.Vector2(-0.5, -0.5), new THREE.Vector2(0.5, -0.5)])));
const pts = [new THREE.Vector3(-1, 0, 0), new THREE.Vector3(-0.4, 0.6, 0.2), new THREE.Vector3(0.2, -0.3, 0.5), new THREE.Vector3(0.8, 0.4, -0.2), new THREE.Vector3(1.1, 0, 0.3)];
out('tube', new THREE.TubeGeometry(new THREE.CatmullRomCurve3(pts), 32, 0.2, 8, false));
out('tube_closed_chordal', new THREE.TubeGeometry(new THREE.CatmullRomCurve3(pts, true, 'chordal'), 40, 0.1, 6, true));
out('tube_catmullrom', new THREE.TubeGeometry(new THREE.CatmullRomCurve3(pts, false, 'catmullrom', 0.3), 16, 0.3, 5, false));
const ep = new THREE.CatmullRomCurve3([new THREE.Vector3(0, 0, 0), new THREE.Vector3(0.3, 0.5, 1), new THREE.Vector3(0, 1, 2)]);
const sq = new THREE.Shape(); sq.moveTo(-0.1, -0.1); sq.lineTo(0.1, -0.1); sq.lineTo(0.1, 0.1); sq.lineTo(-0.1, 0.1);
out('extrude_path', new THREE.ExtrudeGeometry(sq, { steps: 10, extrudePath: ep }));
out('rounded_box', new RoundedBoxGeometry(1, 1.2, 0.8, 3, 0.15));
out('rounded_box_default', new RoundedBoxGeometry());
// earcut with many points (hashed z-order path)
const ring = []; for (let i = 0; i < 100; i++) { const a = i / 100 * Math.PI * 2; const r = 1 + 0.3 * Math.sin(5 * a); ring.push(r * Math.cos(a), r * Math.sin(a)); }
const hole = []; for (let i = 0; i < 12; i++) { const a = -i / 12 * Math.PI * 2; hole.push(0.3 * Math.cos(a) + 0.1, 0.3 * Math.sin(a)); }
const tri = (THREE.ShapeUtils.triangulateShape(ring.reduce((o,_,i)=> i%2?o:[...o,new THREE.Vector2(ring[i],ring[i+1])],[]), [hole.reduce((o,_,i)=> i%2?o:[...o,new THREE.Vector2(hole[i],hole[i+1])],[])]).flat());
let h = 0x811c9dc5n; for (const v of tri) h = ((h ^ BigInt(v)) * 0x01000193n) & 0xFFFFFFFFn; console.log('earcut', tri.length, String(h) + 'L');
