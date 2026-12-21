// Compresses assets-src/*.glb -> public/models/*.glb (meshopt geometry, WebP textures).
// Run: npm run assets
import { readdirSync, statSync } from 'node:fs';
import { NodeIO } from '@gltf-transform/core';
import { ALL_EXTENSIONS } from '@gltf-transform/extensions';
import { dedup, prune, weld, quantize, meshopt, textureCompress, resample, simplify } from '@gltf-transform/functions';
import { MeshoptEncoder, MeshoptSimplifier } from 'meshoptimizer';
import draco3d from 'draco3dgltf';
import sharp from 'sharp';

await MeshoptEncoder.ready; await MeshoptSimplifier.ready;
const io = new NodeIO()
  .registerExtensions(ALL_EXTENSIONS)
  .registerDependencies({
    'draco3d.decoder': await draco3d.createDecoderModule(),
    'meshopt.encoder': MeshoptEncoder,
  });

for (const file of readdirSync('assets-src').filter((f) => f.endsWith('.glb'))) {
  const src = `assets-src/${file}`, out = `public/models/${file}`;
  const doc = await io.read(src);
  // Draco is decoded on read; drop it so the output uses meshopt only (one decoder on the client).
  doc.getRoot().listExtensionsUsed().find((e) => e.extensionName === 'KHR_draco_mesh_compression')?.dispose();
  // No join/flatten: node names must survive so the app can target body, rims, glass...
  await doc.transform(
    dedup(), prune(), weld(), resample(),
    // error is relative to model size: 0.0005 is invisible at configurator zoom levels.
    simplify({ simplifier: MeshoptSimplifier, ratio: 0, error: 0.0005 }),
    textureCompress({ encoder: sharp, targetFormat: 'webp', resize: [1024, 1024] }),
    quantize(), meshopt({ encoder: MeshoptEncoder, level: 'high' }),
  );
  await io.write(out, doc);
  console.log(`${file}: ${(statSync(src).size / 1024) | 0} KB -> ${(statSync(out).size / 1024) | 0} KB`);
}
