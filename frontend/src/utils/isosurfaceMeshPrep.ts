import type { DualIsosurfaceResult, IsosurfaceMesh } from '../types/quantum';
import { decodeDualIsosurfaceBinary } from './isosurfaceBinary';
import { recolorMeshFromScalars, type ColorMode, type ColorStops } from './isosurfaceColoring';

export function srgbToLinearFloat32(colors: ArrayLike<number>): Float32Array {
  const n = colors.length;
  const out = new Float32Array(n);
  for (let i = 0; i < n; i++) {
    const c = Math.max(0, Math.min(1, colors[i]));
    out[i] = c <= 0.04045 ? c / 12.92 : ((c + 0.055) / 1.055) ** 2.4;
  }
  return out;
}

function packStandaloneFloat32(src: number[] | Float32Array): Float32Array {
  if (src instanceof Float32Array) {
    if (src.byteOffset === 0 && src.byteLength === src.buffer.byteLength) {
      return src;
    }
    return src.slice();
  }
  return new Float32Array(src);
}

function packStandaloneUint32(src: number[] | Uint32Array): Uint32Array {
  if (src instanceof Uint32Array) {
    if (src.byteOffset === 0 && src.byteLength === src.buffer.byteLength) {
      return src;
    }
    return src.slice();
  }
  return new Uint32Array(src);
}

export function computeVertexNormalsOffThread(
  positions: Float32Array,
  indices: Uint32Array
): Float32Array {
  const normals = new Float32Array(positions.length);
  const triLen = indices.length - (indices.length % 3);
  for (let i = 0; i < triLen; i += 3) {
    const i0 = indices[i] * 3;
    const i1 = indices[i + 1] * 3;
    const i2 = indices[i + 2] * 3;
    if (i0 + 2 >= positions.length || i1 + 2 >= positions.length || i2 + 2 >= positions.length) {
      continue;
    }
    const ax = positions[i1] - positions[i0];
    const ay = positions[i1 + 1] - positions[i0 + 1];
    const az = positions[i1 + 2] - positions[i0 + 2];
    const bx = positions[i2] - positions[i0];
    const by = positions[i2 + 1] - positions[i0 + 1];
    const bz = positions[i2 + 2] - positions[i0 + 2];
    const nx = ay * bz - az * by;
    const ny = az * bx - ax * bz;
    const nz = ax * by - ay * bx;
    normals[i0] += nx;
    normals[i0 + 1] += ny;
    normals[i0 + 2] += nz;
    normals[i1] += nx;
    normals[i1 + 1] += ny;
    normals[i1 + 2] += nz;
    normals[i2] += nx;
    normals[i2 + 1] += ny;
    normals[i2 + 2] += nz;
  }
  for (let v = 0; v < normals.length; v += 3) {
    const len = Math.hypot(normals[v], normals[v + 1], normals[v + 2]);
    if (len > 1e-10) {
      normals[v] /= len;
      normals[v + 1] /= len;
      normals[v + 2] /= len;
    } else {
      normals[v] = 0;
      normals[v + 1] = 1;
      normals[v + 2] = 0;
    }
  }
  return normals;
}

function prepareLobe(mesh: IsosurfaceMesh, transferSet: Set<ArrayBuffer>): IsosurfaceMesh {
  const positions = packStandaloneFloat32(mesh.positions);
  const indices = packStandaloneUint32(mesh.indices);
  const normals =
    mesh.normals && mesh.normals.length === positions.length
      ? packStandaloneFloat32(mesh.normals)
      : computeVertexNormalsOffThread(positions, indices);
  const colors =
    mesh.colors && mesh.colors.length === positions.length
      ? packStandaloneFloat32(mesh.colors)
      : undefined;
  const linear_colors =
    mesh.linear_colors && mesh.linear_colors.length === positions.length
      ? packStandaloneFloat32(mesh.linear_colors)
      : colors
        ? srgbToLinearFloat32(colors)
        : undefined;
  const scalars =
    mesh.scalars && mesh.scalars.length > 0 ? packStandaloneFloat32(mesh.scalars) : undefined;

  transferSet.add(positions.buffer as ArrayBuffer);
  transferSet.add(normals.buffer as ArrayBuffer);
  transferSet.add(indices.buffer as ArrayBuffer);
  if (colors) transferSet.add(colors.buffer as ArrayBuffer);
  if (linear_colors) transferSet.add(linear_colors.buffer as ArrayBuffer);
  if (scalars) transferSet.add(scalars.buffer as ArrayBuffer);

  return {
    positions,
    normals,
    indices,
    ...(colors ? { colors } : {}),
    ...(linear_colors ? { linear_colors } : {}),
    ...(scalars ? { scalars } : {}),
    vertex_count: mesh.vertex_count,
    triangle_count: mesh.triangle_count,
  };
}

export function decodeAndPrepareDualIsosurface(input: ArrayBuffer | DualIsosurfaceResult): {
  result: DualIsosurfaceResult;
  transferables: ArrayBuffer[];
} {
  const parsed = input instanceof ArrayBuffer ? decodeDualIsosurfaceBinary(input) : input;
  const transferSet = new Set<ArrayBuffer>();
  const positive = prepareLobe(parsed.positive, transferSet);
  const negative = parsed.negative ? prepareLobe(parsed.negative, transferSet) : null;
  return {
    result: {
      ...parsed,
      positive,
      negative,
    },
    transferables: Array.from(transferSet),
  };
}

export function recolorAndPrepareScalars(
  scalarsInput: number[] | Float32Array,
  mode: ColorMode,
  range: [number, number],
  customStops?: ColorStops
): {
  colors: Float32Array;
  linearColors: Float32Array;
  transferables: ArrayBuffer[];
} {
  const scalars = scalarsInput instanceof Float32Array ? scalarsInput : new Float32Array(scalarsInput);
  const stubMesh: IsosurfaceMesh = {
    positions: new Float32Array(0),
    normals: new Float32Array(0),
    indices: new Uint32Array(0),
    scalars,
    vertex_count: scalars.length,
    triangle_count: 0,
  };
  const colors = recolorMeshFromScalars(stubMesh, mode, range, customStops);
  const linearColors = srgbToLinearFloat32(colors);
  return {
    colors,
    linearColors,
    transferables: [colors.buffer as ArrayBuffer, linearColors.buffer as ArrayBuffer],
  };
}
