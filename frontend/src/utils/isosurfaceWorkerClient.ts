import type { DualIsosurfaceResult } from '../types/quantum';
import type { ColorMode, ColorStops } from './isosurfaceColoring';
import { decodeAndPrepareDualIsosurface, recolorAndPrepareScalars } from './isosurfaceMeshPrep';
import type { IsosurfaceWorkerRequest, IsosurfaceWorkerResponse } from './isosurfaceWorker';

interface PendingTask {
  resolve: (res: IsosurfaceWorkerResponse) => void;
  reject: (err: unknown) => void;
  cleanup?: () => void;
}

let sharedWorker: Worker | null = null;
let workerDisabled = false;
let nextRequestId = 1;
const pendingTasks = new Map<number, PendingTask>();

function makeAbortError(): Error {
  if (typeof DOMException !== 'undefined') {
    return new DOMException('The operation was aborted.', 'AbortError');
  }
  const err = new Error('The operation was aborted.');
  err.name = 'AbortError';
  return err;
}

function getOrCreateWorker(): Worker | null {
  if (workerDisabled || typeof Worker === 'undefined') {
    return null;
  }
  if (sharedWorker) {
    return sharedWorker;
  }
  try {
    const w = new Worker(new URL('./isosurfaceWorker.ts', import.meta.url), { type: 'module' });
    w.onmessage = (event: MessageEvent<IsosurfaceWorkerResponse>) => {
      const msg = event.data;
      const task = pendingTasks.get(msg.id);
      if (!task) return;
      pendingTasks.delete(msg.id);
      task.cleanup?.();
      if (!msg.ok) {
        task.reject(new Error(msg.error));
      } else {
        task.resolve(msg);
      }
    };
    w.onerror = (ev) => {
      workerDisabled = true;
      sharedWorker = null;
      const err = new Error(ev.message || 'Isosurface Web Worker error');
      for (const [, task] of pendingTasks) {
        task.cleanup?.();
        task.reject(err);
      }
      pendingTasks.clear();
    };
    sharedWorker = w;
    return w;
  } catch {
    workerDisabled = true;
    return null;
  }
}

function dispatchToWorker(
  worker: Worker,
  request: IsosurfaceWorkerRequest,
  transfer: Transferable[],
  signal?: AbortSignal
): Promise<IsosurfaceWorkerResponse> {
  if (signal?.aborted) {
    return Promise.reject(makeAbortError());
  }
  return new Promise<IsosurfaceWorkerResponse>((resolve, reject) => {
    const onAbort = () => {
      pendingTasks.delete(request.id);
      reject(makeAbortError());
    };
    const cleanup = signal
      ? () => signal.removeEventListener('abort', onAbort)
      : undefined;
    if (signal) {
      signal.addEventListener('abort', onAbort, { once: true });
    }
    pendingTasks.set(request.id, { resolve, reject, cleanup });
    worker.postMessage(request, transfer);
  });
}

export async function decodeDualIsosurfaceOffMainThread(
  input: ArrayBuffer | DualIsosurfaceResult,
  signal?: AbortSignal
): Promise<DualIsosurfaceResult> {
  if (signal?.aborted) {
    throw makeAbortError();
  }
  const worker = getOrCreateWorker();
  if (!worker) {
    return decodeAndPrepareDualIsosurface(input).result;
  }
  const id = nextRequestId++;
  const transfer: Transferable[] = input instanceof ArrayBuffer ? [input] : [];
  const res = await dispatchToWorker(
    worker,
    { id, op: 'decode_and_prepare', payload: input },
    transfer,
    signal
  );
  if (res.ok && res.op === 'decode_and_prepare') {
    return res.result;
  }
  throw new Error('Unexpected worker response for decode_and_prepare');
}

export async function recolorMeshScalarsOffMainThread(
  scalarsInput: number[] | Float32Array,
  mode: ColorMode,
  range: [number, number],
  customStops?: ColorStops,
  signal?: AbortSignal
): Promise<{ colors: Float32Array; linearColors: Float32Array }> {
  if (signal?.aborted) {
    throw makeAbortError();
  }
  const worker = getOrCreateWorker();
  if (!worker) {
    const sync = recolorAndPrepareScalars(scalarsInput, mode, range, customStops);
    return { colors: sync.colors, linearColors: sync.linearColors };
  }
  const id = nextRequestId++;
  // Copy scalars slice so caller retains ownership of mesh.scalars for future colorbar drags!
  const scalarsCopy =
    scalarsInput instanceof Float32Array ? scalarsInput.slice() : new Float32Array(scalarsInput);
  const res = await dispatchToWorker(
    worker,
    { id, op: 'recolor_scalars', scalars: scalarsCopy, mode, range, customStops },
    [scalarsCopy.buffer],
    signal
  );
  if (res.ok && res.op === 'recolor_scalars') {
    return { colors: res.colors, linearColors: res.linearColors };
  }
  throw new Error('Unexpected worker response for recolor_scalars');
}
