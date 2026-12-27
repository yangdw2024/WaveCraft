import type { GtoPrimitiveTerm, ZeroDiskMoBasisPayload } from '../../types/quantum';

const GPU_USAGE = {
  MAP_READ: 0x0001,
  COPY_SRC: 0x0004,
  COPY_DST: 0x0008,
  UNIFORM: 0x0040,
  STORAGE: 0x0080,
} as const;

const GPU_MAP_READ = 0x0001;
const EXP_CUTOFF_ARG = 26.0;

interface GpuBufferLike {
  getMappedRange(offset?: number, size?: number): ArrayBuffer;
  unmap(): void;
  destroy(): void;
}

interface GpuDeviceLike {
  lost?: Promise<unknown>;
  queue: {
    writeBuffer(
      buffer: GpuBufferLike,
      bufferOffset: number,
      data: ArrayBufferView | ArrayBuffer
    ): void;
    submit(commandBuffers: unknown[]): void;
  };
  createBuffer(desc: { size: number; usage: number; mappedAtCreation?: boolean }): GpuBufferLike;
  createShaderModule(desc: { code: string }): unknown;
  createComputePipelineAsync(desc: {
    layout: 'auto';
    compute: { module: unknown; entryPoint: string };
  }): Promise<{ getBindGroupLayout(index: number): unknown }>;
  createBindGroup(desc: {
    layout: unknown;
    entries: Array<{ binding: number; resource: { buffer: GpuBufferLike } }>;
  }): unknown;
  createCommandEncoder(): {
    beginComputePass(): {
      setPipeline(pipeline: unknown): void;
      setBindGroup(index: number, bindGroup: unknown): void;
      dispatchWorkgroups(x: number, y: number, z: number): void;
      end(): void;
    };
    copyBufferToBuffer(
      src: GpuBufferLike,
      srcOffset: number,
      dst: GpuBufferLike,
      dstOffset: number,
      size: number
    ): void;
    finish(): unknown;
  };
}

interface GpuAdapterLike {
  info?: { vendor?: string; architecture?: string; description?: string; device?: string };
  requestDevice(): Promise<GpuDeviceLike>;
}

interface GpuNavigatorLike {
  gpu?: {
    requestAdapter(options?: { powerPreference?: 'high-performance' | 'low-power' }): Promise<GpuAdapterLike | null>;
  };
}

/**
 * WGSL Compute Shader for real-time 3D Cartesian GTO molecular orbital evaluation.
 * Uses 4x4x4 = 64-thread workgroups with uniform workgroup shared-memory primitive tiling
 * (`var<workgroup> tile_prims: array<PrimitiveTerm, 64>`), cutting global VRAM traffic by 64x
 * while strictly satisfying Dawn / Naga WGSL uniformity analysis.
 */
export const ORBITAL_WGSL_SHADER = /* wgsl */ `
struct GridParams {
  dims: vec4<u32>,        // nx, ny, nz, num_prims
  origin_bohr: vec4<f32>, // ox, oy, oz, 0.0
  step_bohr: vec4<f32>,   // sx, sy, sz, 0.0
};

struct PrimitiveTerm {
  center_alpha: vec4<f32>, // cx, cy, cz (Bohr), alpha (Bohr^-2)
  ang_coeff: vec4<f32>,    // lx, ly, lz, pre-normalized MO coeff
};

@group(0) @binding(0) var<uniform> grid: GridParams;
@group(0) @binding(1) var<storage, read> prims: array<PrimitiveTerm>;
@group(0) @binding(2) var<storage, read_write> field_out: array<f32>;

var<workgroup> tile_prims: array<PrimitiveTerm, 64>;

fn pow_int(base: f32, exp_u: u32) -> f32 {
  switch (exp_u) {
    case 0u: { return 1.0; }
    case 1u: { return base; }
    case 2u: { return base * base; }
    case 3u: { return base * base * base; }
    case 4u: {
      let b2 = base * base;
      return b2 * b2;
    }
    default: {
      var acc = 1.0;
      var k = 0u;
      loop {
        if (k >= exp_u) { break; }
        acc = acc * base;
        k = k + 1u;
      }
      return acc;
    }
  }
}

@compute @workgroup_size(4, 4, 4)
fn eval_orbital_main(
  @builtin(global_invocation_id) gid: vec3<u32>,
  @builtin(local_invocation_index) lid: u32
) {
  let nx = grid.dims.x;
  let ny = grid.dims.y;
  let nz = grid.dims.z;
  let num_prims = grid.dims.w;
  let in_bounds = (gid.x < nx) && (gid.y < ny) && (gid.z < nz);

  let px = grid.origin_bohr.x + f32(gid.x) * grid.step_bohr.x;
  let py = grid.origin_bohr.y + f32(gid.y) * grid.step_bohr.y;
  let pz = grid.origin_bohr.z + f32(gid.z) * grid.step_bohr.z;

  var acc: f32 = 0.0;
  let num_tiles = (num_prims + 63u) / 64u;

  for (var t = 0u; t < num_tiles; t = t + 1u) {
    let p_idx = t * 64u + lid;
    if (p_idx < num_prims) {
      tile_prims[lid] = prims[p_idx];
    } else {
      tile_prims[lid] = PrimitiveTerm(vec4<f32>(0.0), vec4<f32>(0.0));
    }
    workgroupBarrier();

    if (in_bounds) {
      let tile_count = min(64u, num_prims - t * 64u);
      for (var k = 0u; k < tile_count; k = k + 1u) {
        let term = tile_prims[k];
        let c = term.ang_coeff.w;
        if (c != 0.0) {
          let dx = px - term.center_alpha.x;
          let dy = py - term.center_alpha.y;
          let dz = pz - term.center_alpha.z;
          let arg = term.center_alpha.w * (dx * dx + dy * dy + dz * dz);
          if (arg <= 26.0) {
            let lx = u32(term.ang_coeff.x + 0.5);
            let ly = u32(term.ang_coeff.y + 0.5);
            let lz = u32(term.ang_coeff.z + 0.5);
            let ang = pow_int(dx, lx) * pow_int(dy, ly) * pow_int(dz, lz);
            acc = acc + c * ang * exp(-arg);
          }
        }
      }
    }
    workgroupBarrier();
  }

  if (in_bounds) {
    let flat_idx = (gid.x * ny + gid.y) * nz + gid.z;
    field_out[flat_idx] = acc;
  }
}
`;

export interface WebGpuProbeStatus {
  available: boolean;
  adapterLabel: string;
}

let cachedContextPromise: Promise<{
  device: GpuDeviceLike;
  pipeline: { getBindGroupLayout(index: number): unknown };
  adapterLabel: string;
} | null> | null = null;

async function getWebGpuComputeContext() {
  if (!cachedContextPromise) {
    cachedContextPromise = (async () => {
      try {
        const nav = (typeof navigator !== 'undefined' ? navigator : undefined) as
          | GpuNavigatorLike
          | undefined;
        if (!nav?.gpu) return null;
        const adapter = await nav.gpu.requestAdapter({ powerPreference: 'high-performance' });
        if (!adapter) return null;
        const info = adapter.info;
        const adapterLabel =
          [info?.description, info?.device, info?.vendor, info?.architecture]
            .filter((s) => s && s.trim().length > 0)[0] || 'WebGPU Hardware Adapter';
        const device = await adapter.requestDevice();
        device.lost?.then(() => {
          cachedContextPromise = null;
        });
        const shaderModule = device.createShaderModule({ code: ORBITAL_WGSL_SHADER });
        const pipeline = await device.createComputePipelineAsync({
          layout: 'auto',
          compute: { module: shaderModule, entryPoint: 'eval_orbital_main' },
        });
        return { device, pipeline, adapterLabel };
      } catch {
        cachedContextPromise = null;
        return null;
      }
    })();
  }
  return cachedContextPromise;
}

export async function probeWebGpuSupport(): Promise<WebGpuProbeStatus> {
  const ctx = await getWebGpuComputeContext();
  if (!ctx) {
    return { available: false, adapterLabel: 'Web Worker CPU 回退' };
  }
  return { available: true, adapterLabel: ctx.adapterLabel };
}

export function packPrimitivesForWgsl(primitives: GtoPrimitiveTerm[]): Float32Array {
  const buf = new Float32Array(Math.max(1, primitives.length) * 8);
  for (let i = 0; i < primitives.length; i++) {
    const p = primitives[i];
    const base = i * 8;
    buf[base] = p.center_bohr[0];
    buf[base + 1] = p.center_bohr[1];
    buf[base + 2] = p.center_bohr[2];
    buf[base + 3] = p.alpha;
    buf[base + 4] = p.lx;
    buf[base + 5] = p.ly;
    buf[base + 6] = p.lz;
    buf[base + 7] = p.coeff;
  }
  return buf;
}

/**
 * Evaluate the 3D MO scalar field `psi[ix, iy, iz]` on GPU via WebGPU WGSL Compute Shader.
 * Returns `null` if WebGPU is unavailable so the caller seamlessly falls back to the Web Worker.
 */
export async function evaluateMoFieldWebGpu(
  payload: ZeroDiskMoBasisPayload
): Promise<{ field: Float32Array; adapterLabel: string } | null> {
  const ctx = await getWebGpuComputeContext();
  if (!ctx) return null;

  const { device, pipeline, adapterLabel } = ctx;
  const [nx, ny, nz] = payload.grid_dims;
  const totalVoxels = nx * ny * nz;
  if (totalVoxels <= 0) {
    return { field: new Float32Array(0), adapterLabel };
  }

  const uniformBuf = new ArrayBuffer(48);
  const u32View = new Uint32Array(uniformBuf, 0, 4);
  u32View[0] = nx;
  u32View[1] = ny;
  u32View[2] = nz;
  u32View[3] = payload.primitives.length;
  const f32View = new Float32Array(uniformBuf, 16, 8);
  f32View[0] = payload.origin_bohr[0];
  f32View[1] = payload.origin_bohr[1];
  f32View[2] = payload.origin_bohr[2];
  f32View[3] = 0;
  f32View[4] = payload.step_bohr[0];
  f32View[5] = payload.step_bohr[1];
  f32View[6] = payload.step_bohr[2];
  f32View[7] = 0;

  const packedPrims = packPrimitivesForWgsl(payload.primitives);
  const fieldByteSize = totalVoxels * 4;

  let gpuUniform: GpuBufferLike | null = null;
  let gpuPrims: GpuBufferLike | null = null;
  let gpuField: GpuBufferLike | null = null;
  let gpuStaging: GpuBufferLike | null = null;

  try {
    gpuUniform = device.createBuffer({
      size: 48,
      usage: GPU_USAGE.UNIFORM | GPU_USAGE.COPY_DST,
    });
    gpuPrims = device.createBuffer({
      size: packedPrims.byteLength,
      usage: GPU_USAGE.STORAGE | GPU_USAGE.COPY_DST,
    });
    gpuField = device.createBuffer({
      size: fieldByteSize,
      usage: GPU_USAGE.STORAGE | GPU_USAGE.COPY_SRC,
    });
    gpuStaging = device.createBuffer({
      size: fieldByteSize,
      usage: GPU_USAGE.MAP_READ | GPU_USAGE.COPY_DST,
    });

    device.queue.writeBuffer(gpuUniform, 0, uniformBuf);
    device.queue.writeBuffer(gpuPrims, 0, packedPrims);

    const bindGroup = device.createBindGroup({
      layout: pipeline.getBindGroupLayout(0),
      entries: [
        { binding: 0, resource: { buffer: gpuUniform } },
        { binding: 1, resource: { buffer: gpuPrims } },
        { binding: 2, resource: { buffer: gpuField } },
      ],
    });

    const encoder = device.createCommandEncoder();
    const pass = encoder.beginComputePass();
    pass.setPipeline(pipeline);
    pass.setBindGroup(0, bindGroup);
    pass.dispatchWorkgroups(Math.ceil(nx / 4), Math.ceil(ny / 4), Math.ceil(nz / 4));
    pass.end();
    encoder.copyBufferToBuffer(gpuField, 0, gpuStaging, 0, fieldByteSize);
    device.queue.submit([encoder.finish()]);

    const mapTarget = gpuStaging as unknown as { mapAsync(mode: number): Promise<void> };
    await mapTarget.mapAsync(GPU_MAP_READ);
    const copy = new Float32Array(gpuStaging.getMappedRange(0, fieldByteSize)).slice();
    gpuStaging.unmap();
    return { field: copy, adapterLabel };
  } catch {
    return null;
  } finally {
    gpuUniform?.destroy();
    gpuPrims?.destroy();
    gpuField?.destroy();
    gpuStaging?.destroy();
  }
}

function powSmallInt(base: number, exp: number): number {
  switch (exp) {
    case 0:
      return 1;
    case 1:
      return base;
    case 2:
      return base * base;
    case 3:
      return base * base * base;
    case 4: {
      const b2 = base * base;
      return b2 * b2;
    }
    default:
      return Math.pow(base, exp);
  }
}

/**
 * Pure TypeScript CPU evaluator matching the WGSL shader 1-to-1, with per-primitive 3D bounding
 * box pruning (`alpha * r^2 <= 26.0`) so off-main-thread Web Worker fallback finishes in ~15-40 ms.
 */
export function evaluateMoFieldCpu(payload: ZeroDiskMoBasisPayload): Float32Array {
  const [nx, ny, nz] = payload.grid_dims;
  const out = new Float32Array(nx * ny * nz);
  if (out.length === 0) return out;

  const [ox, oy, oz] = payload.origin_bohr;
  const [sx, sy, sz] = payload.step_bohr;
  const invSx = sx > 1e-12 ? 1 / sx : 0;
  const invSy = sy > 1e-12 ? 1 / sy : 0;
  const invSz = sz > 1e-12 ? 1 / sz : 0;

  for (let pIdx = 0; pIdx < payload.primitives.length; pIdx++) {
    const p = payload.primitives[pIdx];
    const coeff = p.coeff;
    const alpha = p.alpha;
    if (coeff === 0 || alpha <= 0) continue;

    const rCut = Math.sqrt(EXP_CUTOFF_ARG / alpha);
    const [cx, cy, cz] = p.center_bohr;
    const ixMin = Math.max(0, Math.floor((cx - rCut - ox) * invSx));
    const ixMax = Math.min(nx - 1, Math.ceil((cx + rCut - ox) * invSx));
    const iyMin = Math.max(0, Math.floor((cy - rCut - oy) * invSy));
    const iyMax = Math.min(ny - 1, Math.ceil((cy + rCut - oy) * invSy));
    const izMin = Math.max(0, Math.floor((cz - rCut - oz) * invSz));
    const izMax = Math.min(nz - 1, Math.ceil((cz + rCut - oz) * invSz));
    if (ixMin > ixMax || iyMin > iyMax || izMin > izMax) continue;

    const { lx, ly, lz } = p;
    for (let ix = ixMin; ix <= ixMax; ix++) {
      const dx = ox + ix * sx - cx;
      const dx2 = dx * dx;
      if (alpha * dx2 > EXP_CUTOFF_ARG) continue;
      const pxTerm = coeff * powSmallInt(dx, lx);
      const xOff = ix * ny;

      for (let iy = iyMin; iy <= iyMax; iy++) {
        const dy = oy + iy * sy - cy;
        const dxy2 = dx2 + dy * dy;
        if (alpha * dxy2 > EXP_CUTOFF_ARG) continue;
        const pxyTerm = pxTerm * powSmallInt(dy, ly);
        const xyOff = (xOff + iy) * nz;

        for (let iz = izMin; iz <= izMax; iz++) {
          const dz = oz + iz * sz - cz;
          const arg = alpha * (dxy2 + dz * dz);
          if (arg <= EXP_CUTOFF_ARG) {
            out[xyOff + iz] += pxyTerm * powSmallInt(dz, lz) * Math.exp(-arg);
          }
        }
      }
    }
  }
  return out;
}
