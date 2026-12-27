import type { DualIsosurfaceResult, ZeroDiskMoBasisPayload } from '../../types/quantum';
import { evaluateMoFieldCpu } from './wgslOrbitalCompute';
import { extractDualIsosurfaceFromField } from './zeroDiskMarchingCubes';

export type ZeroDiskWorkerRequest =
  | {
      id: number;
      kind: 'eval_and_mesh';
      payload: ZeroDiskMoBasisPayload;
      isovalue: number;
      fullRes: boolean;
    }
  | {
      id: number;
      kind: 'mesh_only';
      field: Float32Array;
      payload: ZeroDiskMoBasisPayload;
      isovalue: number;
      fullRes: boolean;
    };

export interface ZeroDiskWorkerResponse {
  id: number;
  ok: boolean;
  field?: Float32Array;
  surface?: DualIsosurfaceResult;
  error?: string;
}

function collectTransferBuffers(
  surface: DualIsosurfaceResult,
  field?: Float32Array
): ArrayBuffer[] {
  const set = new Set<ArrayBuffer>();
  if (field && field.buffer instanceof ArrayBuffer) {
    set.add(field.buffer);
  }
  for (const lobe of [surface.positive, surface.negative]) {
    if (!lobe) continue;
    for (const arr of [lobe.positions, lobe.normals, lobe.indices]) {
      if (arr && ArrayBuffer.isView(arr) && arr.buffer instanceof ArrayBuffer) {
        set.add(arr.buffer);
      }
    }
  }
  return Array.from(set);
}

const workerScope = self as unknown as {
  onmessage: ((ev: MessageEvent<ZeroDiskWorkerRequest>) => void) | null;
  postMessage: (msg: ZeroDiskWorkerResponse, transfer?: Transferable[]) => void;
};

workerScope.onmessage = (ev: MessageEvent<ZeroDiskWorkerRequest>) => {
  const msg = ev.data;
  try {
    if (msg.kind === 'eval_and_mesh') {
      const field = evaluateMoFieldCpu(msg.payload);
      const fieldCopyForCaller = field.slice();
      const surface = extractDualIsosurfaceFromField(field, msg.payload, msg.isovalue, msg.fullRes);
      const transfers = collectTransferBuffers(surface, fieldCopyForCaller);
      workerScope.postMessage(
        { id: msg.id, ok: true, field: fieldCopyForCaller, surface },
        transfers
      );
    } else {
      const surface = extractDualIsosurfaceFromField(
        msg.field,
        msg.payload,
        msg.isovalue,
        msg.fullRes
      );
      const transfers = collectTransferBuffers(surface);
      workerScope.postMessage({ id: msg.id, ok: true, surface }, transfers);
    }
  } catch (err) {
    workerScope.postMessage({
      id: msg.id,
      ok: false,
      error: err instanceof Error ? err.message : String(err),
    });
  }
};
