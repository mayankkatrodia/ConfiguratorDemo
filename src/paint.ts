import { studioLight } from './environments';
import * as THREE from 'three/webgpu';
import { materialColor, normalView, positionViewDirection, positionWorld, texture, uniform, vec3, vec4, normalWorldGeometry, cameraViewMatrix, materialRoughness } from 'three/tsl';

// The source panels have no shared UV layout. Project a fine grain in metres,
// leaving the clear coat smooth and letting mipmaps filter distant flakes.
function makeGrain() {
  const bytes = new Uint8Array(256*256*4);
  let seed = 471;
  for (let i=0;i<bytes.length;i+=4) {
    // Xorshift: every byte is random. A linear congruential generator repeats its low byte on every row.
    seed ^= seed << 13; seed ^= seed >>> 17; seed ^= seed << 5;
    bytes[i] = seed >>> 24;
    bytes[i+1] = (seed >>> 16) & 255;
    bytes[i+2] = seed & 255;
    bytes[i+3] = 255;
  }
  const grain = new THREE.DataTexture(bytes,256,256);
  grain.wrapS = grain.wrapT = THREE.RepeatWrapping;
  grain.generateMipmaps = true;
  grain.minFilter = THREE.LinearMipMapLinearFilter;
  grain.magFilter = THREE.LinearFilter;
  grain.needsUpdate = true;
  return grain;
}

const grain = makeGrain();

// The vehicles are stationary in their metre-scale world frame. Use the
// unperturbed geometric normal for the blend, avoiding feedback at seams.
export function triplanar(scale: number) {
  const p = positionWorld.mul(scale);
  const n = normalWorldGeometry;
  const power = n.pow2().pow2();
  const w = power.div(power.dot(vec3(1)));
  const x = texture(grain,p.yz).rgb.sub(0.5);
  const y = texture(grain,p.zx).rgb.sub(0.5);
  const z = texture(grain,p.xy).rgb.sub(0.5);
  const value = x.b.mul(w.x).add(y.b.mul(w.y)).add(z.b.mul(w.z));
  // Remap each pair of slopes to its own projection axes. Remove the
  // normal component before bringing the surface gradient into view space.
  const slope = vec3(0,x.r,x.g).mul(w.x)
    .add(vec3(y.g,0,y.r).mul(w.y))
    .add(vec3(z.r,z.g,0).mul(w.z));
  const tangent = slope.sub(n.mul(n.dot(slope)));
  const gradient = cameraViewMatrix.mul(vec4(tangent,0)).xyz;
  return {value,gradient};
}

export function wheelSurface(rubber: boolean) {
  const {value,gradient} = triplanar(rubber ? 1.6 : 3.6);
  const material = new THREE.MeshPhysicalNodeMaterial();
  material.colorNode = materialColor.rgb.mul(value.mul(rubber ? 0.23 : 0.05).add(1));
  material.roughnessNode = materialRoughness.add(value.mul(rubber ? 0.17 : 0.09)).clamp(0.04,1);
  material.normalNode = normalView.add(gradient.mul(rubber ? 0.19 : 0.055)).normalize();
  return material;
}

export function automotivePaint() {
  const flakes = triplanar(3.1);
  const peel = triplanar(0.94);
  const grazing = normalView.dot(positionViewDirection).saturate().oneMinus().pow(2);
  const flakeStrength = uniform(0.035);
  const paint = new THREE.MeshPhysicalNodeMaterial();
  paint.colorNode = materialColor.rgb.mul(grazing.mul(0.32).oneMinus()).mul(flakes.value.mul(flakeStrength).add(1));
  paint.normalNode = normalView.add(flakes.gradient.mul(flakeStrength)).normalize();
  paint.roughnessNode = materialRoughness.add(flakes.value.mul(flakeStrength).mul(0.35));
  paint.clearcoatNormalNode = normalView.add(peel.gradient.mul(0.012)).normalize();
  return {paint,flakeStrength};
}

type Surface = ReturnType<typeof automotivePaint>;

export function setFinish(surface: Surface, finish: string) {
  const metallic = finish === 'metallic';
  const satin = finish === 'satin';
  const { paint, flakeStrength } = surface;
  const coat = satin ? 0 : 1;
  if (paint.clearcoat !== coat) paint.needsUpdate = true;
  paint.clearcoat = coat;
  paint.clearcoatRoughness = metallic ? 0.085 : 0.065;
  paint.metalness = metallic ? 0.78 : 0.26;
  paint.roughness = satin ? 0.64 : metallic ? 0.29 : 0.24;
  flakeStrength.value = metallic ? 0.30 : 0.035;
}

// Render all colour and finish chips in one small strip. The same lighting,
// tone mapping and paint graph are used for the strip and full vehicle.
export function createPaintSamples(renderer: THREE.WebGPURenderer, gpu: boolean) {
  // Always lit by the neutral studio: outdoors the balls mirrored the scene and dark colours looked alike.
  const scene = new THREE.Scene();
  const key = new THREE.DirectionalLight(0xffffff, 1.55);
  const fill = new THREE.DirectionalLight(0xdbe8ff, 1.9);
  key.position.set(3,8,3);
  fill.position.set(-3,3,-4);
  scene.environmentIntensity = 0.82;
  scene.add(key,fill);
  const size = 128;
  const target = new THREE.RenderTarget(size,size,{depthBuffer:true});
  const camera = new THREE.OrthographicCamera(-1,1,1,-1,0.01,5);
  camera.position.z = 2;
  const sphere = new THREE.SphereGeometry(0.101,48,32);
  const parts: Surface[] = [];
  const spheres: THREE.Mesh[] = [];
  const strip = document.createElement('canvas');
  strip.height = size;
  let generation = 0;
  let lastKey = '';

  function draw() {
    document.querySelectorAll<HTMLCanvasElement>('[data-chip]').forEach(canvas => {
      canvas.getContext('2d')!.drawImage(strip,Number(canvas.dataset.chip)*size,0,size,size,0,0,size,size);
    });
  }
  return async function refresh(colors: string[], finishes: string[], color: string, finish: string) {
    if (!document.querySelector('[data-chip]')) return;
    const id = ++generation;
    const cacheKey = [...colors, color, finish].join('/');
    if (cacheKey === lastKey) { draw(); return; }
    const studio = await studioLight();
    if (id !== generation) return;
    scene.environment = studio.map;
    scene.environmentRotation.y = studio.rotation;
    const count = colors.length + finishes.length;
    const width = count * size;
    target.setSize(width,size);
    Object.assign(camera, {left:-count/10,right:count/10,top:0.1,bottom:-0.1});
    camera.updateProjectionMatrix();
    for (let i=0; i<count; i++) {
      if (!parts[i]) {
        const surface = automotivePaint();
        const mesh = new THREE.Mesh(sphere,surface.paint);
        scene.add(mesh);
        spheres.push(mesh);
        parts.push(surface);
      }
      parts[i].paint.color.set(colors[i] ?? color);
      setFinish(parts[i], finishes[i-colors.length] ?? finish);
    }
    // Vehicles have different sample counts, so the row is laid out again every time.
    spheres.forEach((mesh,i) => {
      mesh.visible = i < count;
      mesh.position.x = (i-(count-1)/2)*0.2;
    });
    const previous = renderer.getOutputRenderTarget();
    const previousRenderTarget = renderer.getRenderTarget();
    const exposure = renderer.toneMappingExposure;
    try {
      renderer.toneMappingExposure = studio.exposure;
      renderer.setOutputRenderTarget(target);
      renderer.render(scene,camera);
    } finally {
      renderer.toneMappingExposure = exposure;
      renderer.setOutputRenderTarget(previous);
      renderer.setRenderTarget(previousRenderTarget);
    }
    const pixels = await renderer.readRenderTargetPixelsAsync(target,0,0,width,size);
    if (id !== generation) return;
    const image = new ImageData(width,size);
    // WebGL reads back bottom-to-top. WebGPU starts at the upper left.
    const stride = width*4;
    for (let y=0;y<size;y++) {
      const start = (gpu ? y : size-1-y)*stride;
      image.data.set(pixels.subarray(start,start+stride),y*stride);
    }
    strip.width = width;
    strip.getContext('2d')!.putImageData(image,0,0);
    lastKey = cacheKey;
    draw();
  };
}
