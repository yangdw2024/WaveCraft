import { indexSurface, type InteractiveScene } from './interactiveHtmlExport';

const GLB_MAGIC = 0x46546c67; // "glTF"
const GLB_VERSION = 2;
const CHUNK_JSON = 0x4e4f534a; // "JSON"
const CHUNK_BIN = 0x004e4942; // "BIN\0"
const ARRAY_BUFFER = 34962;
const ELEMENT_ARRAY_BUFFER = 34963;
const FLOAT = 5126;
const UNSIGNED_INT = 5125;

interface GltfBufferView {
  buffer: number;
  byteOffset: number;
  byteLength: number;
  target: number;
}

interface GltfAccessor {
  bufferView: number;
  byteOffset?: number;
  componentType: number;
  count: number;
  type: 'SCALAR' | 'VEC3';
  min?: [number, number, number];
  max?: [number, number, number];
}

interface GltfMaterial {
  name: string;
  pbrMetallicRoughness: {
    baseColorFactor: [number, number, number, number];
    metallicFactor: number;
    roughnessFactor: number;
  };
  alphaMode?: 'OPAQUE' | 'BLEND';
  doubleSided?: boolean;
}

interface GltfMeshPrimitive {
  attributes: { POSITION: number; NORMAL: number; COLOR_0?: number };
  indices: number;
  material: number;
}

interface GltfNode {
  name: string;
  mesh?: number;
  translation?: [number, number, number];
  rotation?: [number, number, number, number];
  scale?: [number, number, number];
}

function srgbChannelToLinear(c01: number): number {
  const c = Math.max(0, Math.min(1, c01));
  return c <= 0.04045 ? c / 12.92 : ((c + 0.055) / 1.055) ** 2.4;
}

export function hexToLinearRgb(hex: number): [number, number, number] {
  const r = ((hex >> 16) & 0xff) / 255;
  const g = ((hex >> 8) & 0xff) / 255;
  const b = (hex & 0xff) / 255;
  return [
    Number(srgbChannelToLinear(r).toFixed(6)),
    Number(srgbChannelToLinear(g).toFixed(6)),
    Number(srgbChannelToLinear(b).toFixed(6)),
  ];
}

function normalizeQuat(q: [number, number, number, number]): [number, number, number, number] {
  const len = Math.hypot(q[0], q[1], q[2], q[3]);
  if (len < 1e-9) return [0, 0, 0, 1];
  return [q[0] / len, q[1] / len, q[2] / len, q[3] / len];
}

function buildUnitSphere(latBands = 14, lonBands = 20) {
  const vertCount = (latBands + 1) * (lonBands + 1);
  const positions = new Float32Array(vertCount * 3);
  const normals = new Float32Array(vertCount * 3);
  const indices = new Uint32Array(latBands * lonBands * 6);

  let v = 0;
  for (let lat = 0; lat <= latBands; lat++) {
    const theta = (lat * Math.PI) / latBands;
    const sinTheta = Math.sin(theta);
    const cosTheta = Math.cos(theta);
    for (let lon = 0; lon <= lonBands; lon++) {
      const phi = (lon * 2 * Math.PI) / lonBands;
      const nx = Math.cos(phi) * sinTheta;
      const ny = cosTheta;
      const nz = Math.sin(phi) * sinTheta;
      positions[v * 3] = nx;
      positions[v * 3 + 1] = ny;
      positions[v * 3 + 2] = nz;
      normals[v * 3] = nx;
      normals[v * 3 + 1] = ny;
      normals[v * 3 + 2] = nz;
      v++;
    }
  }

  let idx = 0;
  for (let lat = 0; lat < latBands; lat++) {
    for (let lon = 0; lon < lonBands; lon++) {
      const first = lat * (lonBands + 1) + lon;
      const second = first + lonBands + 1;
      indices[idx++] = first;
      indices[idx++] = first + 1;
      indices[idx++] = second;
      indices[idx++] = second;
      indices[idx++] = first + 1;
      indices[idx++] = second + 1;
    }
  }
  return { positions, normals, indices };
}

function buildUnitCylinderY(radialSegments = 14) {
  const sideVerts = (radialSegments + 1) * 2;
  const capVerts = (radialSegments + 1) * 2;
  const totalVerts = sideVerts + capVerts;
  const positions = new Float32Array(totalVerts * 3);
  const normals = new Float32Array(totalVerts * 3);
  const indices = new Uint32Array(radialSegments * 12);

  let v = 0;
  for (let yIdx = 0; yIdx < 2; yIdx++) {
    const y = yIdx === 0 ? -0.5 : 0.5;
    for (let i = 0; i <= radialSegments; i++) {
      const angle = (i * 2 * Math.PI) / radialSegments;
      const nx = Math.cos(angle);
      const nz = Math.sin(angle);
      positions[v * 3] = nx;
      positions[v * 3 + 1] = y;
      positions[v * 3 + 2] = nz;
      normals[v * 3] = nx;
      normals[v * 3 + 1] = 0;
      normals[v * 3 + 2] = nz;
      v++;
    }
  }

  let idx = 0;
  const stride = radialSegments + 1;
  for (let i = 0; i < radialSegments; i++) {
    const b0 = i;
    const b1 = i + 1;
    const t0 = stride + i;
    const t1 = stride + i + 1;
    indices[idx++] = b0;
    indices[idx++] = t0;
    indices[idx++] = b1;
    indices[idx++] = b1;
    indices[idx++] = t0;
    indices[idx++] = t1;
  }

  // Bottom cap (y = -0.5, normal -Y) & top cap (y = +0.5, normal +Y)
  for (let cap = 0; cap < 2; cap++) {
    const y = cap === 0 ? -0.5 : 0.5;
    const ny = cap === 0 ? -1 : 1;
    const centerIdx = v;
    positions[v * 3] = 0;
    positions[v * 3 + 1] = y;
    positions[v * 3 + 2] = 0;
    normals[v * 3] = 0;
    normals[v * 3 + 1] = ny;
    normals[v * 3 + 2] = 0;
    v++;
    const ringStart = v;
    for (let i = 0; i < radialSegments; i++) {
      const angle = (i * 2 * Math.PI) / radialSegments;
      positions[v * 3] = Math.cos(angle);
      positions[v * 3 + 1] = y;
      positions[v * 3 + 2] = Math.sin(angle);
      normals[v * 3] = 0;
      normals[v * 3 + 1] = ny;
      normals[v * 3 + 2] = 0;
      v++;
    }
    for (let i = 0; i < radialSegments; i++) {
      const curr = ringStart + i;
      const next = ringStart + ((i + 1) % radialSegments);
      if (cap === 0) {
        indices[idx++] = centerIdx;
        indices[idx++] = curr;
        indices[idx++] = next;
      } else {
        indices[idx++] = centerIdx;
        indices[idx++] = next;
        indices[idx++] = curr;
      }
    }
  }
  return { positions, normals, indices };
}

function sanitizeUnitNormals(src: Float32Array): Float32Array {
  const out = new Float32Array(src.length);
  for (let i = 0; i < src.length; i += 3) {
    const nx = src[i];
    const ny = src[i + 1];
    const nz = src[i + 2];
    const len = Math.hypot(nx, ny, nz);
    if (len > 1e-8) {
      out[i] = nx / len;
      out[i + 1] = ny / len;
      out[i + 2] = nz / len;
    } else {
      out[i] = 0;
      out[i + 1] = 1;
      out[i + 2] = 0;
    }
  }
  return out;
}

function computeVec3Bounds(arr: Float32Array): {
  min: [number, number, number];
  max: [number, number, number];
} {
  let minX = Infinity;
  let minY = Infinity;
  let minZ = Infinity;
  let maxX = -Infinity;
  let maxY = -Infinity;
  let maxZ = -Infinity;
  for (let i = 0; i < arr.length; i += 3) {
    const x = Math.fround(arr[i]);
    const y = Math.fround(arr[i + 1]);
    const z = Math.fround(arr[i + 2]);
    if (x < minX) minX = x;
    if (y < minY) minY = y;
    if (z < minZ) minZ = z;
    if (x > maxX) maxX = x;
    if (y > maxY) maxY = y;
    if (z > maxZ) maxZ = z;
  }
  return {
    min: [minX, minY, minZ],
    max: [maxX, maxY, maxZ],
  };
}

export function exportSceneToGlb(scene: InteractiveScene): Uint8Array {
  const binChunks: Uint8Array[] = [];
  let binOffset = 0;
  const bufferViews: GltfBufferView[] = [];
  const accessors: GltfAccessor[] = [];
  const materials: GltfMaterial[] = [];
  const meshes: { name: string; primitives: GltfMeshPrimitive[] }[] = [];
  const nodes: GltfNode[] = [];
  const rootNodeIndices: number[] = [];

  const matCache = new Map<string, number>();
  const getOrCreateMaterial = (
    name: string,
    rgbLinear: [number, number, number],
    opacity: number,
    roughness: number,
    metallic: number,
    doubleSided: boolean
  ): number => {
    const alpha = Math.max(0, Math.min(1, Number(opacity.toFixed(4))));
    const key = `${rgbLinear.join(',')}|${alpha}|${roughness}|${metallic}|${doubleSided ? 1 : 0}`;
    const hit = matCache.get(key);
    if (hit !== undefined) return hit;
    const idx = materials.length;
    materials.push({
      name,
      pbrMetallicRoughness: {
        baseColorFactor: [rgbLinear[0], rgbLinear[1], rgbLinear[2], alpha],
        metallicFactor: metallic,
        roughnessFactor: roughness,
      },
      alphaMode: alpha < 0.999 ? 'BLEND' : 'OPAQUE',
      ...(doubleSided ? { doubleSided: true } : {}),
    });
    matCache.set(key, idx);
    return idx;
  };

  const pushTypedArray = (
    view: Float32Array | Uint32Array,
    target: number,
    componentType: number,
    type: 'SCALAR' | 'VEC3',
    withBounds = false
  ): number => {
    const bytes = new Uint8Array(view.buffer, view.byteOffset, view.byteLength);
    const pad = (4 - (bytes.byteLength % 4)) % 4;
    const bvIndex = bufferViews.length;
    bufferViews.push({
      buffer: 0,
      byteOffset: binOffset,
      byteLength: bytes.byteLength,
      target,
    });
    binChunks.push(bytes);
    if (pad > 0) binChunks.push(new Uint8Array(pad));
    binOffset += bytes.byteLength + pad;

    const count = type === 'VEC3' ? view.length / 3 : view.length;
    const acc: GltfAccessor = {
      bufferView: bvIndex,
      componentType,
      count,
      type,
    };
    if (withBounds && view instanceof Float32Array && count > 0) {
      const b = computeVec3Bounds(view);
      acc.min = b.min;
      acc.max = b.max;
    }
    const accIndex = accessors.length;
    accessors.push(acc);
    return accIndex;
  };

  const validAtoms = scene.atoms.filter((a) => a.radius > 1e-6 && a.opacity > 0);
  if (validAtoms.length > 0) {
    const sphere = buildUnitSphere();
    const posAcc = pushTypedArray(sphere.positions, ARRAY_BUFFER, FLOAT, 'VEC3', true);
    const normAcc = pushTypedArray(sphere.normals, ARRAY_BUFFER, FLOAT, 'VEC3', false);
    const idxAcc = pushTypedArray(sphere.indices, ELEMENT_ARRAY_BUFFER, UNSIGNED_INT, 'SCALAR');
    const sphereMeshByMat = new Map<number, number>();

    validAtoms.forEach((atom, i) => {
      const matIdx = getOrCreateMaterial(
        `Atom_${atom.symbol}`,
        hexToLinearRgb(atom.color),
        atom.opacity,
        0.32,
        0.12,
        false
      );
      let meshIdx = sphereMeshByMat.get(matIdx);
      if (meshIdx === undefined) {
        meshIdx = meshes.length;
        meshes.push({
          name: `Sphere_${atom.symbol}_${meshIdx}`,
          primitives: [{ attributes: { POSITION: posAcc, NORMAL: normAcc }, indices: idxAcc, material: matIdx }],
        });
        sphereMeshByMat.set(matIdx, meshIdx);
      }
      const nodeIdx = nodes.length;
      nodes.push({
        name: `${atom.symbol}_${i + 1}`,
        mesh: meshIdx,
        translation: [atom.position[0], atom.position[1], atom.position[2]],
        scale: [atom.radius, atom.radius, atom.radius],
      });
      rootNodeIndices.push(nodeIdx);
    });
  }

  const validBonds = scene.bonds.filter((b) => b.radius > 1e-6 && b.length > 1e-6 && b.opacity > 0);
  if (validBonds.length > 0) {
    const cyl = buildUnitCylinderY();
    const posAcc = pushTypedArray(cyl.positions, ARRAY_BUFFER, FLOAT, 'VEC3', true);
    const normAcc = pushTypedArray(cyl.normals, ARRAY_BUFFER, FLOAT, 'VEC3', false);
    const idxAcc = pushTypedArray(cyl.indices, ELEMENT_ARRAY_BUFFER, UNSIGNED_INT, 'SCALAR');
    const cylMeshByMat = new Map<number, number>();

    validBonds.forEach((bond, i) => {
      const matIdx = getOrCreateMaterial(
        `Bond_${i + 1}`,
        hexToLinearRgb(bond.color),
        bond.opacity,
        0.38,
        0.1,
        false
      );
      let meshIdx = cylMeshByMat.get(matIdx);
      if (meshIdx === undefined) {
        meshIdx = meshes.length;
        meshes.push({
          name: `Cylinder_${meshIdx}`,
          primitives: [{ attributes: { POSITION: posAcc, NORMAL: normAcc }, indices: idxAcc, material: matIdx }],
        });
        cylMeshByMat.set(matIdx, meshIdx);
      }
      const nodeIdx = nodes.length;
      nodes.push({
        name: `Bond_${i + 1}`,
        mesh: meshIdx,
        translation: [bond.position[0], bond.position[1], bond.position[2]],
        rotation: normalizeQuat(bond.rotation),
        scale: [bond.radius, bond.length, bond.radius],
      });
      rootNodeIndices.push(nodeIdx);
    });
  }

  if (scene.surface && scene.surface.visible !== false && scene.surface.opacity > 0) {
    const surfOpacity = scene.surface.opacity;
    scene.surface.layers.forEach((layer, layerIdx) => {
      if (!layer.mesh || layer.mesh.triangle_count <= 0 || layer.mesh.positions.length < 9) {
        return;
      }
      const welded = indexSurface(layer.mesh);
      if (welded.positions.length < 9 || welded.indices.length < 3) return;
      const posAcc = pushTypedArray(welded.positions, ARRAY_BUFFER, FLOAT, 'VEC3', true);
      const normAcc = pushTypedArray(
        sanitizeUnitNormals(welded.normals),
        ARRAY_BUFFER,
        FLOAT,
        'VEC3',
        false
      );
      const idxAcc = pushTypedArray(welded.indices, ELEMENT_ARRAY_BUFFER, UNSIGNED_INT, 'SCALAR');

      let colorAcc: number | undefined;
      if (welded.colors && welded.colors.length === welded.positions.length) {
        const linearColors = new Float32Array(welded.colors.length);
        for (let c = 0; c < welded.colors.length; c++) {
          linearColors[c] = srgbChannelToLinear(welded.colors[c] / 255);
        }
        colorAcc = pushTypedArray(linearColors, ARRAY_BUFFER, FLOAT, 'VEC3', false);
      }

      const baseRgb: [number, number, number] =
        colorAcc !== undefined ? [1, 1, 1] : hexToLinearRgb(layer.color);
      const matIdx = getOrCreateMaterial(
        `Isosurface_Mat_${layerIdx + 1}`,
        baseRgb,
        surfOpacity,
        0.28,
        0.06,
        true
      );
      const meshIdx = meshes.length;
      meshes.push({
        name: `Isosurface_${layerIdx + 1}`,
        primitives: [
          {
            attributes: {
              POSITION: posAcc,
              NORMAL: normAcc,
              ...(colorAcc !== undefined ? { COLOR_0: colorAcc } : {}),
            },
            indices: idxAcc,
            material: matIdx,
          },
        ],
      });
      const nodeIdx = nodes.length;
      nodes.push({
        name: `Isosurface_Layer_${layerIdx + 1}`,
        mesh: meshIdx,
      });
      rootNodeIndices.push(nodeIdx);
    });
  }

  const gltf: Record<string, unknown> = {
    asset: {
      version: '2.0',
      generator: 'WaveCraft v4.1.5 GLB Exporter',
    },
    scene: 0,
    scenes: [
      {
        name: scene.title || 'WaveCraft Scene',
        nodes: rootNodeIndices,
      },
    ],
  };
  if (nodes.length > 0) gltf.nodes = nodes;
  if (meshes.length > 0) gltf.meshes = meshes;
  if (materials.length > 0) gltf.materials = materials;
  if (accessors.length > 0) gltf.accessors = accessors;
  if (bufferViews.length > 0) gltf.bufferViews = bufferViews;
  if (binOffset > 0) gltf.buffers = [{ byteLength: binOffset }];

  const jsonBytes = new TextEncoder().encode(JSON.stringify(gltf));
  const jsonPad = (4 - (jsonBytes.byteLength % 4)) % 4;
  const jsonChunkLen = jsonBytes.byteLength + jsonPad;
  const hasBin = binOffset > 0;
  const totalLen = 12 + 8 + jsonChunkLen + (hasBin ? 8 + binOffset : 0);

  const out = new Uint8Array(totalLen);
  const dv = new DataView(out.buffer);
  dv.setUint32(0, GLB_MAGIC, true);
  dv.setUint32(4, GLB_VERSION, true);
  dv.setUint32(8, totalLen, true);

  dv.setUint32(12, jsonChunkLen, true);
  dv.setUint32(16, CHUNK_JSON, true);
  out.set(jsonBytes, 20);
  for (let p = 0; p < jsonPad; p++) {
    out[20 + jsonBytes.byteLength + p] = 0x20; // ASCII space padding per glTF 2.0 spec
  }

  if (hasBin) {
    const binHeaderPos = 20 + jsonChunkLen;
    dv.setUint32(binHeaderPos, binOffset, true);
    dv.setUint32(binHeaderPos + 4, CHUNK_BIN, true);
    let cursor = binHeaderPos + 8;
    for (const part of binChunks) {
      out.set(part, cursor);
      cursor += part.byteLength;
    }
  }

  return out;
}
