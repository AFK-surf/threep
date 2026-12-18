// Regenerates packages/renderer/src/glsl_chunks.pion from three@0.187.0:
//   node gen_glsl_chunks.mjs > ../../packages/renderer/src/glsl_chunks.pion && pionc fmt ../../packages/renderer
import * as THREE from 'three';
import { ShaderChunk } from 'three';
const rawLines = (s) => s.split('\n').map((l) => '#|' + l).join('\n');
const out = [];
out.push('///| Three.js r187 GLSL the `ShaderMaterial` prefix carries (generated from the pinned');
out.push('///| `three@0.187.0`: `ShaderChunk.common`, `colorspace_pars_fragment`, `tonemapping_pars_fragment`,');
out.push('///| `colorspace_fragment`, `tonemapping_fragment` and `WebGLProgram` getTexelEncodingFunction /');
out.push('///| getLuminanceFunction for the default working color space).');
out.push('');
const emit = (name, text) => { out.push(`let ${name} : String =`); out.push(rawLines(text)); out.push(''); };
emit('CHUNK_COMMON', ShaderChunk.common);
emit('CHUNK_COLORSPACE_PARS_FRAGMENT', ShaderChunk.colorspace_pars_fragment);
emit('CHUNK_TONEMAPPING_PARS_FRAGMENT', ShaderChunk.tonemapping_pars_fragment);
emit('CHUNK_COLORSPACE_FRAGMENT', ShaderChunk.colorspace_fragment);
emit('CHUNK_TONEMAPPING_FRAGMENT', ShaderChunk.tonemapping_fragment);
const m = new THREE.Matrix3();
THREE.ColorManagement._getMatrix(m, THREE.ColorManagement.workingColorSpace, THREE.SRGBColorSpace);
const mat = `mat3( ${m.elements.map((v) => v.toFixed(4))} )`;
emit('ENCODE_SRGB', `vec4 linearToOutputTexel( vec4 value ) {\n\treturn sRGBTransferOETF( vec4( ${mat} * value.rgb, value.a ) );\n}`);
THREE.ColorManagement._getMatrix(m, THREE.ColorManagement.workingColorSpace, THREE.LinearSRGBColorSpace);
const mat2 = `mat3( ${m.elements.map((v) => v.toFixed(4))} )`;
emit('ENCODE_LINEAR', `vec4 linearToOutputTexel( vec4 value ) {\n\treturn LinearTransferOETF( vec4( ${mat2} * value.rgb, value.a ) );\n}`);
const v = new THREE.Vector3(); THREE.ColorManagement.getLuminanceCoefficients(v);
emit('LUMINANCE', `float luminance( const in vec3 rgb ) {\n\tconst vec3 weights = vec3( ${v.x.toFixed(4)}, ${v.y.toFixed(4)}, ${v.z.toFixed(4)} );\n\treturn dot( weights, rgb );\n}`);
console.log(out.join('\n').replace(/\n+$/, '') + '\n');
