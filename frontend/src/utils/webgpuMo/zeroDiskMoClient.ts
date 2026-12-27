import type { DualIsosurfaceResult, ZeroDiskMoBasisPayload } from '../../types/quantum';
import {
  evaluateMoFieldCpu,
  evaluateMoFieldWebGpu,
  probeWebGpuSupport,
  type WebGpuProbeStatus,
} from './wgslOrbitalCompute';
import { extractDualIsosurfaceFromField } from './zeroDiskMarchingCubes';
import type { ZeroDiskWorkerRequest, ZeroDiskWorkerResponse } from './zeroDiskMoWorker';

interface PendingJob {
  resolve: (res: { field?: Float32Array; surface: DualIsosurfaceResult }) => void;
  reject: (err: Error) => void;
  cleanup?: () => void;
}

let sharedWorker: Worker | null = null;
let workerDisabled = false;
let nextId = 1;
const pendingJobs = new Map<number, PendingJob>();

function getZeroDiskWorker(): Worker | null {
  if (workerDisabled || typeof Worker === 'undefined') return null;
  if (sharedWorker) return sharedWorker;
  try {
    const w = new Worker(new URL('./zeroDiskMoWorker.ts', import.meta.url), { type: 'module' });
    w.onmessage = (ev: MessageEvent<ZeroDiskWorkerResponse>) => {
      const msg = ev.data;
      const job = pendingJobs.get(msg.id);
      if (!job) return;
      pendingJobs.delete(msg.id);
      job.cleanup?.();
      if (msg.ok && msg.surface) {
        job.resolve({ field: msg.field, surface: msg.surface });
      } else {
        job.reject(new Error(msg.error || 'Zero-disk MO Worker failed'));
      }
    };
    w.onerror = () => {
      workerDisabled = true;
      sharedWorker = null;
      for (const [id, job] of pendingJobs.entries()) {
        pendingJobs.delete(id);
        job.cleanup?.();
        job.reject(new Error('Zero-disk MO Worker crashed'));
      }
    };
    sharedWorker = w;
    return w;
  } catch {
    workerDisabled = true;
    return null;
  }
}

function runInWorker(
  buildReq: (id: number) => { req: ZeroDiskWorkerRequest; transfer?: Transferable[] },
  signal?: AbortSignal
): Promise<{ field?: Float32Array; surface: DualIsosurfaceResult }> {
  if (signal?.aborted) {
    return Promise.reject(new DOMException('Aborted', 'AbortError'));
  }
  const worker = getZeroDiskWorker();
  if (!worker) {
    return Promise.reject(new Error('Worker unavailable'));
  }
  return new Promise((resolve, reject) => {
    const id = nextId++;
    const onAbort = () => {
      if (pendingJobs.delete(id)) {
        reject(new DOMException('Aborted', 'AbortError'));
      }
    };
    signal?.addEventListener('abort', onAbort, { once: true });
    pendingJobs.set(id, {
      resolve,
      reject,
      cleanup: () => signal?.removeEventListener('abort', onAbort),
    });
    const { req, transfer } = buildReq(id);
    if (transfer && transfer.length > 0) {
      worker.postMessage(req, transfer);
    } else {
      worker.postMessage(req);
    }
  });
}

export interface ZeroDiskMoCachedVolume {
  payload: ZeroDiskMoBasisPayload;
  field: Float32Array;
  backend: 'webgpu-wgsl' | 'worker-cpu';
  adapterLabel: string;
  computeMs: number;
}

export { probeWebGpuSupport, type WebGpuProbeStatus };

/**
 * Evaluate a 3D molecular orbital volume in memory via WebGPU WGSL Compute Shader
 * (falling back automatically to the off-main-thread Web Worker CPU evaluator)
 * and extract dual-phase Marching Cubes meshes with zero Multiwfn / disk `.cub` I/O.
 */
export async function computeZeroDiskMoSurface(
  payload: ZeroDiskMoBasisPayload,
  isovalue: number,
  fullRes = true,
  signal?: AbortSignal
): Promise<{ volume: ZeroDiskMoCachedVolume; surface: DualIsosurfaceResult }> {
  const t0 = typeof performance !== 'undefined' ? performance.now() : Date.now();
  const gpuRes = await evaluateMoFieldWebGpu(payload);

  if (signal?.aborted) {
    throw new DOMException('Aborted', 'AbortError');
  }

  if (gpuRes) {
    const fieldCopyForWorker = gpuRes.field.slice();
    let surface: DualIsosurfaceResult;
    try {
      const wRes = await runInWorker(
        (id) => ({
          req: {
            id,
            kind: 'mesh_only',
            field: fieldCopyForWorker,
            payload,
            isovalue,
            fullRes,
          },
          transfer: [fieldCopyForWorker.buffer],
        }),
        signal
      );
      surface = wRes.surface;
    } catch (err) {
      if (signal?.aborted) throw err;
      surface = extractDualIsosurfaceFromField(gpuRes.field, payload, isovalue, fullRes);
    }
    const computeMs = Math.max(
      1,
      Math.round((typeof performance !== 'undefined' ? performance.now() : Date.now()) - t0)
    );
    return {
      volume: {
        payload,
        field: gpuRes.field,
        backend: 'webgpu-wgsl',
        adapterLabel: gpuRes.adapterLabel,
        computeMs,
      },
      surface,
    };
  }

  // Fallback: off-main-thread Web Worker CPU GTO grid evaluation + Marching Cubes
  try {
    const wRes = await runInWorker(
      (id) => ({
        req: { id, kind: 'eval_and_mesh', payload, isovalue, fullRes },
      }),
      signal
    );
    const computeMs = Math.max(
      1,
      Math.round((typeof performance !== 'undefined' ? performance.now() : Date.now()) - t0)
    );
    return {
      volume: {
        payload,
        field: wRes.field ?? evaluateMoFieldCpu(payload),
        backend: 'worker-cpu',
        adapterLabel: 'Web Worker CPU 回退',
        computeMs,
      },
      surface: wRes.surface,
    };
  } catch (err) {
    if (signal?.aborted) throw err;
    const field = evaluateMoFieldCpu(payload);
    const surface = extractDualIsosurfaceFromField(field, payload, isovalue, fullRes);
    const computeMs = Math.max(
      1,
      Math.round((typeof performance !== 'undefined' ? performance.now() : Date.now()) - t0)
    );
    return {
      volume: {
        payload,
        field,
        backend: 'worker-cpu',
        adapterLabel: 'CPU 内存直算',
        computeMs,
      },
      surface,
    };
  }
}

/**
 * Re-extract positive/negative orbital isosurfaces instantaneously from an already-evaluated
 * `ZeroDiskMoCachedVolume` when dragging the Isovalue slider (`0` HTTP requests, `0` disk I/O).
 */
export async function reextractZeroDiskMoSurface(
  volume: ZeroDiskMoCachedVolume,
  isovalue: number,
  fullRes = true,
  signal?: AbortSignal
): Promise<DualIsosurfaceResult> {
  const fieldSlice = volume.field.slice();
  try {
    const wRes = await runInWorker(
      (id) => ({
        req: {
          id,
          kind: 'mesh_only',
          field: fieldSlice,
          payload: volume.payload,
          isovalue,
          fullRes,
        },
        transfer: [fieldSlice.buffer],
      }),
      signal
    );
    return wRes.surface;
  } catch (err) {
    if (signal?.aborted) throw err;
    return extractDualIsosurfaceFromField(volume.field, volume.payload, isovalue, fullRes);
  }
}
