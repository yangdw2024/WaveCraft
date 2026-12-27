import { describe, expect, it } from 'vitest';
import { buildMeshGeometry } from '../components/canvas/canvasHelpers';
import {
  decodeAndPrepareDualIsosurface,
  srgbToLinearFloat32,
} from './isosurfaceMeshPrep';
import {
  decodeDualIsosurfaceOffMainThread,
  recolorMeshScalarsOffMainThread,
} from './isosurfaceWorkerClient';

function buildWcisoBinaryFrame(): ArrayBuffer {
  const header = JSON.stringify({
    isovalue: 0.002,
    applied_stride: 1,
    color_scale: 'bwr',
    color_range: [-0.04, 0.04],
    metadata: {
      title: 'H2O',
      comment: 'ESP',
      dimensions: [32, 32, 32],
      origin_angstrom: [-3, -3, -3],
      bounds_angstrom: [
        [-3, 3],
        [-3, 3],
        [-3, 3],
      ],
      min_value: -0.05,
      max_value: 0.05,
      atom_count: 3,
      voxel_count: 32768,
    },
    positive: {
      vertex_count: 3,
      triangle_count: 1,
      has_colors: true,
      has_scalars: true,
    },
    negative: null,
  });
  const headerBytes = new TextEncoder().encode(header);
  const paddedHeaderLen = Math.ceil(headerBytes.byteLength / 4) * 4;
  const payloadFloats = 9 + 9 + 3 + 9; // pos(9) + norm(9) + scalars(3) + colors(9)
  const totalBytes = 12 + paddedHeaderLen + 3 * 4 + payloadFloats * 4;
  const buf = new ArrayBuffer(totalBytes);
  const u8 = new Uint8Array(buf);
  const dv = new DataView(buf);
  u8.set(new TextEncoder().encode('WCISO001'), 0);
  dv.setUint32(8, headerBytes.byteLength, true);
  u8.set(headerBytes, 12);

  let offset = 12 + paddedHeaderLen;
  new Float32Array(buf, offset, 9).set([0, 0, 0, 1, 0, 0, 0, 1, 0]);
  offset += 36;
  new Float32Array(buf, offset, 9).set([0, 0, 1, 0, 0, 1, 0, 0, 1]);
  offset += 36;
  new Uint32Array(buf, offset, 3).set([0, 1, 2]);
  offset += 12;
  new Float32Array(buf, offset, 3).set([-0.04, 0.0, 0.04]);
  offset += 12;
  new Float32Array(buf, offset, 9).set([0.1, 0.1, 1.0, 1.0, 1.0, 1.0, 1.0, 0.1, 0.1]);
  return buf;
}

describe('isosurface Web Worker off-main-thread mesh builder', () => {
  it('decodes WCISO001 binary, precomputes linear_colors, and binds O(1) BufferAttributes', async () => {
    const raw = buildWcisoBinaryFrame();
    const res = await decodeDualIsosurfaceOffMainThread(raw);

    expect(res.applied_stride).toBe(1);
    expect(res.positive.positions).toBeInstanceOf(Float32Array);
    expect(res.positive.indices).toBeInstanceOf(Uint32Array);
    expect(res.positive.linear_colors).toBeInstanceOf(Float32Array);
    expect(res.positive.linear_colors?.length).toBe(9);

    const expectedLinear = srgbToLinearFloat32(res.positive.colors!);
    for (let i = 0; i < 9; i++) {
      expect(res.positive.linear_colors![i]).toBeCloseTo(expectedLinear[i], 6);
    }

    const geom = buildMeshGeometry(res.positive);
    const colorAttr = geom.getAttribute('color');
    expect(colorAttr.array).toBe(res.positive.linear_colors);
  });

  it('computes missing vertex normals and recolors scalar buffers with AbortSignal support', async () => {
    const { result, transferables } = decodeAndPrepareDualIsosurface({
      isovalue: 0.02,
      has_negative: false,
      metadata: {
        title: 'Test',
        comment: 'Test',
        dimensions: [10, 10, 10],
        origin_angstrom: [0, 0, 0],
        bounds_angstrom: [
          [0, 1],
          [0, 1],
          [0, 1],
        ],
        min_value: 0,
        max_value: 1,
        atom_count: 1,
        voxel_count: 1000,
      },
      positive: {
        positions: [0, 0, 0, 2, 0, 0, 0, 2, 0],
        normals: [],
        indices: [0, 1, 2],
        vertex_count: 3,
        triangle_count: 1,
      },
      negative: null,
    });

    expect(result.positive.normals).toHaveLength(9);
    expect(result.positive.normals[2]).toBeCloseTo(1, 5);
    expect(transferables.length).toBeGreaterThanOrEqual(3);

    const recolored = await recolorMeshScalarsOffMainThread(
      new Float32Array([-0.05, 0, 0.05]),
      'bwr',
      [-0.05, 0.05]
    );
    expect(recolored.colors).toHaveLength(9);
    expect(recolored.linearColors).toHaveLength(9);

    const ctrl = new AbortController();
    ctrl.abort();
    await expect(
      decodeDualIsosurfaceOffMainThread(buildWcisoBinaryFrame(), ctrl.signal)
    ).rejects.toThrow(/aborted/i);
  });
});
