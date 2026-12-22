# Vehicle Configurator: WebGPU demo

A real-time 3D configurator for two cars, a motorcycle and a paint sample that runs in the browser. You can sit inside the cars, open doors and switch lamps by clicking them, pick paint, wheels and trim, change the scene (Studio, Night, Open lot, Golden hour), see the price update as you go, and share your build as a link.

**Live demo:** https://mayankkatrodia.github.io/ConfiguratorDemo/ (GitHub Pages; deployed on every push to `main`)

**Example builds:** [yellow metallic at golden hour](https://mayankkatrodia.github.io/ConfiguratorDemo/#car&env=sunset&paint=yellow&finish=metallic&rims=black) · [blue in the studio](https://mayankkatrodia.github.io/ConfiguratorDemo/#car&env=studio&paint=blue&finish=metallic) · [Panigale on the open lot](https://mayankkatrodia.github.io/ConfiguratorDemo/#bike&env=lot&paint=red&screen=smoke)

## Features

- **Exterior and Interior.** One switch moves between walking around the car and sitting in it. Inside, the camera stays at the driver's eye point and dragging turns your head. The cabin has its own fill light and exposure, because very little scene light reaches it.
- **Use the car itself.** Dots on the vehicle open and close each door, step the headlights through off, daytime, low and high beam, and press the brake. A dot shows only when you can see that part.
- **Vehicles.** The unbranded Khronos concept car (opening doors, two-tone body), the BMW M4 CSL (opening doors, full cabin with lit displays, woven carbon, seat and accent colours), the Ducati Panigale V4 (no cabin, so no Interior switch) and a paint sample.
- **Paint sample.** This shows a sculpted paint speed shape with a headlamp light bar, low and high beams, front, side and rear indicators and a wrap-around brake light. Pick one of nine materials (metallic flake, pearl tri-coat, colour-shift, candy, crystal flake, carbon fibre, brushed aluminium, chrome, solid), any colour, and a coating (gloss clear, ceramic, matte film or none). See [Paint sample materials](#paint-sample-materials).
- **One menu.** The bar at the bottom lists what you can change: Paint, Wheels, Body, Seats, Lights and Scene. Each entry shows the current choice, opens one tray and points the camera at the right part. The tray never covers more than about half the stage, and the camera reframes above it.
- **Technical settings stay out of the way.** Scene shows four places to choose from. Fog, exposure, lens effects and render quality sit behind **Advanced** in that tray.
- **Price and Summary** are always in the header. The summary shows a picture of the build, specs and each option with its price, and **Change** jumps straight to that option.
- Colour samples reflect finish changes and are always lit by the neutral studio, so colours compare the same way in every scene.
- **Undo and reset.** Undo (button or Ctrl+Z) steps back through option changes per vehicle. **Reset** returns to the standard build and can itself be undone.
- **Your build is remembered.** A plain visit restores the last build in this browser. A shared link always wins over it.
- **Full screen** hides every control and shows only the vehicle. Esc or ✕ brings them back.
- **Keyboard.** With the 3D view focused, arrow keys orbit and + / − zoom. Esc closes the open tray.
- In **Lights**, choose off, daytime running lights, dipped or high beam, left and right indicators, hazards, brake lamps and car reverse lamps. Sides are relative to the driver or rider. Tail lights follow the headlights.
- In **Scene → Advanced**, control fog density and height, light beams, mist, key light or sunlight, exposure, lens glow, depth of field and indoor floor polish. Reset applies only to the current scene. Each environment keeps its own adjustments during the session.
- Orbit and zoom by hand. Auto-rotate, **Save image** and **Full screen** sit at the end of the bottom bar.
- **Engine sound.** The speaker button starts the engine: a recorded start-up hands over to a seamless idle loop. Hold **Hold to rev** (or Space) to raise RPM; release and it falls back to idle. See [Engine sound](#engine-sound).
- Export a PNG or share the active vehicle, options, lighting, open doors, scene settings and view by URL. Free orbit angles and settings for other scenes stay local.
- **Render quality** (under **Scene → Advanced**, remembered per browser):
  - **Ultra** (default on desktop): supersamples 1× screens at 1.5×, temporal AA, screen-space global illumination, reflections and contact shadows, plus god rays at golden hour.
  - **High** (default on touch or ≤4-core devices): native pixel ratio up to 1.5×, temporal AA, GTAO, screen-space reflections and contact shadows.
  - **Performance**: 1× pixel ratio, temporal AA and SSAO.
  - The WebGL 2 fallback keeps 4× MSAA with SSAO composited on top.
- Phones use the same layout: the menu gets its own row and trays scroll. **Share** opens the system share menu on touch devices.

### Compare environments

| Environment | Light and atmosphere | Useful for |
|---|---|---|
| Studio | Neutral softboxes, clear air and a reflective floor | Comparing finish, flakes and panel reflections |
| Night | Cool rim light, low mist and a dark interface | Beam reach, signals, braking and glare |
| Open lot | Direct daylight, clear air and no default glow | Colour and contrast in daylight |
| Golden hour | Low warm sun and light haze | Silhouettes, grazing reflections and long shadows |

For a quick alignment check, open **Scene** and select **Night**, then **Lights → High** and **Inspect beam pattern**. Under **Scene → Advanced**, switch light beams off and back on without moving the camera. The same lamp pattern should still land on the floor. Repeat with low beam and the motorcycle.

## Tech

| Concern | Choice | Why |
|---|---|---|
| Rendering | three.js r188 `WebGPURenderer` | WebGPU where available, automatic WebGL 2 fallback (force it with `?webgl`). |
| Shaders | TSL (three.js node materials) | Shared materials, ground projection, reflection and atmosphere on both backends. |
| Build | Vite 8 + TypeScript 7 | Fast dev server, small static output for GitHub Pages. |
| Geometry | glTF + `EXT_meshopt_compression`, **lossless** | Full source detail, no simplification, original textures. Welding and meshopt stream coding take the Panigale from 17.5 MB to 6.45 MB and the concept car from 11.2 MB to 8.1 MB, with every vertex verified bit-exact. Decoded on a worker pool. The M4 CSL ships as the untouched 18.7 MB download. |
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
   - Screen-space contact shadows (WebGPU, High and Ultra) add the fine sun shadow under trim and tyres that the shadow map is too coarse for. They fade out where the sun only grazes a panel, because there the trace hits the panel's own flat triangles and draws hard-edged patches.
   - Outdoor sun direction uses the HDR peak rotated into world space. The direct light replaces the brightest solar radiance in the environment to avoid double lighting.
5. **Per-material tuning.** The downloaded models ship with flat, identical material values. A `tune` table in `src/vehicles.ts` sets carbon fibre, chrome, tyres, leather and lamps to believable roughness and metalness.
6. **Paint samples and glass.** The colour and finish previews share the vehicle paint shader, always under the studio light. The window and windscreen use transmission with material-specific IOR and tint absorption. Thickness and IOR are visual approximations.
7. **Screen-space lighting, injected into the materials (WebGPU).** A cheap pre-pass writes depth, normals, metalness/roughness and motion vectors. From it:
   - **SSGI** (Ultra) traces one bounce of diffuse light and its own ambient occlusion. It traces the reprojected *previous* frame, so bounces accumulate over time.
   - **GTAO** (High) or **SSAO** (Performance) supplies occlusion on lower presets.
   - **SSR** traces glossy reflections, so the floor, the other wheel and the bodywork show up in paint and chrome.

   These are fed into the beauty pass through three.js's built-in lighting contexts rather than composited on top. Occlusion darkens only indirect light, and reflections go through each material's BRDF and Fresnel.
8. **Temporal anti-aliasing and supersampling.** TRAA resolves jittered frames into a supersampled image. On Ultra, a 1× display also renders at 1.5×. Rendering is on demand, but after the camera stops the frame keeps refining for about a second, then the GPU goes idle.
9. **Material extensions.** Glass and the polycarbonate screen use physical dispersion (20 / Abbe number: soda-lime ≈ 58, polycarbonate ≈ 30). The Panigale seat uses Charlie sheen, so it reads as suede rather than plastic.
10. **Lens and output.**
    - **Lens glare** spreads 4% of the light and adds none, with no brightness threshold, following [Jimenez 2014](https://learnopengl.com/Guest-Articles/2022/Phys.-Based-Bloom). It softens lamps and chrome without washing out paint or lifting blacks.
    - **Exposure** is set per scene: Studio 0, Night +0.5, Open lot +0.5, Golden hour +0.4 EV. Daylight highlights land near the top of the range with almost nothing clipped.
    - A gentle optical vignette and sub-quantisation sensor grain, which also dithers out gradient banding.
    - Lens-flare ghosts from the lamps at night only.
    - Volumetric god rays from the sun at golden hour.
    - **HDR displays** (`dynamic-range: high`) get an extended-range half-float canvas. Neutral tone mapping is scaled to the display's headroom, so chrome glints and lamps go brighter than SDR white while midtones are unchanged.

**Considered and left out on purpose:**
- **Rect-area lights.** The studio softboxes are already painted into the HDR, so area lights would light the car twice.
- **IES profiles.** There is no measured data for these lamps; the headlights use their own projected beams.
- **Anisotropic rotors and rims.** The models have no tangent basis aligned with the machining direction, and a wrong highlight direction looks worse than none.
- **Path tracing, Gaussian-splat backdrops and hardware ray tracing.** These are not in three.js's WebGPU renderer, there is no licensed scan, and WebGPU does not expose ray-tracing hardware yet, respectively.

### Loading and threads

The page stays responsive while assets arrive because the heavy CPU work is off the main thread, and independent work runs in parallel:

- **Mesh decode:** `MeshoptDecoder.useWorkers()` spreads meshopt/WASM decoding across up to four worker threads. Textures decode through `createImageBitmap`, also off-thread.
- **HDR environments:** `src/hdr.worker.ts` fetches and RGBE-decodes each `.hdr`. It also adds the studio softboxes, finds the sun and clamps the outdoor sun disc. The float pixels are transferred back without a copy, so the main thread only uploads the texture.
- **Parallel start:** `index.html` preloads the model and HDR before the script runs. The model, environment and backdrop then load concurrently with `Promise.all`. Shaders precompile with `compileAsync` before the loader fades out.
- **Idle prefetch:** once the first vehicle is on screen, `requestIdleCallback` warms the remaining models and every environment. Switching vehicle or scene afterwards skips the network and decode.
- **Lazy audio:** engine clips are fetched and decoded only when you start the engine.

The scene shows one vehicle at a time, so it is plain three.js objects rather than an ECS. An entity-component system pays off with thousands of simulated entities. Here the bottlenecks were decode and parse, and those are what moved to workers.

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

### Paint sample materials

The speed shape is generated in `src/shape.ts` as a parametric surface. Its UVs are in metres and its tangents run nose to tail, so every pattern has a real size and a fixed direction. The materials in `src/finishes.ts` share one colour and one clear coat. The coat has orange peel, and ceramic and matte versions.

- **Flake sparkle** (metallic, pearl, colour-shift, candy, crystal). Each grid cell holds flakes with random tilts. The number of flakes that reflect the key light into the camera is drawn from a binomial-style count, following [Deliot and Belcour 2023](https://arxiv.org/abs/2306.05051). Up close you see single glints; farther away they merge into the smooth highlight instead of flickering. Glints come from the key light only, not from the environment map ([Kneiphof and Klein 2025](https://arxiv.org/abs/2507.02674) handle that case).
- **Colour-shift** uses a thin-film (Fabry–Pérot) reflectance averaged over three wavelengths per channel, so the colour moves from green to blue to violet with viewing angle. **Pearl** adds thin-film iridescence ([Belcour and Barla 2017](https://belcour.github.io/blog/research/publication/2017/05/01/brdf-thin-film.html)) and pastel mica glints. **Candy** darkens its dye by the longer path through the layer at grazing angles (Beer–Lambert). **Crystal flake** uses sparse, large flakes with an interference tint, the effect of alumina-based pigments.
- **Carbon fibre** is a 2×2 twill of 3 mm tows. Each tow bulges, dives under its neighbour and stretches the highlight across its fibres (anisotropic GGX), under a glossy resin coat. **Brushed aluminium** stretches its highlight across the brushing. Both fade their fine detail as it shrinks below a pixel, so they don't shimmer.

The M4's roof, bonnet, splitter and cabin trim use the same weave. That model has no usable UVs there, so `layCloth` projects the cloth in metres along the axis each triangle faces.

These are real-time approximations, not spectral or measured paint data.

## Run locally

```powershell
npm install
npm run dev
```

`npm run build` writes the static site to `dist/`. The M4 is not processed: `public/models/m4-csl.glb` is the Sketchfab download, byte for byte (SHA-256 `f2bb4412…3bad`).

`npm run assets` rebuilds the Panigale and concept car from `assets-src/` into `public/models/` and then runs `scripts/verify-lossless.mjs`. The verifier fails unless every vertex position, normal and UV, the triangle count, the material and node names and the texture bytes match the source exactly.

Why not KTX2 textures: the models carry little texture data: 0.2 MB (M4 CSL), 113 KB (Panigale) and 2.8 MB (concept car). Basis Universal would add a transcoder download and re-encode those textures lossily, so they ship as the original JPEG, PNG and WebP files.

## Project layout

```
src/main.ts           renderer, quality presets, loading, UI, camera, state <-> URL
src/audio.ts          Web Audio engine: start-up, idle/throttle loops, HRTF, reverb
src/hdr.worker.ts     worker: HDR fetch/decode, softboxes, sun detection, sun clamp
src/lamps.ts          fitted vehicle light assemblies and individual circuits
src/light-panel.ts    Lights, Scene and Advanced trays, scene defaults
src/screens.ts        M4 dashboard displays, drawn live (indicators, beams, brake, open doors)
src/spots.ts          clickable points on doors and lamps
src/spill.ts          shared headlight projection and ground illumination
src/atmosphere.ts     height fog and depth-limited scattering
src/mist.ts           six-axis directional mist textures
src/paint.ts          triplanar paint, wheel materials and finish previews
src/shape.ts          parametric paint speed shape with its lamp lenses
src/finishes.ts       paint sample materials: flake glints, interference, candy, carbon, brushed metal
src/occlusion.ts      render pipeline: pre-pass, SSGI/GTAO/SSR/contact shadows, TRAA, lens, HDR output
src/vehicles.ts       catalogue: options, prices, material targets, accessory placement, camera views
src/environments.ts   studio / ground-projected environments, worker HDR loading, reflective floor
assets-src/           original downloaded models
public/models, env    models and environments that ship
scripts/optimize-assets.mjs   lossless glTF-Transform pipeline
scripts/verify-lossless.mjs   proves output == source (geometry, names, textures)
```

To add an option, add a `Group` to a vehicle in `src/vehicles.ts`. Colour, finish and glass groups target a material by name. The graphics kit switches the material on the fitted body panels.

## Credits

See [public/CREDITS.md](public/CREDITS.md) for sources and licenses. Prices are illustrative.
