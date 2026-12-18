# ThreeP

ThreeP is a 3D engine written in 100% pure [Pion](https://github.com/AFK-surf/pion) whose API follows [Three.js](https://threejs.org) r187 and whose output is checked pixel by pixel against real Three.js r187 renders.

- **Same API shape as Three.js**: `Scene`, `Object3D`, `PerspectiveCamera`, `BufferGeometry`, `Mesh*Material`, lights, fog and tone mapping, with right-handed Y-up coordinates, radians, column-major matrices and Linear-sRGB color management.
- **Same pixels as Three.js**: shading follows the r187 `ShaderChunk` sources line by line, written once as WGSL and translated to GLSL ES 3.00 and MSL 2.x.
- **No duplicated wheels**: WGSL translation, color parsing and image codecs come from [`pion-packages`](https://github.com/AFK-surf/pion-packages) (`wgsl`, `css_color`, `png`, `jpeg`, `webp`, ...); the native GPU layer (EGL/GLES3 and Metal, offscreen) comes from [`pion-native`](https://github.com/AFK-surf/pion-native) `gpu`; windows and input come from [`invar`](https://github.com/AFK-surf/invar). This repository contains no C, Objective-C or windowing code.

## Layout

```text
packages/math        Vector2/3/4, Matrix3/4, Quaternion, Euler, Color, Box3, Sphere, Plane, Frustum, Ray, MathUtils
packages/core        Object3D, Scene, Group, BufferAttribute, BufferGeometry, cameras, Raycaster, Clock
packages/geometries  Box, Sphere, Plane, Cylinder, Cone, Torus, TorusKnot, Circle, Ring, Icosahedron
packages/textures    Texture, DataTexture, RenderTarget, TextureLoader
packages/materials   Basic, Normal, Depth, Lambert, Phong, Standard, LineBasic, Points
packages/lights      Ambient, Hemisphere, Directional, Point, Spot
packages/shaders     WGSL shader generator (r187 ShaderChunk semantics)
packages/renderer    WebGLRenderer-compatible renderer on the pion-native gpu device
packages/threep      Facade: `import "threep"`
tools/oracle         Three.js r187 reference renders and pixel comparison
```

## Quick start

```sh
pionc check .
pionc test .
```

## Three.js r187 parity

`tools/oracle` renders every benchmark scene with real Three.js `0.187.0` (headless Chromium, WebGL2, `antialias: false`, 512×512) and `tools/oracle/compare.py` reports PSNR, MAE, max difference, share of pixels within 2 levels, and SSIM against ThreeP's output, with side-by-side `Three.js | ThreeP | 10× diff` images.

## License

MIT
