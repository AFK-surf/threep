# Third-party notices

ThreeP is an independent Pion implementation of the Three.js API. It ports
formulas, constants, data and algorithms from three.js `0.187.0` (r187), whose
license follows. Ported material includes:

- `packages/shaders`: shading code following the r187 `ShaderChunk` sources
  (`lights_pars_begin`, `bsdfs`, `lights_physical_pars_fragment`,
  `tonemapping_pars_fragment`, `colorspace_pars_fragment`, `packing`, `fog_*`,
  `points` and the `meshbasic` / `meshlambert` / `meshphong` / `meshphysical` /
  `meshnormal` / `depth` programs), and the 16×16 DFG lookup table copied
  verbatim from `src/renderers/shaders/DFGLUTData.js` (`packages/shaders/src/dfg_lut.pion`).
- `packages/math`, `packages/core`, `packages/geometries`, `packages/textures`,
  `packages/materials`, `packages/lights`, `packages/renderer`: the algorithms of
  the corresponding r187 classes (math types, `Object3D`, `BufferGeometry`,
  `Raycaster`, the geometry generators, `Texture`, materials, lights,
  `WebGLRenderer` / `WebGLLights` / `WebGLGeometries` / `WebGLState` behaviour).
- `tools/oracle`: the reference renders are produced by three.js `0.187.0`
  itself (installed from npm, not redistributed in this repository).

## three.js

Source: https://github.com/mrdoob/three.js (npm package `three@0.187.0`)

```text
The MIT License

Copyright © 2010-2026 three.js authors

Permission is hereby granted, free of charge, to any person obtaining a copy
of this software and associated documentation files (the "Software"), to deal
in the Software without restriction, including without limitation the rights
to use, copy, modify, merge, publish, distribute, sublicense, and/or sell
copies of the Software, and to permit persons to whom the Software is
furnished to do so, subject to the following conditions:

The above copyright notice and this permission notice shall be included in
all copies or substantial portions of the Software.

THE SOFTWARE IS PROVIDED "AS IS", WITHOUT WARRANTY OF ANY KIND, EXPRESS OR
IMPLIED, INCLUDING BUT NOT LIMITED TO THE WARRANTIES OF MERCHANTABILITY,
FITNESS FOR A PARTICULAR PURPOSE AND NONINFRINGEMENT. IN NO EVENT SHALL THE
AUTHORS OR COPYRIGHT HOLDERS BE LIABLE FOR ANY CLAIM, DAMAGES OR OTHER
LIABILITY, WHETHER IN AN ACTION OF CONTRACT, TORT OR OTHERWISE, ARISING FROM,
OUT OF OR IN CONNECTION WITH THE SOFTWARE OR THE USE OR OTHER DEALINGS IN
THE SOFTWARE.
```
