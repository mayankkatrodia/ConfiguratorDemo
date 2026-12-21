# Vehicle Configurator: WebGPU demo

A real-time 3D configurator for a car and a motorcycle that runs in the browser. You can pick paint, finish, wheels, interior and accessories, change the scene (studio, open lot, golden hour), see the price update as you go, and share your build as a link.

**Live demo:** https://mayankkatrodia.github.io/ConfiguratorDemo/ (GitHub Pages; deployed on every push to `main`)

**Example builds:** [yellow metallic at golden hour](https://mayankkatrodia.github.io/ConfiguratorDemo/#car&env=sunset&paint=yellow&finish=metallic&rims=black) · [blue in the studio](https://mayankkatrodia.github.io/ConfiguratorDemo/#car&env=studio&paint=blue&finish=metallic) · [chopper on the open lot](https://mayankkatrodia.github.io/ConfiguratorDemo/#bike&env=lot&paint=red&luggage=topcase)

## Features

- **Car and motorcycle:** a mid-engine GT spider and a custom chopper.
- **Options:** paint (7 colours), paint finish (gloss, metallic, satin), window tint, rim finish, centre caps, leather, contrast trim, and accessories (luggage rack + case, cool box, weekend bag; top case and tank bag on the bike).
- **Three environments:**
  - Studio: a glossy reflective floor fading into a seamless backdrop.
  - Open lot and Golden hour: real photographed locations, ground-projected, with sun shadows.
- **Camera views:** front, side, rear, top and interior, with smooth camera moves.
- **Price:** a live total, a monthly estimate, and a summary dialog.
- **Sharing:** the full build (vehicle, options and environment) lives in the URL hash, so copying the link shares it. There is also PNG export.
- **Responsive layout:** the panel sits beside the viewport on desktop and becomes a bottom sheet on phones. It works with the keyboard and screen readers.

## Tech

| Concern | Choice | Why |
|---|---|---|
| Rendering | three.js r188 `WebGPURenderer` | WebGPU where available, automatic WebGL 2 fallback (force it with `?webgl`). |
| Shaders | TSL (three.js node materials) | One shader source for both backends; ground projection and floor reflection are written in TSL. |
| Build | Vite 8 + TypeScript 7 | Fast dev server, small static output for GitHub Pages. |
| Geometry | glTF + `EXT_meshopt_compression` + quantization | Meshopt decodes faster than Draco and needs no WASM worker. Bike went from 277 KB to 43 KB. |
| Lighting | Poly Haven HDRIs (CC0) | 1K `.hdr` for lighting and reflections, 4K WebP panorama for what you see. |

### How the lighting is done

These choices come from three.js references and from how studio car photography is lit:

1. **Reflections drive realism.** Car paint mostly shows what it reflects. Each environment pairs a real HDR (for the lighting and reflections) with a matching visible backdrop, so the reflections agree with the scene.
2. **Khronos PBR Neutral tone mapping**, not ACES. ACES shifts saturated reds toward orange, so the paint stops matching its swatch.
3. **Layered paint.** `MeshPhysicalMaterial` with a clearcoat over a dielectric (gloss) or metallic (metallic) base, so you get a sharp coat reflection over a softer base one. Satin drops the clearcoat.
4. **Grounding.**
   - Outdoors, the panorama is projected onto a ground disc at real capture height, so the car sits *on* the road.
   - The sun direction is found from the brightest HDR pixel, and a soft shadow-mapped light is placed there, so the shadow matches the photo.
   - In the studio, a half-resolution TSL `reflector()` gives a slightly blurred glossy floor that fades into the backdrop.
   - A baked ambient-occlusion contact shadow sits under the car.
5. **Per-material tuning.** The downloaded models ship with flat, identical material values. A `tune` table in `src/vehicles.ts` sets carbon fibre, chrome, tyres, leather and lamps to believable roughness and metalness.
6. **No hitches.** Shaders are precompiled with `compileAsync` before the loader fades out. The other vehicle is warmed up in the background. Environments load only when picked.

## Run locally

```powershell
npm install
npm run dev
```

`npm run build` writes the static site to `dist/`. `npm run assets` re-compresses the source models in `assets-src/` into `public/models/`.

## Project layout

```
src/main.ts           renderer, loading, UI, camera, state <-> URL
src/vehicles.ts       catalogue: options, prices, material targets, accessory placement, camera views
src/environments.ts   studio / ground-projected environments, sun detection, reflective floor
assets-src/           original downloaded models
public/models, env    optimised models and environments that ship
scripts/optimize-assets.mjs   glTF-Transform pipeline
```

To add an option, add a `Group` to a vehicle in `src/vehicles.ts`. Colour, finish and glass groups target a material by name. Accessory groups place a model by bounding-box fractions, and a downward raycast drops it onto the vehicle surface.

## Credits

Models are by vicent091036 (car), Poly by Google (motorcycle), Don Carson, Alex Safayan and MilkAndBanana (accessories). HDRIs are from Poly Haven. See [public/CREDITS.md](public/CREDITS.md) for licences. Prices and specs are fictional.
