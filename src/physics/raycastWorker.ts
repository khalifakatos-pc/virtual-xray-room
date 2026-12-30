import type { MachineParams } from '../types/lab';
import {
  renderRadiographCPU,
  type RadiographResult,
  type RenderOptions,
} from './raycastEngine';
import { renderRadiograph } from './xrayShader';

interface WorkerRequest {
  id: number;
  params: MachineParams;
  options: RenderOptions;
}

interface WorkerResponse {
  id: number;
  result?: RadiographResult;
  error?: string;
}

// Worker runtime handler (runs only inside dedicated Web Worker context)
const isDedicatedWorker =
  typeof self !== 'undefined' &&
  typeof (self as unknown as { importScripts?: unknown }).importScripts === 'function' &&
  typeof document === 'undefined';

if (isDedicatedWorker) {
  self.onmessage = (event: MessageEvent<WorkerRequest>) => {
    const { id, params, options } = event.data;
    try {
      const result = renderRadiographCPU(params, options);
      const transferables: Transferable[] = [
        result.normalized.buffer,
        result.rawDose.buffer,
        result.saturatedMask.buffer,
        result.starvedMask.buffer,
      ];
      const workerSelf = self as unknown as {
        postMessage: (message: WorkerResponse, transfer?: Transferable[]) => void;
      };
      workerSelf.postMessage({ id, result } satisfies WorkerResponse, transferables);
    } catch (err) {
      const message = err instanceof Error ? err.message : 'Worker render error';
      const workerSelf = self as unknown as {
        postMessage: (message: WorkerResponse, transfer?: Transferable[]) => void;
      };
      workerSelf.postMessage({
        id,
        error: message,
      } satisfies WorkerResponse);
    }
  };
}

let cachedWorker: Worker | null = null;
let workerFailed = false;
let nextRequestId = 1;
const pending = new Map<
  number,
  { resolve: (res: RadiographResult) => void; reject: (err: Error) => void }
>();

function getWorker(): Worker | null {
  if (workerFailed || typeof Worker === 'undefined' || typeof window === 'undefined') {
    return null;
  }
  if (cachedWorker) return cachedWorker;

  try {
    const w = new Worker(new URL('./raycastWorker.ts', import.meta.url), {
      type: 'module',
    });
    w.onmessage = (event: MessageEvent<WorkerResponse>) => {
      const { id, result, error } = event.data;
      const entry = pending.get(id);
      if (!entry) return;
      pending.delete(id);
      if (result) {
        entry.resolve(result);
      } else {
        entry.reject(new Error(error ?? 'Unknown worker error'));
      }
    };
    w.onerror = () => {
      workerFailed = true;
      cachedWorker = null;
      for (const [, entry] of pending) {
        entry.reject(new Error('Worker crashed'));
      }
      pending.clear();
    };
    cachedWorker = w;
    return cachedWorker;
  } catch {
    workerFailed = true;
    return null;
  }
}

/**
 * Non-blocking radiograph render helper that offloads CPU fallback rendering to a
 * Web Worker when available, falling back cleanly to renderRadiograph().
 */
export async function renderRadiographAsync(
  params: MachineParams,
  options: RenderOptions = { resolution: 256 }
): Promise<RadiographResult> {
  const worker = getWorker();
  if (!worker) {
    return renderRadiograph(params, options);
  }

  const id = nextRequestId++;
  try {
    return await new Promise<RadiographResult>((resolve, reject) => {
      pending.set(id, { resolve, reject });
      worker.postMessage({ id, params, options } satisfies WorkerRequest);
    });
  } catch {
    return renderRadiograph(params, options);
  }
}
