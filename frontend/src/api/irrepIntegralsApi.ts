import type {
  OrbitalIrrepReport,
  TwoElectronOrbitalIntegralResult,
} from '../types/irrepIntegrals';

export type ReqJsonFn = <T>(url: string, init?: RequestInit) => Promise<T>;

export function buildIrrepIntegralsApi(reqJson: ReqJsonFn) {
  return {
    computeOrbitalIrrep: (
      params: {
        file_path: string;
        scope?: string;
        purity_tolerance?: string;
        abelian_only?: boolean;
      },
      signal?: AbortSignal
    ) =>
      reqJson<{
        task_id: string;
        duration_ms: number;
        report: OrbitalIrrepReport;
        stdout: string;
      }>('/orbital/irrep', {
        method: 'POST',
        body: JSON.stringify(params),
        signal,
      }),

    computeTwoElectronIntegrals: (
      params: {
        file_path: string;
        orb_i: number;
        orb_j: number;
        range_sep_omega?: number | null;
      },
      signal?: AbortSignal
    ) =>
      reqJson<{
        task_id: string;
        duration_ms: number;
        result: TwoElectronOrbitalIntegralResult;
        stdout: string;
      }>('/orbital/two-electron', {
        method: 'POST',
        body: JSON.stringify(params),
        signal,
      }),
  };
}
