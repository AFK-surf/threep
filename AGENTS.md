# Working on ThreeP (for agents)

1. **Three.js r187 is the specification.** Every formula, constant and default comes from the pinned `three@0.187.0` sources in `tools/oracle/node_modules/three/src` (run `npm ci` in `tools/oracle`). Never guess or hand-tune a shader constant; cite the chunk you ported.
2. **100% pure Pion.** No C, Objective-C, windowing or image-codec code here. Reuse `pion-packages` (`wgsl`, `css_color`, `png`, `jpeg`, `webp`, `bmp`, `gif`, `json`, ...), `pion-native` `gpu` for the device, and `invar` for windows. If a dependency lacks something, fix it upstream first.
3. **One shader source.** Shaders are generated as WGSL and translated by `wgsl` to GLSL ES 3.00, MSL and Direct3D 11 HLSL. Uniform structs use only `vec4f`, `mat4x4f` and `array<vec4f, N>` so std140 and MSL layouts are byte-identical.
4. **Pixel parity is the gate.** Visible changes are checked with `tools/oracle/compare.py` (`--gate primary` against `ref/gl-egl`, the same rasterizer; `--gate secondary` against `ref/swiftshader`) on Three.js r187 references; report every scene, never a subset. Never move scene geometry or loosen a gate to make a scene pass; regenerate references only with `render.mjs` and commit its `manifest.json`.
5. **NaN poisoning tests.** Every package tests degenerate input (zero normals, zero scale, zero-distance lights, `roughness = 0`, degenerate triangles) and asserts no `NaN` escapes.
6. **CI**: `sh scripts/check.sh` is the whole gate; one job per OS, `timeout-minutes: 3`, `JOB_START_EPOCH` first, a `> 60s` warning last, caches saved only on `main`. Never split jobs or raise timeouts.
7. **Public repository hygiene.** No internal host names, internal paths, accounts or people's names in code, comments, scripts, commits or pull requests.
