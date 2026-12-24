# ThreeP

ThreeP is a 3D engine written in 100% pure [Pion](https://github.com/AFK-surf/pion) whose API follows [Three.js](https://threejs.org) r187 and whose output is checked pixel by pixel against real Three.js r187 renders.

- **Same API shape as Three.js**: `Scene`, `Object3D`, `PerspectiveCamera`, `BufferGeometry`, `Mesh*Material`, `ShaderMaterial`, lights and shadows, fog, image-based lighting and tone mapping, with right-handed Y-up coordinates, radians, column-major matrices and Linear-sRGB color management.
- **Same pixels as Three.js**: shading follows the r187 `ShaderChunk` sources line by line, written once as WGSL and translated to GLSL ES 3.00 and MSL 2.x; user GLSL (`ShaderMaterial` / `RawShaderMaterial`) is compiled to both by `pion-packages` `glsl`.
- **No duplicated wheels**: WGSL translation, color parsing, mesh formats and image codecs come from [`pion-packages`](https://github.com/AFK-surf/pion-packages) (`wgsl`, `glsl`, `rgbe`, `gltf`, `obj`, `stl`, `css_color`, `png`, `jpeg`, `webp`, ...); the GPU layer (offscreen EGL/GLES3, Metal and Direct3D 11, and WebGL2 on `wasm32`) comes from [`pion-native`](https://github.com/AFK-surf/pion-native) `gpu`; windows and input come from [`invar`](https://github.com/AFK-surf/invar). This repository contains no C, Objective-C or windowing code.
- **Every platform from one source**: shaders are generated once as WGSL and translated to GLSL ES 3.00 (Linux, Android, WebGL2), MSL (macOS, iOS) and Direct3D 11 HLSL (Windows); all fourteen packages are checked with `pionc check --target wasm32` in `scripts/check.sh`, and `tools/webgl2_smoke` renders a PBR + texture + `ShaderMaterial` + points frame in headless Chrome over WebGL2 and compares it pixel by pixel with its native run (Linux CI). A second frame checks lit and shadowed pixels under `BasicShadowMap`.

## Layout

```text
packages/math        Vector2/3/4, Matrix3/4, Quaternion, Euler, Color, Box3, Sphere, Plane, Frustum, Ray, MathUtils
packages/core        Object3D, Scene, Group, Mesh, Line*, Points, Sprite, BufferAttribute, BufferGeometry, Instanced*,
                     cameras, Raycaster, Clock
packages/geometries  Box, Sphere, Plane, Cylinder, Cone, Torus, TorusKnot, Circle, Ring, Icosahedron, Extrude,
                     Tube, RoundedBox; Shape, Path, curves, CatmullRomCurve3, earcut
packages/textures    Texture, DataTexture (8-bit, half and float; RGBA, RG, Red), DepthTexture, RenderTarget,
                     TextureLoader, HDRLoader / RGBELoader
packages/materials   Basic, Normal, Depth, Lambert, Phong, Standard, Physical, LineBasic, Points, Sprite, Shader,
                     RawShader
packages/lights      Ambient, Hemisphere, Directional, Point, Spot
packages/shaders     WGSL shader generator (r187 ShaderChunk semantics)
packages/renderer    WebGLRenderer-compatible renderer on the pion-native gpu device: shadow maps, PMREMGenerator,
                     instancing, ShaderMaterial, batched pipeline compilation (`compile`, `compile_passes`)
packages/postprocessing  EffectComposer, RenderPass, ShaderPass, UnrealBloomPass, OutputPass (examples/jsm r187)
packages/animation   KeyframeTrack, AnimationClip, AnimationMixer, AnimationAction
packages/loaders     GLTFLoader, OBJLoader, MTLLoader (MaterialCreator; map_Kd/map_Ke/norm/map_d; map_Ks/map_Bump/disp not yet wired in shaders), STLLoader (reusing pion-packages gltf/obj/stl)
packages/controls    OrbitControls, Spherical (examples/jsm r187, platform-independent)
packages/threep      Facade: `import "threep"` (consumer/: its tests, as a downstream package sees it)
examples/invar_viewer  Standalone interactive 3D viewport (`ThreeViewport`) on `AFK-surf/invar` `ui::ShaderTarget`
tools/oracle         Three.js r187 reference renders and pixel comparison
```

The internal packages are named `threep_<dir>` (`threep_math`, `threep_core`, ...) so they never collide with a host's own packages; downstream code imports only `threep`.

## Quick start

```sh
sh scripts/check.sh    # fmt, check, unit tests (offscreen GPU), oracle pixel gates, hygiene, clean worktree
pionc test examples/invar_viewer  # standalone Invar interactive 3D viewport tests
```

`OrbitControls` (`threep::OrbitControls`) is platform-independent and accepts direct pointer/wheel inputs (`on_pointer_down`, `on_pointer_move`, `on_pointer_up`, `on_wheel`) or programmatic calls (`rotate_left`, `rotate_up`, `dolly_in`, `dolly_out`, `pan`, `update`). `examples/invar_viewer` stays outside the root workspace so `threep` itself never pulls `invar` into downstream dependency graphs; it mounts a reusable `ThreeViewport` backed by `WebGLRenderer`, `OrbitControls`, and `ui::ShaderTarget::upload_rgba`.

The unit tests render on the real device: EGL/GLES3 (Mesa llvmpipe on headless Linux: `libegl1 libegl-mesa0 libgles2 libgl1-mesa-dri`), Metal on macOS or Direct3D 11 on Windows (the WARP software adapter in CI).

## Three.js r187 parity

`tools/oracle` renders the twenty-two benchmark scenes with real Three.js `0.187.0` in headless Chromium (WebGL2, `antialias: false`, 512×512); `pionc run tools/oracle/render -- <dir>` renders the same scenes (`tools/oracle/scenes`, identical parameters and creation order) with ThreeP. Two references are kept, each with a `manifest.json` naming the browser and GL renderer:

| Reference | Command (in `tools/oracle`, after `npm ci`) | Gate (`compare.py --gate`) |
|---|---|---|
| `ref/gl-egl` | `node render.mjs --angle gl-egl` (ANGLE on Mesa llvmpipe, the rasterizer ThreeP's GLES3 backend uses) | `primary`: every scene alpha difference ≤ 1, MAE ≤ 0.15/255, ≥ 99.9 % of pixels within 1 level, interior pixels PSNR ≥ 60 dB and max difference ≤ 1, PSNR ≥ 60 dB and max difference ≤ 1 over the whole image except row 164 of `07_alpha_fog` and row 286 of `16_lines_sprites`; every other scene also SSIM ≥ 0.999 |
| `ref/swiftshader` | `node render.mjs --angle swiftshader` (a different rasterizer) | `secondary`: alpha difference ≤ 1, SSIM ≥ 0.995 and MAE ≤ 1.0/255 |

Interior pixels exclude 1-pixel edges (silhouettes, nearest-filtered texel boundaries): a pixel is interior when its 8 neighbours lie within 8 levels of it in the reference (the image under test never decides which of its own pixels are checked). `python3 tools/oracle/test_compare.py` checks that corrupted renders (alpha cleared, one wrong pixel, a sharp-edged defect) fail. `07_alpha_fog` has a plane edge projected 0.001 px from a pixel centre (row 164); ThreeP's GPU layer uses a top-left framebuffer origin on every backend while WebGL on GLES is bottom-left, so that one row's fill-rule tie breaks the other way (whole image 41.95 dB, 99.94 % within 1 level, interior identical). `16_lines_sprites` has two line ends projected 0.0014 px from a pixel centre (row 286): the diamond-exit rule keeps those 2 end pixels on one origin and not the other. `compare.py` reports whole-image and interior PSNR, MAE, max difference, within-1 share and SSIM for every scene and writes `Three.js | ThreeP | 10× diff` triptychs. CI runs both gates on Linux and the secondary gate on macOS (Metal) and Windows (Direct3D 11, WARP).

## Renderer notes

- Framebuffer, viewport and scissor follow the `gpu` device's top-left origin; `set_viewport` / `set_scissor` take Three.js bottom-left rectangles and convert them, scaled by the pixel ratio and rounded like `setViewport` / `setScissor` (`Math.round`). A viewport outside the drawing buffer is refused (`render` returns an error) rather than clamped.
- Points are drawn as screen-space squares of `size` pixels (times the pixel ratio, with `sizeAttenuation` under a perspective camera), expanded in the vertex shader: neither WGSL nor Metal can size point primitives. `ShaderMaterial` points use the device's point sprites (`gl_PointSize`, `gl_PointCoord`), except on Direct3D 11 and WebGPU, where each point becomes a two-triangle quad of the size the user's vertex shader writes to `gl_PointSize`, with `gl_PointCoord` interpolated over it (same pixels as the sprites; checked against them in the renderer tests).
- An injected `GpuBackend` named `"webgpu"` receives a WGSL module and both entry points in `PipelineOptions.wgsl`. Group 0 uses the descriptor slots with offsets of 0 for uniforms, 16 for textures and 32 for samplers. WGSL translation errors from `ShaderMaterial` are reported only on this backend.
- Clip depth is `[0, 1]` on Metal, Direct3D 11 and WebGPU and `[-1, 1]` on GLES 3 and WebGL2 (`backend_name()`: `"metal"`, `"d3d11"`, `"gles3"`, `"webgl2"`); the projection is computed per backend and never changes the caller's camera.
- Lights share 256 `vec4` uniform slots (directional 2, point 2, spot 4, hemisphere 3 each; for example 128 directional lights). Lights past that are dropped in slot order, the same way for the program and the uniform block.
- Line width is always 1 pixel (as in WebGL on most platforms).
- `Sprite` follows r187 `sprite.glsl` (camera-facing quad of its x / y scale, `center`, `rotation`, `sizeAttenuation`), is sorted with the transparent objects by view depth and is picked by `Raycaster` against the quad placed for the camera of the last `set_from_camera`.
- `clear()` clears to the context's clear value, which `set_clear_color`, `set_clear_alpha` and each `render` background set in the color space of the target bound at that moment (r187 `WebGLBackground.setClear`): a clear color set while drawing to the screen and then used by `RenderPass` to clear a render target keeps its sRGB-encoded values, exactly as in Three.js.
- `compile(scene, camera)` creates every pipeline a scene needs (hidden objects and shadow passes included) in one device call; `begin_compile_batch` / `end_compile_batch` and `compile_passes` widen that batch to several scenes, cameras and render targets (`EffectComposer::compile` uses it for a whole pass chain). A page's one thread ends the batch with `submit_compile_batch` instead, asks `compile_ready` in each frame and draws once it answers `Ok(true)`; `gpu_idle` tells when a read back no longer waits. `read_pixels_rgba_into(out)` is `read_pixels_rgba` into a buffer of your own, with no copy in between: `width * height * 4` bytes or more. WebGL2 tells of memory that ran out only there or at the read back: the frame fails, and the next `render` makes again whatever the renderer uploaded since the last answer. What you drew yourself it cannot: after an `Err`, draw your own `RenderTarget`s again and run `PMREMGenerator` again. Until then a `render` that samples a lost one fails and names it. Two targets that each read what the other held last frame need a `clear` of one first.
- A `Points` object with a built-in material is drawn as sprites: with a `PointsMaterial` of its `size`, with any other material (for example `scene.override_material`) of 1 pixel. A points geometry with a `uv` attribute samples its map at that uv (`USE_POINTS_UV`), otherwise across the sprite (`gl_PointCoord`). With a `ShaderMaterial` it is drawn as `GL_POINTS` sized by the shader's `gl_PointSize`.
- `PMREMGenerator` follows r187 (cube faces, GGX importance sampling, the blur levels) on 2D atlases: the `gpu` device has no cube textures, so each level is a row of six bordered faces sampled as a seamless cube.
- `ShaderMaterial` / `RawShaderMaterial`: GLSL ES 1.00 / 3.00 through `glsl::compile_program_with_options`, with the r187 `WebGLProgram` prefix (built-in uniforms and attributes, `USE_INSTANCING`, `USE_COLOR`, ..., `linearToOutputTexel`, `toneMapping`), `gl_FragCoord` / `dFdy` with WebGL's bottom-left origin and `flipY` images sampled upright. Supported `#include`s: `common`, `colorspace_fragment`, `tonemapping_fragment`, `colorspace_pars_fragment`, `tonemapping_pars_fragment`; other chunks, `samplerCube` uniforms and geometry attributes the shader names but the geometry lacks are reported by `render` as errors.
- `ShaderMaterial` uniforms are `Uniform` cells (`{ value }`): materials built from one map with `share_uniforms` (`{ ...base, ...extra }`) hold the same cells, so one `value` write changes all of them on the next frame; `set_uniform` updates an existing cell in place.
- `auto_clear` / `auto_clear_color` / `auto_clear_depth` and `clear(color, depth)` follow r187: with `auto_clear = false` the next `render` draws over the current target (the drawing buffer or a render target) and, with the scissor test on, draws no clear quad; a `Color` `scene.background` still clears (`forceClear`).
- The `gpu` device rasterizes with a top-left origin, WebGL on GLES bottom-up: the same triangles are set up mirrored, so a nearest texel boundary or a mip level chosen exactly on a tie can round the other way. `13_custom_blend_polygon_offset` repeats its six filter textures twice (at four repeats 142 nearest-filtered pixels hit such ties) and `14_shader_material_glsl` samples its sphere texture without mipmaps (13 silhouette pixels picked another level).

## License

MIT. ThreeP ports formulas, data and algorithms from three.js r187 (MIT); see [THIRD_PARTY_NOTICES.md](THIRD_PARTY_NOTICES.md).
