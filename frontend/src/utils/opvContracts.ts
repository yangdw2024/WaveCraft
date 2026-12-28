import type { DualIsosurfaceResult, MoleculeInspection } from '../types/quantum';

export const OPV_MOLECULE_SCHEMA = 'opv.molecule.v1' as const;
export const MOLNOVA_SCENE_SCHEMA = 'molnova.scene.v1' as const;
export const ECOFIG_STYLE_SCHEMA = 'ecofig.style.v1' as const;

export interface OpvMoleculeContractV1 {
  schema: typeof OPV_MOLECULE_SCHEMA;
  source: {
    doi: string;
    title: string;
    extraction_method: string;
    confidence: number;
  };
  molecule: {
    name: string;
    role: string;
    smiles: string;
    repeat_unit_smiles?: string;
    polymer_class?: string;
    unit2_smiles?: string;
    unit1_mol_frac?: number;
    charge: number;
    multiplicity: number;
    geometry_xyz?: string;
  };
  device_metrics: {
    blend_partner?: string;
    pce_pct?: number;
    voc_v?: number;
    jsc_ma_cm2?: number;
    ff_pct?: number;
  };
  quantum_metrics?: {
    formula?: string | null;
    total_energy_hartree?: number | null;
    homo_ev?: number | null;
    lumo_ev?: number | null;
    homo_lumo_gap_ev?: number | null;
  };
}

export interface MolNovaVolumetricCubeSpec {
  path: string;
  color_cube: string | null;
  isovalue: number;
  colormap: string;
  range: [number, number];
  material: string;
}

export interface MolNovaSceneContractV1 {
  schema: typeof MOLNOVA_SCENE_SCHEMA;
  style_contract: typeof ECOFIG_STYLE_SCHEMA;
  title: string;
  preset: string;
  background: 'transparent' | 'white' | 'dark';
  projection: 'orthographic' | 'perspective';
  resolution: [number, number];
  dpi: number;
  lighting: {
    style: string;
    ao_samples: number;
    ao_ambient: number;
    ao_direct: number;
    shadows: string;
    renderer?: 'pathtrace' | 'raster';
    spp?: number;
    bounces?: number;
  };
  inputs: {
    structure: string;
    trajectory: null;
    topology: null;
    volumetric_cubes: MolNovaVolumetricCubeSpec[];
  };
  layers: Array<{
    selection: string;
    style: string;
    ball_scale: number;
    bond_radius: number;
    color_mode: string;
    accent_color: string;
    material: string;
    opacity: number;
  }>;
  overlays?: {
    show_colorbar: boolean;
    show_scale_bar: boolean;
    colorbar_unit?: string;
  };
}

export function sanitizeContractStem(rawPathOrName: string): string {
  const base = rawPathOrName.replace(/^.*[/\\]/, '').replace(/\.[^.]+$/, '');
  const cleaned = base
    .replace(/[^A-Za-z0-9_-]+/g, '_')
    .replace(/^_+|_+$/g, '')
    .slice(0, 64);
  return cleaned || 'wavecraft_molecule';
}

export function buildInlineXyzFromInspection(inspection: MoleculeInspection): string {
  const stem = sanitizeContractStem(inspection.file_name || inspection.file_path);
  const header = `${inspection.atoms.length}\nWaveCraft ${stem} (${inspection.summary.formula || ''})\n`;
  const body = inspection.atoms
    .map(
      (a) =>
        `${a.symbol.padEnd(3, ' ')} ${a.x.toFixed(8).padStart(14, ' ')} ${a.y
          .toFixed(8)
          .padStart(14, ' ')} ${a.z.toFixed(8).padStart(14, ' ')}`
    )
    .join('\n');
  return `${header}${body}\n`;
}

export function buildOpvMoleculeContract(
  inspection: MoleculeInspection,
  options?: {
    baseStem?: string;
    useRelativeXyz?: boolean;
    existing?: OpvMoleculeContractV1 | null;
  }
): OpvMoleculeContractV1 {
  const stem = sanitizeContractStem(
    options?.baseStem || options?.existing?.molecule.name || inspection.file_name || inspection.file_path
  );
  const s = inspection.summary;
  const charge = s.net_charge !== null && s.net_charge !== undefined ? Math.round(s.net_charge) : 0;
  const multiplicity = s.multiplicity && s.multiplicity >= 1 ? Math.round(s.multiplicity) : 1;
  const prev = options?.existing;

  return {
    schema: OPV_MOLECULE_SCHEMA,
    source: {
      doi: prev?.source?.doi ?? '',
      title: prev?.source?.title || s.title || stem,
      extraction_method: prev?.source?.extraction_method || 'wavecraft',
      confidence: prev?.source?.confidence ?? 1.0,
    },
    molecule: {
      name: prev?.molecule?.name || stem,
      role: prev?.molecule?.role || 'acceptor',
      smiles: prev?.molecule?.smiles ?? '',
      ...(prev?.molecule?.repeat_unit_smiles
        ? { repeat_unit_smiles: prev.molecule.repeat_unit_smiles }
        : {}),
      ...(prev?.molecule?.polymer_class ? { polymer_class: prev.molecule.polymer_class } : {}),
      ...(prev?.molecule?.unit2_smiles ? { unit2_smiles: prev.molecule.unit2_smiles } : {}),
      ...(prev?.molecule?.unit1_mol_frac !== undefined
        ? { unit1_mol_frac: prev.molecule.unit1_mol_frac }
        : {}),
      charge,
      multiplicity,
      geometry_xyz: options?.useRelativeXyz
        ? `${stem}_coords.xyz`
        : buildInlineXyzFromInspection(inspection),
    },
    device_metrics: {
      ...(prev?.device_metrics || {}),
    },
    quantum_metrics: {
      formula: s.formula ?? null,
      total_energy_hartree: s.total_energy_hartree ?? null,
      homo_ev: s.homo_energy_ev ?? null,
      lumo_ev: s.lumo_energy_ev ?? null,
      homo_lumo_gap_ev: s.homo_lumo_gap_ev ?? null,
    },
  };
}

export function buildMolNovaSceneContract(params: {
  title: string;
  baseStem: string;
  background?: string;
  iso?: DualIsosurfaceResult | null;
  cubeFileNames?: string[];
  renderer?: 'pathtrace' | 'raster';
  spp?: number;
  bounces?: number;
  dpi?: number;
  resolution?: [number, number];
  showColorbar?: boolean;
  showScaleBar?: boolean;
}): MolNovaSceneContractV1 {
  const stem = sanitizeContractStem(params.baseStem || params.title);
  const bgRaw = (params.background || '').toLowerCase();
  const background: 'transparent' | 'white' | 'dark' =
    bgRaw === '#ffffff' || bgRaw === 'white'
      ? 'white'
      : bgRaw === 'transparent' || !bgRaw
        ? 'transparent'
        : 'transparent';

  const cleanCubes = (params.cubeFileNames || [])
    .map((n) => n.replace(/^.*[/\\]/, '').trim())
    .filter((n) => /\.(cub|cube)$/i.test(n) && !n.includes('..') && !n.includes(':'));

  const volumetricCubes: MolNovaVolumetricCubeSpec[] = [];
  const sl2r = cleanCubes.find((n) => n.toLowerCase().includes('sl2r')) || null;
  const espColorCube =
    cleanCubes.find((n) => /(^|[_-])(tot)?esp(\.|[_-]|$)/i.test(n) && !/density/i.test(n)) || null;
  const densityCube = cleanCubes.find((n) => /density/i.test(n)) || null;

  for (const cname of cleanCubes) {
    if (cname === sl2r) continue;
    if (cname === espColorCube && densityCube) continue;
    const isIgmh = /dg_inter|rdg/i.test(cname);
    const isEspDensity = cname === densityCube && Boolean(espColorCube);
    volumetricCubes.push({
      path: cname,
      color_cube: isIgmh ? sl2r : isEspDensity ? espColorCube : null,
      isovalue: params.iso?.isovalue ?? (isEspDensity ? 0.001 : isIgmh ? 0.005 : 0.02),
      colormap: isEspDensity
        ? 'bwr'
        : params.iso?.color_scale === 'bwr'
          ? 'bwr'
          : isIgmh
            ? 'bgr'
            : 'bwr',
      range:
        params.iso?.color_range ??
        (isEspDensity ? [-0.03, 0.03] : isIgmh ? [-0.05, 0.05] : [-0.04, 0.04]),
      material: isEspDensity ? 'edgy_glass' : 'glossy',
    });
  }

  if (volumetricCubes.length === 0 && params.iso) {
    const isEsp = params.iso.color_scale === 'bwr';
    const isMapped = Boolean(params.iso.color_range);
    volumetricCubes.push({
      path: isEsp ? `${stem}_density.cub` : isMapped ? `${stem}_dg_inter.cub` : `${stem}_orbital.cub`,
      color_cube: isEsp ? `${stem}_esp.cub` : isMapped ? `${stem}_sl2r.cub` : null,
      isovalue: params.iso.isovalue,
      colormap: isEsp ? 'bwr' : 'bgr',
      range: params.iso.color_range ?? [-0.05, 0.05],
      material: isEsp ? 'edgy_glass' : 'glossy',
    });
  }

  const hasColorCube = volumetricCubes.some((v) => Boolean(v.color_cube));
  const renderer = params.renderer ?? 'pathtrace';
  const spp = params.spp ?? 64;
  const bounces = params.bounces ?? 2;

  return {
    schema: MOLNOVA_SCENE_SCHEMA,
    style_contract: ECOFIG_STYLE_SCHEMA,
    title: params.title || stem,
    preset: 'journal-glossy-cpk',
    background,
    projection: 'orthographic',
    resolution: params.resolution ?? [2400, 1800],
    dpi: params.dpi ?? 600,
    lighting: {
      style: 'ao-glossy-tachyon',
      ao_samples: 32,
      ao_ambient: 0.8,
      ao_direct: 0.42,
      shadows: 'soft',
      renderer,
      spp,
      bounces,
    },
    inputs: {
      structure: `${stem}_coords.xyz`,
      trajectory: null,
      topology: null,
      volumetric_cubes: volumetricCubes,
    },
    layers: [
      {
        selection: 'all',
        style: 'cpk_ball_stick',
        ball_scale: 0.85,
        bond_radius: 0.3,
        color_mode: 'element_okabe_ito',
        accent_color: '#0072B2',
        material: 'ao_chalky',
        opacity: 1.0,
      },
    ],
    overlays: {
      show_colorbar: params.showColorbar ?? hasColorCube,
      show_scale_bar: params.showScaleBar ?? true,
      colorbar_unit: 'kcal/mol',
    },
  };
}
