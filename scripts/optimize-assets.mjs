// Lossless model compression: assets-src/{m4,pan,concept}.glb -> public/models/.
// Quality is never traded for size: no simplification, textures pass through untouched,
// and geometry is stored at (or above) the source's own precision. `npm run assets`
// rebuilds, then checks every vertex against the source and fails on any error.
import { statSync } from 'node:fs';
import { execFileSync } from 'node:child_process';
import { NodeIO, PropertyType } from '@gltf-transform/core';
import { ALL_EXTENSIONS, EXTMeshoptCompression } from '@gltf-transform/extensions';
import { prune, dedup, weld, reorder, resample, dequantize, meshopt } from '@gltf-transform/functions';
import { MeshoptEncoder, MeshoptDecoder } from 'meshoptimizer';
import draco3d from 'draco3dgltf';

await MeshoptEncoder.ready; await MeshoptDecoder.ready;
const io = new NodeIO().registerExtensions(ALL_EXTENSIONS).registerDependencies({
  'draco3d.decoder': await draco3d.createDecoderModule(),
  'meshopt.encoder': MeshoptEncoder, 'meshopt.decoder': MeshoptDecoder,
});
// Materials are never merged: the app targets them by name (rotor, running lights...).
const lossless = () => [prune(), dedup({ propertyTypes: [PropertyType.ACCESSOR, PropertyType.MESH, PropertyType.TEXTURE] }), weld(), resample()];

// BMW M4: the download is already 14-bit positions / 8-bit normals, but unwelded (2.7 vertices
// per triangle). Welding is exact; re-quantizing at the same precision reproduces every value.
{
  const doc = await io.read('assets-src/m4.glb');
  await doc.transform(dequantize(), ...lossless(),
    meshopt({ encoder: MeshoptEncoder, level: 'medium', quantizePosition: 14, quantizeNormal: 8, quantizeTexcoord: 16 }));
  await io.write('public/models/m4.glb', doc);
}

// Ducati Panigale (Draco, already quantized, decoded here to floats) and Khronos concept car (floats).
// Floats are kept bit-exact; meshopt's unfiltered stream coding plus welding does the compression.
for (const f of ['pan', 'concept']) {
  const doc = await io.read(`assets-src/${f}.glb`);
  doc.getRoot().listExtensionsUsed().find((e) => e.extensionName === 'KHR_draco_mesh_compression')?.dispose();
  await doc.transform(...lossless(), reorder({ encoder: MeshoptEncoder }));
  doc.createExtension(EXTMeshoptCompression).setRequired(true)
    .setEncoderOptions({ method: EXTMeshoptCompression.EncoderMethod.QUANTIZE });
  await io.write(`public/models/${f}.glb`, doc);
}

for (const f of ['m4', 'pan', 'concept']) {
  console.log(`${f}.glb: ${(statSync(`assets-src/${f}.glb`).size / 1048576).toFixed(2)} MB -> ${(statSync(`public/models/${f}.glb`).size / 1048576).toFixed(2)} MB`);
  execFileSync(process.execPath, ['scripts/verify-lossless.mjs', `assets-src/${f}.glb`, `public/models/${f}.glb`], { stdio: 'inherit' });
}
