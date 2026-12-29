import * as THREE from 'three';

/**
 * Creates a performance-tuned WebGLRenderer with ACES Filmic tone mapping
 * and capped pixel ratio for crisp visuals at locked 60fps.
 */
export function createOptimizedRenderer(
  container: HTMLElement,
  opts?: { shadows?: boolean; maxPixelRatio?: number }
): THREE.WebGLRenderer {
  const renderer = new THREE.WebGLRenderer({
    antialias: true,
    powerPreference: 'high-performance',
  });
  renderer.setPixelRatio(
    Math.min(window.devicePixelRatio || 1, opts?.maxPixelRatio ?? 1.75)
  );
  renderer.setSize(container.clientWidth, container.clientHeight);
  renderer.toneMapping = THREE.ACESFilmicToneMapping;
  renderer.toneMappingExposure = 1.06;
  if (opts?.shadows) {
    renderer.shadowMap.enabled = true;
    renderer.shadowMap.type = THREE.PCFSoftShadowMap;
  }
  container.innerHTML = '';
  container.appendChild(renderer.domElement);
  return renderer;
}

/**
 * Recursively disposes all geometries, materials, and textures in a Three.js
 * scene to prevent WebGL memory leaks when switching between games.
 */
export function disposeScene(
  scene: THREE.Scene,
  renderer: THREE.WebGLRenderer
): void {
  const disposedGeos = new Set<THREE.BufferGeometry>();
  const disposedMats = new Set<THREE.Material>();
  const disposedTexs = new Set<THREE.Texture>();

  scene.traverse((obj) => {
    const mesh = obj as THREE.Mesh;
    if (mesh.geometry && !disposedGeos.has(mesh.geometry)) {
      disposedGeos.add(mesh.geometry);
      mesh.geometry.dispose();
    }
    const mat = mesh.material;
    if (mat) {
      const mats = Array.isArray(mat) ? mat : [mat];
      for (const m of mats) {
        if (disposedMats.has(m)) continue;
        disposedMats.add(m);
        for (const val of Object.values(m)) {
          if (val && typeof val === 'object' && 'isTexture' in val) {
            const tex = val as THREE.Texture;
            if (!disposedTexs.has(tex)) {
              disposedTexs.add(tex);
              tex.dispose();
            }
          }
        }
        m.dispose();
      }
    }
  });

  scene.clear();
  renderer.dispose();
}

/**
 * Lightweight 1-draw-call vertical gradient sky dome using vertex colors.
 */
export function createSkyDome(
  radius: number,
  topHex: number,
  horizonHex: number,
  bottomHex: number
): THREE.Mesh {
  const geo = new THREE.SphereGeometry(radius, 24, 14);
  const pos = geo.attributes.position;
  const colors = new Float32Array(pos.count * 3);
  const topCol = new THREE.Color(topHex);
  const horCol = new THREE.Color(horizonHex);
  const botCol = new THREE.Color(bottomHex);
  const tmp = new THREE.Color();

  for (let i = 0; i < pos.count; i++) {
    const ny = pos.getY(i) / radius; // -1..1
    if (ny >= 0) {
      tmp.lerpColors(horCol, topCol, Math.pow(ny, 0.72));
    } else {
      tmp.lerpColors(horCol, botCol, Math.min(1, -ny * 2.2));
    }
    colors[i * 3] = tmp.r;
    colors[i * 3 + 1] = tmp.g;
    colors[i * 3 + 2] = tmp.b;
  }
  geo.setAttribute('color', new THREE.BufferAttribute(colors, 3));
  const mat = new THREE.MeshBasicMaterial({
    vertexColors: true,
    side: THREE.BackSide,
    depthWrite: false,
    fog: false,
  });
  return new THREE.Mesh(geo, mat);
}

/**
 * Renders an entire forest/treeline in only 2 InstancedMesh draw calls.
 */
export function createInstancedTrees(
  trees: { x: number; z: number; scale?: number }[],
  foliageColor = 0x14532d
): THREE.Group {
  const group = new THREE.Group();
  const count = trees.length;
  if (count === 0) return group;

  const trunkGeo = new THREE.CylinderGeometry(0.16, 0.24, 1.4, 7);
  const trunkMat = new THREE.MeshStandardMaterial({
    color: 0x451a03,
    roughness: 0.92,
  });
  const crownGeo = new THREE.ConeGeometry(1.15, 3.4, 7);
  const crownMat = new THREE.MeshStandardMaterial({
    color: foliageColor,
    roughness: 0.88,
  });

  const trunks = new THREE.InstancedMesh(trunkGeo, trunkMat, count);
  const crowns = new THREE.InstancedMesh(crownGeo, crownMat, count);
  const dummy = new THREE.Object3D();

  trees.forEach((t, i) => {
    const s = t.scale ?? 1;
    dummy.position.set(t.x, 0.7 * s, t.z);
    dummy.scale.set(s, s, s);
    dummy.rotation.set(0, (i * 1.37) % (Math.PI * 2), 0);
    dummy.updateMatrix();
    trunks.setMatrixAt(i, dummy.matrix);

    dummy.position.set(t.x, 2.75 * s, t.z);
    dummy.scale.set(s, s, s);
    dummy.updateMatrix();
    crowns.setMatrixAt(i, dummy.matrix);
  });

  trunks.instanceMatrix.needsUpdate = true;
  crowns.instanceMatrix.needsUpdate = true;
  group.add(trunks, crowns);
  return group;
}

/**
 * Zero-allocation pre-allocated trajectory trail for flying balls/arrows.
 */
export interface DynamicTrail {
  line: THREE.Line;
  reset: (start: THREE.Vector3) => void;
  push: (pt: THREE.Vector3) => void;
}

export function createDynamicTrail(
  maxPoints: number,
  color: number,
  opacity = 0.82
): DynamicTrail {
  const positions = new Float32Array(maxPoints * 3);
  const geo = new THREE.BufferGeometry();
  const attr = new THREE.BufferAttribute(positions, 3);
  attr.setUsage(THREE.DynamicDrawUsage);
  geo.setAttribute('position', attr);
  geo.setDrawRange(0, 0);

  const mat = new THREE.LineBasicMaterial({
    color,
    transparent: true,
    opacity,
  });
  const line = new THREE.Line(geo, mat);
  line.frustumCulled = false;

  let count = 0;

  return {
    line,
    reset(start: THREE.Vector3) {
      positions[0] = start.x;
      positions[1] = start.y;
      positions[2] = start.z;
      count = 1;
      attr.needsUpdate = true;
      geo.setDrawRange(0, 1);
    },
    push(pt: THREE.Vector3) {
      if (count >= maxPoints) {
        // Shift left in-place (zero allocation)
        positions.copyWithin(0, 3, maxPoints * 3);
        const idx = (maxPoints - 1) * 3;
        positions[idx] = pt.x;
        positions[idx + 1] = pt.y;
        positions[idx + 2] = pt.z;
      } else {
        const idx = count * 3;
        positions[idx] = pt.x;
        positions[idx + 1] = pt.y;
        positions[idx + 2] = pt.z;
        count += 1;
      }
      attr.needsUpdate = true;
      geo.setDrawRange(0, count);
    },
  };
}

/**
 * Creates a lightweight string of glowing carnival / arcade marquee bulbs
 * in a single InstancedMesh draw call.
 */
export function createMarqueeBulbs(
  points: [number, number, number][],
  radius = 0.032,
  color = 0xfef08a
): THREE.InstancedMesh {
  const geo = new THREE.SphereGeometry(radius, 8, 6);
  const mat = new THREE.MeshBasicMaterial({ color });
  const mesh = new THREE.InstancedMesh(geo, mat, points.length);
  const dummy = new THREE.Object3D();
  points.forEach(([x, y, z], i) => {
    dummy.position.set(x, y, z);
    dummy.updateMatrix();
    mesh.setMatrixAt(i, dummy.matrix);
  });
  mesh.instanceMatrix.needsUpdate = true;
  return mesh;
}
