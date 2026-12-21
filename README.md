# Vehicle Configurator: WebGPU demo

A real-time 3D configurator for a car and a motorcycle that runs in the browser. You can pick paint, finish, wheels and accessories, change the scene (Studio, Night, Open lot, Golden hour), see the price update as you go, and share your build as a link.

**Live demo:** https://mayankkatrodia.github.io/ConfiguratorDemo/ (GitHub Pages; deployed on every push to `main`)

**Example builds:** [yellow metallic at golden hour](https://mayankkatrodia.github.io/ConfiguratorDemo/#car&env=sunset&paint=yellow&finish=metallic&rims=black) · [blue in the studio](https://mayankkatrodia.github.io/ConfiguratorDemo/#car&env=studio&paint=blue&finish=metallic) · [Panigale on the open lot](https://mayankkatrodia.github.io/ConfiguratorDemo/#bike&env=lot&paint=red&screen=smoke)

## Features

- Customize the BMW M4 Competition or Ducati Panigale V4. Choose paint, finish, rims, brake details, window tint, BMW graphics or a Ducati windscreen. The colour samples reflect finish changes.
- **Vehicle first.** The viewport shows only the vehicle and the camera bar, and the side panel opens on paint. Scene, lights and quality controls sit behind the **Studio** button, with **← Configurator** to return.
- In **Studio → Lights**, choose off, daytime running lights, dipped or high beam, left and right indicators, hazards, brake lamps and car reverse lamps. Sides are relative to the driver or rider. Tail lights follow the headlights.
- In **Studio → Scene**, pick the environment (Studio, Night, Open lot, Golden hour) and control fog density and height, volumetric lights, six-way mist, key light or sunlight, exposure, lens glow, depth of field and indoor floor polish. Reset applies only to the current scene. Each environment keeps its own adjustments during the session.
- Use **Front**, **Side**, **Rear**, **Top**, **Detail** and **Beam** camera presets, orbit and zoom by hand. Auto-rotate and **Save image** sit at the end of the camera bar.
- **Engine sound.** The speaker button starts the engine: a recorded start-up hands over to a seamless idle loop. Hold **Hold to rev** (or Space) to raise RPM; release and it falls back to idle. See [Engine sound](#engine-sound).
- Review the price and option breakdown, export a PNG or share the active vehicle, options, lighting, scene settings and camera preset by URL. Free orbit angles and settings for other scenes stay local.
- **Render quality** (Studio → Scene, remembered per browser):
  - **Ultra** (default on desktop): supersamples 1× screens at 1.5× on top of 4× MSAA, with GTAO.
  - **High** (default on touch or ≤4-core devices): native pixel ratio up to 1.5×, with GTAO.
  - **Performance**: 1× pixel ratio with SSAO.
- On phones and narrow portrait screens the configurator sits under a larger viewport, and the rev control shrinks to a thumb-sized button.

### Compare environments

| Environment | Light and atmosphere | Useful for |
|---|---|---|
| Studio | Neutral softboxes, clear air and a reflective floor | Comparing finish, flakes and panel reflections |
| Night | Cool rim light, low mist and a dark interface | Beam reach, signals, braking and glare |
| Open lot | Direct daylight, clear air and no default glow | Colour and contrast in daylight |
| Golden hour | Low warm sun and light haze | Silhouettes, grazing reflections and long shadows |

For a quick alignment check, open **Studio**, select **Night**, **Lights → High**, then **Beam**. Under **Studio → Scene**, switch volumetric lights off and back on without moving the camera. The same lamp pattern should still land on the floor. Repeat with low beam and the motorcycle.

## Tech

| Concern | Choice | Why |
|---|---|---|
| Rendering | three.js r188 `WebGPURenderer` | WebGPU where available, automatic WebGL 2 fallback (force it with `?webgl`). |
| Shaders | TSL (three.js node materials) | Shared materials, ground projection, reflection and atmosphere on both backends. |
| Build | Vite 8 + TypeScript 7 | Fast dev server, small static output for GitHub Pages. |
| Geometry | glTF + `EXT_meshopt_compression`, **lossless** | Full source detail, no simplification, original textures. Welding and meshopt stream coding take the M4 from 3.7 MB to 1.64 MB and the Panigale from 17.5 MB to 6.45 MB, both verified bit-exact. Decoded on a worker pool. |
| Threads | Web Workers | Mesh decode, HDR decode and HDR pixel work run off the main thread (see [Loading](#loading-and-threads)). |
| Audio | Web Audio API | Sample-based engine: RPM crossfades, HRTF panning and convolution reverb per environment. |
| Lighting | Poly Haven HDRIs (CC0) | 1K `.hdr` for lighting and reflections, 4K WebP panorama for what you see. |

### How the lighting is done

1. **Reflections drive realism.** Car paint mostly shows what it reflects. Each environment pairs a real HDR (for the lighting and reflections) with a matching visible backdrop, so the reflections agree with the scene.
2. **Khronos PBR Neutral tone mapping** preserves saturated paint colours.
3. **Layered paint.** `MeshPhysicalNodeMaterial` blends three world-space texture projections using the geometric normal. Fine metallic flakes and subtle clearcoat texture use separate scales. Satin drops the clearcoat. Tyres and rims have their own roughness and surface gradients.
4. **Grounding.**
   - Outdoors, the panorama is projected onto a ground disc at real capture height, so the car sits *on* the road.
   - The sun direction is found from the brightest HDR pixel, and a soft shadow-mapped light is placed there, so the shadow matches the photo.
   - In the studio, a half-resolution TSL `reflector()` gives a slightly blurred glossy floor that fades into the backdrop.
   - An orthographic underside pass captures each loaded vehicle once. Multiple filtered height bands create close tyre contact and softer chassis shading.
   - Render quality selects GTAO with bilateral filtering or lower-cost SSAO. A separate geometry pass excludes transparent surfaces. Contact and directional shadows stay active in all modes.
   - Outdoor sun direction uses the HDR peak rotated into world space. The direct light replaces the brightest solar radiance in the environment to avoid double lighting.
5. **Per-material tuning.** The downloaded models ship with flat, identical material values. A `tune` table in `src/vehicles.ts` sets carbon fibre, chrome, tyres, leather and lamps to believable roughness and metalness.
6. **Paint samples and glass.** The colour and finish previews share the vehicle paint shader and environment. The window and windscreen use transmission with material-specific IOR and tint absorption. Thickness and IOR are visual approximations.
7. **Supersampling.** On Ultra, a 1× display renders at 1.5× and is filtered down, on top of 4× MSAA. That removes the shimmer on thin chrome trim and panel gaps. The scene renders only when something changes, so the extra cost applies only while you move the camera.

### Loading and threads

The page stays responsive while assets arrive because the heavy CPU work is off the main thread, and independent work runs in parallel:

- **Mesh decode:** `MeshoptDecoder.useWorkers()` spreads meshopt/WASM decoding across up to four worker threads. Textures decode through `createImageBitmap`, also off-thread.
- **HDR environments:** `src/hdr.worker.ts` fetches and RGBE-decodes each `.hdr`. It also adds the studio softboxes, finds the sun and clamps the outdoor sun disc. The float pixels are transferred back without a copy, so the main thread only uploads the texture.
- **Parallel start:** `index.html` preloads the model and HDR before the script runs. The model, environment and backdrop then load concurrently with `Promise.all`. Shaders precompile with `compileAsync` before the loader fades out.
- **Idle prefetch:** once the first vehicle is on screen, `requestIdleCallback` warms the other vehicle and every environment. Switching vehicle or scene afterwards skips the network and decode.
- **Lazy audio:** engine clips are fetched and decoded only when you start the engine.

The scene holds two vehicles, so it is plain three.js objects rather than an ECS. An entity-component system pays off with thousands of simulated entities. Here the bottlenecks were decode and parse, and those are what moved to workers.

### Engine sound

This follows the sample-based method console racers use (see [The Sounds of Racer](https://web.dev/case-studies/racer-sound)), in `src/audio.ts`:

- **Clips:** three clips per vehicle are cut from full CC0 recordings of the actual models: start-up, idle and on-throttle (`public/audio/{m4,v4}-{start,idle,load}.mp3`). They were picked by loudness, pitch and spectral-centroid analysis.
- **Seamless loops:** loops are made seamless at load with an equal-power crossfade of tail into head, so MP3 padding never clicks.
- **RPM:** RPM rises faster under throttle than it falls back. It pitches both loops and equal-power crossfades idle into on-throttle, and opens a low-pass filter as revs climb.
- **Spatial audio:** the engine is an HRTF `PannerNode` at the exhaust, and the listener follows the camera. Orbiting moves the sound around you, and zooming changes its loudness.
- **Rooms:** each environment sets a generated convolution reverb, long in the studio and short outdoors, plus a faint room tone or wind bed. A bus limiter keeps revs clean on phone speakers.

### Headlights and mist

The lens strips follow ray intersections with each model. The air and floor evaluate the same pair of low and high projectors in world coordinates. Each uses a lens origin, elliptical spread, dip, softened inverse-square attenuation and range. The low beam adds an upper cutoff. Ground intensity also depends on the surface angle and reflectance. These are visual approximations without measured manufacturer photometry.

Exponential height fog attenuates the view and each projector. The headlight pass samples up to the visible surface, with a directional scattering phase function based on [volume scattering in Physically Based Rendering](https://pbr-book.org/4ed/Volume_Scattering). Rear lights and indicators use simpler local effects. No multiple scattering is simulated.

The optional **Six-way mist** adapts [Unity's six-way smoke lighting](https://unity.com/blog/engine-platform/realistic-smoke-with-6-way-lighting-in-vfx-graph) to stationary 3D mist. Two 40 × 24 × 48 RGBA textures hold directional transmittance along the positive and negative axes, plus density. They are generated locally. The shader weights samples by the direction to the lamps and the key light. There is no exhaust or fluid simulation.

The lower-cost preset for coarse pointers or four or fewer logical cores uses 16 volume samples instead of 36 and starts on the High quality preset. Bloom, stronger floor polish and six-way mist start disabled on this preset. At zero fog density the shader skips the volume integration.

## Run locally

```powershell
npm install
npm run dev
```

`npm run build` writes the static site to `dist/`. `npm run assets` rebuilds both models from `assets-src/` into `public/models/` and then runs `scripts/verify-lossless.mjs`. The verifier fails unless every vertex position, normal and UV, the triangle count, the material and node names and the texture bytes match the source exactly.

Why not KTX2 textures: the models carry only 54 KB (M4) and 113 KB (Panigale) of textures. Basis Universal would add a transcoder download and re-encode those textures lossily, so they ship as the original JPEG, PNG and WebP files.

## Project layout

```
src/main.ts           renderer, quality presets, loading, UI, camera, state <-> URL
src/audio.ts          Web Audio engine: start-up, idle/throttle loops, HRTF, reverb
src/hdr.worker.ts     worker: HDR fetch/decode, softboxes, sun detection, sun clamp
src/lamps.ts          fitted vehicle light assemblies and individual circuits
src/light-panel.ts    Studio panels (environment, lights, atmosphere, quality), scene defaults
src/spill.ts          shared headlight projection and ground illumination
src/atmosphere.ts     height fog and depth-limited scattering
src/mist.ts           six-axis directional mist textures
src/paint.ts          triplanar paint, wheel materials and finish previews
src/occlusion.ts      ambient occlusion, camera effects and compositing
src/vehicles.ts       catalogue: options, prices, material targets, accessory placement, camera views
src/environments.ts   studio / ground-projected environments, worker HDR loading, reflective floor
assets-src/           original downloaded models
public/models, env    optimised models and environments that ship
scripts/optimize-assets.mjs   lossless glTF-Transform pipeline
scripts/verify-lossless.mjs   proves output == source (geometry, names, textures)
```

To add an option, add a `Group` to a vehicle in `src/vehicles.ts`. Colour, finish and glass groups target a material by name. The graphics kit switches the material on the fitted body panels.

## Credits

See [public/CREDITS.md](public/CREDITS.md) for sources and licenses. Prices are illustrative.
