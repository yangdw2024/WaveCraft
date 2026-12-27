import type { EspSuiteDataset, EspSurfaceResult } from '../../types/quantum';
import type { EspBarColorMode } from '../../utils/espColormaps';

export const HARTREE_TO_KCAL = 627.509474;

export type InputMode = 'run' | 'folder' | 'paste';
export type CompareLayout = 'single' | 'grouped' | 'overlay' | 'grid';
export type ExportBg = 'white' | 'transparent' | 'dark';
export type DataSource = 'auto' | 'surfarea' | 'vtx';

export interface LoadedEspEntry {
  id: string;
  dataset: EspSuiteDataset;
  displayName: string;
  color: string;
}

export interface HistogramStyle {
  fontFamily: string;
  titleSize: number;
  labelSize: number;
  tickSize: number;
  barFillRatio: number;
  strokeWidth: number;
  showPeakLabel: boolean;
  showZeroLine: boolean;
  showGrid: boolean;
  showTopRightSpines: boolean;
  barColorMode: EspBarColorMode;
  customStops: [string, string, string];
  multiPaletteKey: string;
  yMaxAuto: boolean;
  yMax: number;
  bg: ExportBg;
  dataSource: DataSource;
}

export const DEFAULT_STYLE: HistogramStyle = {
  fontFamily: 'Arial, Helvetica, sans-serif',
  titleSize: 18,
  labelSize: 16,
  tickSize: 14,
  barFillRatio: 0.88,
  strokeWidth: 1.8,
  showPeakLabel: true,
  showZeroLine: false,
  showGrid: false,
  showTopRightSpines: false,
  barColorMode: 'bwr',
  customStops: ['#2563eb', '#e2e8f0', '#e11d48'],
  multiPaletteKey: 'npg',
  yMaxAuto: true,
  yMax: 30,
  bg: 'white',
  dataSource: 'auto',
};

export interface DescriptorRowDef {
  label: string;
  unit: string;
  key: keyof EspSurfaceResult;
  digits: number;
}

export const DESCRIPTOR_ROWS: DescriptorRowDef[] = [
  { label: 'Vs,min（表面极小值）', unit: 'kcal/mol', key: 'vs_min_kcal', digits: 2 },
  { label: 'Vs,max（表面极大值）', unit: 'kcal/mol', key: 'vs_max_kcal', digits: 2 },
  { label: '总表面积 SASA', unit: 'Å²', key: 'overall_area_angstrom2', digits: 2 },
  { label: '正电势面积 S+', unit: 'Å²', key: 'positive_area_angstrom2', digits: 2 },
  { label: '负电势面积 S-', unit: 'Å²', key: 'negative_area_angstrom2', digits: 2 },
  { label: '总平均电势 Vavg', unit: 'kcal/mol', key: 'overall_avg_kcal', digits: 2 },
  { label: '正平均电势 V+avg', unit: 'kcal/mol', key: 'positive_avg_kcal', digits: 2 },
  { label: '负平均电势 V-avg', unit: 'kcal/mol', key: 'negative_avg_kcal', digits: 2 },
  { label: '总方差 σ²_tot', unit: '(kcal/mol)²', key: 'sigma2_tot_kcal2', digits: 2 },
  { label: '正方差 σ²+', unit: '(kcal/mol)²', key: 'sigma2_pos_kcal2', digits: 2 },
  { label: '负方差 σ²-', unit: '(kcal/mol)²', key: 'sigma2_neg_kcal2', digits: 2 },
  { label: '电荷平衡度 ν', unit: '—', key: 'balance_nu', digits: 4 },
  { label: 'σ²_tot · ν', unit: '(kcal/mol)²', key: 'sigma2_nu_product_kcal2', digits: 2 },
  { label: '内电荷分离度 Π', unit: 'kcal/mol', key: 'internal_charge_sep_pi_kcal', digits: 2 },
  { label: '分子极性指数 MPI', unit: 'eV', key: 'mpi_ev', digits: 4 },
  { label: '分子极性指数 MPI', unit: 'kcal/mol', key: 'mpi_kcal', digits: 2 },
  { label: '非极性面积 (|ESP|≤10)', unit: 'Å²', key: 'nonpolar_area_angstrom2', digits: 2 },
  { label: '非极性面积占比', unit: '%', key: 'nonpolar_area_pct', digits: 2 },
  { label: '极性面积 (|ESP|>10)', unit: 'Å²', key: 'polar_area_angstrom2', digits: 2 },
  { label: '极性面积占比', unit: '%', key: 'polar_area_pct', digits: 2 },
  { label: '总偏度 Skewness', unit: '—', key: 'overall_skewness', digits: 3 },
  { label: '正区偏度 Skew+', unit: '—', key: 'positive_skewness', digits: 3 },
  { label: '负区偏度 Skew-', unit: '—', key: 'negative_skewness', digits: 3 },
  { label: '分子体积 Volume', unit: 'Å³', key: 'volume_angstrom3', digits: 2 },
  { label: '估算密度 ρ (M/V)', unit: 'g/cm³', key: 'density_g_cm3', digits: 4 },
];

export function fmtNum(v: number | null | undefined, digits = 2): string {
  return typeof v === 'number' && Number.isFinite(v) ? v.toFixed(digits) : '—';
}

export function niceUpper(maxVal: number): number {
  if (!Number.isFinite(maxVal) || maxVal <= 0) return 30;
  const step = maxVal <= 15 ? 2 : maxVal <= 35 ? 5 : maxVal <= 60 ? 10 : 20;
  return Math.max(step, Math.ceil((maxVal * 1.12) / step) * step);
}

export function computeYTicks(yMax: number): number[] {
  const step = yMax <= 12 ? 2 : yMax <= 35 ? 5 : yMax <= 60 ? 10 : 20;
  const ticks: number[] = [];
  for (let v = 0; v <= yMax + 1e-6; v += step) {
    ticks.push(Math.round(v * 10) / 10);
  }
  return ticks;
}

export function computeXTicks(xMin: number, xMax: number): number[] {
  const span = xMax - xMin;
  const step = span <= 30 ? 5 : span <= 90 ? 10 : span <= 160 ? 20 : 25;
  const start = Math.ceil(xMin / step) * step;
  const ticks: number[] = [];
  for (let v = start; v <= xMax + 1e-6; v += step) {
    ticks.push(Math.round(v * 10) / 10);
  }
  return ticks;
}

export function exportSvgElementAsSvg(svgEl: SVGSVGElement, filename: string) {
  const serializer = new XMLSerializer();
  let source = serializer.serializeToString(svgEl);
  if (!source.includes('xmlns="http://www.w3.org/2000/svg"')) {
    source = source.replace('<svg', '<svg xmlns="http://www.w3.org/2000/svg"');
  }
  const blob = new Blob([source], { type: 'image/svg+xml;charset=utf-8' });
  const url = URL.createObjectURL(blob);
  const a = document.createElement('a');
  a.href = url;
  a.download = filename;
  a.click();
  URL.revokeObjectURL(url);
}

export function exportSvgElementAsPng(
  svgEl: SVGSVGElement,
  filename: string,
  bg: ExportBg,
  scale = 4,
) {
  const serializer = new XMLSerializer();
  let source = serializer.serializeToString(svgEl);
  if (!source.includes('xmlns="http://www.w3.org/2000/svg"')) {
    source = source.replace('<svg', '<svg xmlns="http://www.w3.org/2000/svg"');
  }
  const vb = svgEl.viewBox.baseVal;
  const w = vb && vb.width > 0 ? vb.width : svgEl.clientWidth || 680;
  const h = vb && vb.height > 0 ? vb.height : svgEl.clientHeight || 520;
  const img = new Image();
  const blob = new Blob([source], { type: 'image/svg+xml;charset=utf-8' });
  const url = URL.createObjectURL(blob);
  img.onload = () => {
    const canvas = document.createElement('canvas');
    canvas.width = Math.round(w * scale);
    canvas.height = Math.round(h * scale);
    const ctx = canvas.getContext('2d');
    if (ctx) {
      if (bg !== 'transparent') {
        ctx.fillStyle = bg === 'dark' ? '#0f172a' : '#ffffff';
        ctx.fillRect(0, 0, canvas.width, canvas.height);
      }
      ctx.drawImage(img, 0, 0, canvas.width, canvas.height);
      const a = document.createElement('a');
      a.href = canvas.toDataURL('image/png');
      a.download = filename;
      a.click();
    }
    URL.revokeObjectURL(url);
  };
  img.onerror = () => URL.revokeObjectURL(url);
  img.src = url;
}

export function downloadTextFile(filename: string, content: string, mime = 'text/plain;charset=utf-8') {
  const blob = new Blob([content], { type: mime });
  const url = URL.createObjectURL(blob);
  const a = document.createElement('a');
  a.href = url;
  a.download = filename;
  a.click();
  URL.revokeObjectURL(url);
}
