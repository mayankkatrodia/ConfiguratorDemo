# Vehicle Studio credits

Prices are illustrative. This independent demo is unaffiliated with the manufacturers.

## Current vehicles

All three 3D works are licensed under [CC BY 4.0](https://creativecommons.org/licenses/by/4.0/), as stated in their embedded asset metadata. Trademarks belong to their respective owners.

- [Car Concept](https://github.com/KhronosGroup/glTF-Sample-Assets/tree/main/Models/CarConcept) © 2024 Darmstadt Graphics Group GmbH, model and textures by Eric Chadwick, based on a public-domain model by [Unity Fan](https://sketchfab.com/3d-models/free-concept-car-004-public-domain-cc0-4cba124633eb494eadc3bb0c4660ad7e). Paint, wheel, glass and lamp materials adapted at runtime; doors animated here. The Khronos and 3D Commerce logos on the model are trademarks of the Khronos Group.
- [BMW M4 Competition M Package](https://sketchfab.com/3d-models/bmw-m4-competition-m-package-5c0a2dafb1ad408d9fc9eeef9aee531b) by [𝙎𝙍𝙏 𝙋𝙚𝙧𝙛𝙤𝙢𝙖𝙣𝙘𝙚™](https://sketchfab.com/TheRealSRT). [Web derivative](https://github.com/lukaizj/car-mod-saas/blob/main/public/models/ATTRIBUTION.md) with reduced textures, hidden geometry removed and meshopt compression. Runtime materials and graphics selection adapted here.
- [Ducati Panigale V4](https://sketchfab.com/3d-models/ducati-panigale-v4-47f87e3d70f644289e34cbff91255d0c) by [ROY](https://sketchfab.com/roy.gearloft.in), via Objaverse. Simplified, quantized, meshopt compressed, textures converted to WebP, materials adapted, rear wheel aligned and bike leveled at runtime.

## Audio

[CC0](https://creativecommons.org/publicdomain/zero/1.0/) recordings via Freesound. Start-up, idle and on-throttle excerpts are cut from each recording, encoded to mono MP3 and looped in the browser.

- [AUDIO M4 WAV.wav](https://freesound.org/people/Andreabarata/sounds/335345/) by Andreabarata.
- [Ducati Panigale V4 sample 2.wav](https://freesound.org/people/rsn267/sounds/584116/) by rsn267.

## Previous demo assets retained for reference
| File | Asset | Author | License |
|---|---|---|---|
| `models/car.glb` | Ferrari 458 Italia (Spider) | [vicent091036](https://sketchfab.com/models/57bf6cc56931426e87494f554df1dab6), as shipped in the [three.js examples](https://github.com/mrdoob/three.js/tree/dev/examples/models/gltf) | Attribution as given by three.js (Sketchfab CC BY 4.0). Not verified: the Sketchfab listing is no longer reachable. |
| `models/car_shadow.png` | Baked contact shadow for the above | three.js examples | MIT (three.js) |
| `models/bike.glb` | [Motorcycle](https://poly.pizza/m/cFvmALDjMKw) | Poly by Google | CC BY 3.0 |
| `models/topcase.glb` | [Simple Suitcase](https://poly.pizza/m/023W-XcCmir) | Don Carson | CC BY 3.0 |
| `models/backpack.glb` | [Backpack](https://poly.pizza/m/5UQVd1Agl11) | Alex Safayan | CC BY 3.0 |
| `models/cooler.glb` | [Cooler Box](https://poly.pizza/m/63CkYTkeQP) | MilkAndBanana | CC0 |

The concept car, M4 and Panigale are re-compressed losslessly (welded, meshopt) with `npm run assets`. Geometry and textures are verified identical to the downloads.

## Environments (HDRIs)

All from [Poly Haven](https://polyhaven.com), CC0.

| Files | HDRI |
|---|---|
| `env/studio.hdr`, `env/studio.webp` | [Studio Small 08](https://polyhaven.com/a/studio_small_08) by Sergej Majboroda |
| `env/lot.hdr`, `env/lot.webp` | [Driving School](https://polyhaven.com/a/driving_school) |
| `env/sunset.hdr`, `env/sunset.webp` | [Goegap Road](https://polyhaven.com/a/goegap_road) |

`.hdr` files are the 1K HDR downloads (lighting/reflections). `.webp` files are Poly Haven's tonemapped JPGs resized to 4096×2048 (visible backdrop).
