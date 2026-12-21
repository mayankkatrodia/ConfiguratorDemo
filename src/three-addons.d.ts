// Ambient declaration for a three.js r188 addon missing from @types/three 0.187.
// shortcut: remove once @types/three >= 0.188 ships it.
declare module 'three/addons/tsl/display/ReprojectedBeautyNode.js' {
  export function reprojectedBeauty(beautyPass: import('three/webgpu').PassNode, prePass: import('three/webgpu').PassNode): import('three/webgpu').TextureNode;
}
