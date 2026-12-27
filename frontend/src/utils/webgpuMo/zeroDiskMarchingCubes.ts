import type {
  CubeMetadata,
  DualIsosurfaceResult,
  IsosurfaceMesh,
  ZeroDiskMoBasisPayload,
} from '../../types/quantum';
import { EDGE_TABLE, TRI_TABLE_FLAT } from './marchingCubesTables';

const CORNER_OFFSETS: ReadonlyArray<readonly [number, number, number]> = [
  [0, 0, 0],
  [1, 0, 0],
  [1, 1, 0],
  [0, 1, 0],
  [0, 0, 1],
  [1, 0, 1],
  [1, 1, 1],
  [0, 1, 1],
];

const EDGE_CONN: ReadonlyArray<readonly [number, number]> = [
  [0, 1],
  [1, 2],
  [2, 3],
  [3, 0],
  [4, 5],
  [5, 6],
  [6, 7],
  [7, 4],
  [0, 4],
  [1, 5],
  [2, 6],
  [3, 7],
];

function extractSingleSignedLobe(
  field: Float32Array,
  dims: [number, number, number],
  originAng: [number, number, number],
  stepAng: [number, number, number],
  isovalue: number,
  negate: boolean,
  stride: number
): IsosurfaceMesh {
  const [nx, ny, nz] = dims;
  if (nx < 2 || ny < 2 || nz < 2 || field.length < nx * ny * nz) {
    return {
      positions: new Float32Array(0),
      normals: new Float32Array(0),
      indices: new Uint32Array(0),
      vertex_count: 0,
      triangle_count: 0,
    };
  }

  const sign = negate ? -1 : 1;
  const [ox, oy, oz] = originAng;
  const [sx, sy, sz] = stepAng;
  const inv2Sx = sx > 1e-12 ? 1 / (2 * sx) : 1;
  const inv2Sy = sy > 1e-12 ? 1 / (2 * sy) : 1;
  const inv2Sz = sz > 1e-12 ? 1 / (2 * sz) : 1;

  const getVal = (ix: number, iy: number, iz: number) =>
    field[(ix * ny + iy) * nz + iz] * sign;

  const gradAt = (ix: number, iy: number, iz: number, out: [number, number, number]) => {
    const gx =
      ix > 0 && ix + 1 < nx
        ? (getVal(ix + 1, iy, iz) - getVal(ix - 1, iy, iz)) * inv2Sx
        : ix + 1 < nx
          ? (getVal(ix + 1, iy, iz) - getVal(ix, iy, iz)) / Math.max(sx, 1e-12)
          : (getVal(ix, iy, iz) - getVal(Math.max(0, ix - 1), iy, iz)) / Math.max(sx, 1e-12);
    const gy =
      iy > 0 && iy + 1 < ny
        ? (getVal(ix, iy + 1, iz) - getVal(ix, iy - 1, iz)) * inv2Sy
        : iy + 1 < ny
          ? (getVal(ix, iy + 1, iz) - getVal(ix, iy, iz)) / Math.max(sy, 1e-12)
          : (getVal(ix, iy, iz) - getVal(ix, Math.max(0, iy - 1), iz)) / Math.max(sy, 1e-12);
    const gz =
      iz > 0 && iz + 1 < nz
        ? (getVal(ix, iy, iz + 1) - getVal(ix, iy, iz - 1)) * inv2Sz
        : iz + 1 < nz
          ? (getVal(ix, iy, iz + 1) - getVal(ix, iy, iz)) / Math.max(sz, 1e-12)
          : (getVal(ix, iy, iz) - getVal(ix, iy, Math.max(0, iz - 1))) / Math.max(sz, 1e-12);
    out[0] = -gx;
    out[1] = -gy;
    out[2] = -gz;
  };

  const cellsX = Math.floor((nx - 1) / stride);
  const cellsY = Math.floor((ny - 1) / stride);
  const cellsZ = Math.floor((nz - 1) / stride);
  const width = cellsZ + 1;
  const slabSize = (cellsY + 1) * width * 3;
  let near = new Int32Array(slabSize).fill(-1);
  let far = new Int32Array(slabSize).fill(-1);

  const posArr: number[] = [];
  const normArr: number[] = [];
  const idxArr: number[] = [];
  const vals = new Float64Array(8);
  const vertIds = new Uint32Array(12);
  const gA: [number, number, number] = [0, 0, 0];
  const gB: [number, number, number] = [0, 0, 0];

  for (let cx = 0; cx < cellsX; cx++) {
    const tmp = near;
    near = far;
    far = tmp;
    far.fill(-1);
    const ix = cx * stride;

    for (let cy = 0; cy < cellsY; cy++) {
      const iy = cy * stride;
      for (let cz = 0; cz < cellsZ; cz++) {
        const iz = cz * stride;
        let cubeIndex = 0;
        for (let c = 0; c < 8; c++) {
          const off = CORNER_OFFSETS[c];
          const v = getVal(ix + off[0] * stride, iy + off[1] * stride, iz + off[2] * stride);
          vals[c] = v;
          if (v < isovalue) {
            cubeIndex |= 1 << c;
          }
        }

        const edges = EDGE_TABLE[cubeIndex];
        if (edges === 0) continue;

        for (let e = 0; e < 12; e++) {
          if ((edges & (1 << e)) === 0) continue;
          const [a, b] = EDGE_CONN[e];
          const p = CORNER_OFFSETS[a];
          const q = CORNER_OFFSETS[b];
          const axis = p[0] !== q[0] ? 0 : p[1] !== q[1] ? 1 : 2;
          const slab = Math.min(p[0], q[0]) === 0 ? near : far;
          const key = ((cy + Math.min(p[1], q[1])) * width + (cz + Math.min(p[2], q[2]))) * 3 + axis;
          let vId = slab[key];
          if (vId < 0) {
            vId = posArr.length / 3;
            slab[key] = vId;
            const delta = vals[b] - vals[a];
            const mu = Math.abs(delta) < 1e-12 ? 0.5 : Math.max(0, Math.min(1, (isovalue - vals[a]) / delta));

            const ax = ix + p[0] * stride;
            const ay = iy + p[1] * stride;
            const az = iz + p[2] * stride;
            const bx = ix + q[0] * stride;
            const by = iy + q[1] * stride;
            const bz = iz + q[2] * stride;

            posArr.push(
              ox + (ax + mu * (bx - ax)) * sx,
              oy + (ay + mu * (by - ay)) * sy,
              oz + (az + mu * (bz - az)) * sz
            );

            gradAt(ax, ay, az, gA);
            gradAt(bx, by, bz, gB);
            let nxVal = gA[0] + mu * (gB[0] - gA[0]);
            let nyVal = gA[1] + mu * (gB[1] - gA[1]);
            let nzVal = gA[2] + mu * (gB[2] - gA[2]);
            const nLen = Math.hypot(nxVal, nyVal, nzVal);
            if (nLen > 1e-12) {
              nxVal /= nLen;
              nyVal /= nLen;
              nzVal /= nLen;
            } else {
              nxVal = 0;
              nyVal = 0;
              nzVal = 1;
            }
            normArr.push(nxVal, nyVal, nzVal);
          }
          vertIds[e] = vId;
        }

        const triBase = cubeIndex * 16;
        for (let t = 0; t < 15; t += 3) {
          const e0 = TRI_TABLE_FLAT[triBase + t];
          if (e0 < 0) break;
          const e1 = TRI_TABLE_FLAT[triBase + t + 1];
          const e2 = TRI_TABLE_FLAT[triBase + t + 2];
          idxArr.push(vertIds[e0], vertIds[e1], vertIds[e2]);
        }
      }
    }
  }

  const positions = new Float32Array(posArr);
  const normals = new Float32Array(normArr);
  const indices = new Uint32Array(idxArr);
  return {
    positions,
    normals,
    indices,
    vertex_count: positions.length / 3,
    triangle_count: indices.length / 3,
  };
}

/**
 * Extract positive (`+iso`) and negative (`-iso`) orbital lobes directly from a WebGPU / Worker
 * `Float32Array` 3D grid with zero HTTP round-trips and zero disk `.cub` files.
 */
export function extractDualIsosurfaceFromField(
  field: Float32Array,
  payload: ZeroDiskMoBasisPayload,
  isovalue: number,
  fullRes = true
): DualIsosurfaceResult {
  const iso = Number.isFinite(isovalue) ? Math.max(1e-5, Math.abs(isovalue)) : 0.03;
  const [nx, ny, nz] = payload.grid_dims;
  const maxDim = Math.max(nx, ny, nz);
  const stride = !fullRes && maxDim > 112 ? 2 : 1;

  let minVal = Infinity;
  let maxVal = -Infinity;
  for (let i = 0; i < field.length; i++) {
    const v = field[i];
    if (v < minVal) minVal = v;
    if (v > maxVal) maxVal = v;
  }
  if (!Number.isFinite(minVal)) {
    minVal = 0;
    maxVal = 0;
  }

  const positive = extractSingleSignedLobe(
    field,
    payload.grid_dims,
    payload.origin_angstrom,
    payload.step_angstrom,
    iso,
    false,
    stride
  );
  const negCandidate =
    minVal <= -iso
      ? extractSingleSignedLobe(
          field,
          payload.grid_dims,
          payload.origin_angstrom,
          payload.step_angstrom,
          iso,
          true,
          stride
        )
      : null;
  const negative = negCandidate && negCandidate.triangle_count > 0 ? negCandidate : null;

  const [dsx, dsy, dsz] = payload.step_angstrom;
  const metadata: CubeMetadata = {
    title: `Zero-Disk WebGPU MO #${payload.orbital_index} (${payload.orbital_label || payload.spin_type})`,
    comment: `Evaluated in memory from ${payload.source_format} (${payload.num_primitives} primitives)`,
    dimensions: payload.grid_dims,
    origin_angstrom: payload.origin_angstrom,
    step_angstrom: [
      [dsx, 0, 0],
      [0, dsy, 0],
      [0, 0, dsz],
    ],
    bounds_angstrom: payload.bounds_angstrom,
    min_value: minVal,
    max_value: maxVal,
    atom_count: payload.num_atoms,
    voxel_count: field.length,
  };

  return {
    isovalue: iso,
    has_negative: negative !== null,
    positive,
    negative,
    metadata,
    applied_stride: stride,
  };
}
