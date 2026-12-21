// three.js r188 runtime exports that @types/three 0.187 does not declare yet.
// shortcut: remove once @types/three >= 0.188 ships them.
import type { Node, ContextNode } from 'three/webgpu';

declare module 'three/tsl' {
  export const velocityViewZ: Node<'float'>;
  export function builtinIndirectSpecularContext(specularNode: Node, node?: Node | null): ContextNode;
  export function builtinIndirectDiffuseContext(diffuseNode: Node, node?: Node | null): ContextNode;
}
