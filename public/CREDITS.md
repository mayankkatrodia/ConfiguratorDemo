# Asset credits

All prices, names and specs in the demo are fictional. Vehicle names are generic on purpose.

## 3D models

| File | Asset | Author | License |
|---|---|---|---|
| `models/car.glb` | Ferrari 458 Italia (Spider) | [vicent091036](https://sketchfab.com/models/57bf6cc56931426e87494f554df1dab6), as shipped in the [three.js examples](https://github.com/mrdoob/three.js/tree/dev/examples/models/gltf) | Attribution as given by three.js (Sketchfab CC BY 4.0). Not verified: the Sketchfab listing is no longer reachable. |
| `models/car_shadow.png` | Baked contact shadow for the above | three.js examples | MIT (three.js) |
| `models/bike.glb` | [Motorcycle](https://poly.pizza/m/cFvmALDjMKw) | Poly by Google | CC BY 3.0 |
| `models/topcase.glb` | [Simple Suitcase](https://poly.pizza/m/023W-XcCmir) | Don Carson | CC BY 3.0 |
| `models/backpack.glb` | [Backpack](https://poly.pizza/m/5UQVd1Agl11) | Alex Safayan | CC BY 3.0 |
| `models/cooler.glb` | [Cooler Box](https://poly.pizza/m/63CkYTkeQP) | MilkAndBanana | CC0 |

Models were re-compressed (meshopt, quantized, simplified) with `npm run assets`; geometry is otherwise unchanged.

## Environments (HDRIs)

All from [Poly Haven](https://polyhaven.com), CC0.

| Files | HDRI |
|---|---|
| `env/studio.hdr`, `env/studio.webp` | [Studio Small 08](https://polyhaven.com/a/studio_small_08) by Sergej Majboroda |
| `env/lot.hdr`, `env/lot.webp` | [Driving School](https://polyhaven.com/a/driving_school) |
| `env/sunset.hdr`, `env/sunset.webp` | [Goegap Road](https://polyhaven.com/a/goegap_road) |

`.hdr` files are the 1K HDR downloads (lighting/reflections). `.webp` files are Poly Haven's tonemapped JPGs resized to 4096×2048 (visible backdrop).
