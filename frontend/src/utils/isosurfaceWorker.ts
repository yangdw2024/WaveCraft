import type { DualIsosurfaceResult } from '../types/quantum';
import type { ColorMode, ColorStops } from './isosurfaceColoring';
import { decodeAndPrepareDualIsosurface, recolorAndPrepareScalars } from './isosurfaceMeshPrep';

export type IsosurfaceWorkerRequest =
  | {
      id: number;
      op: 'decode_and_prepare';
      payload: ArrayBuffer | DualIsosurfaceResult;
    }
  | {
      id: number;
      op: 'recolor_scalars';
      scalars: Float32Array;
      mode: ColorMode;
      range: [number, number];
      customStops?: ColorStops;
    };

export type IsosurfaceWorkerResponse =
  | {
      id: number;
      ok: true;
      op: 'decode_and_prepare';
      result: DualIsosurfaceResult;
    }
  | {
      id: number;
      ok: true;
      op: 'recolor_scalars';
      colors: Float32Array;
      linearColors: Float32Array;
    }
  | {
      id: number;
      ok: false;
      error: string;
    };

interface DedicatedWorkerScope {
  onmessage: ((event: MessageEvent<IsosurfaceWorkerRequest>) => void) | null;
  postMessage: (message: IsosurfaceWorkerResponse, transfer?: Transferable[]) => void;
}

const workerSelf = self as unknown as DedicatedWorkerScope;

workerSelf.onmessage = (event: MessageEvent<IsosurfaceWorkerRequest>) => {
  const msg = event.data;
  try {
    if (msg.op === 'decode_and_prepare') {
      const { result, transferables } = decodeAndPrepareDualIsosurface(msg.payload);
      workerSelf.postMessage({ id: msg.id, ok: true, op: 'decode_and_prepare', result }, transferables);
      return;
    }
    if (msg.op === 'recolor_scalars') {
      const { colors, linearColors, transferables } = recolorAndPrepareScalars(
        msg.scalars,
        msg.mode,
        msg.range,
        msg.customStops
      );
      workerSelf.postMessage(
        { id: msg.id, ok: true, op: 'recolor_scalars', colors, linearColors },
        transferables
      );
    }
  } catch (err) {
    workerSelf.postMessage({
      id: msg.id,
      ok: false,
      error: err instanceof Error ? err.message : String(err),
    });
  }
};
