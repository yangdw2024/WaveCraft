export interface GtoPrimitiveTerm {
  center_bohr: [number, number, number];
  alpha: number;
  lx: number;
  ly: number;
  lz: number;
  coeff: number;
}

export interface ZeroDiskMoBasisPayload {
  orbital_index: number;
  orbital_label?: string | null;
  energy_hartree: number;
  energy_ev: number;
  occupancy: number;
  spin_type: string;
  source_format: string;
  num_atoms: number;
  num_primitives: number;
  grid_quality: string;
  grid_dims: [number, number, number];
  origin_bohr: [number, number, number];
  step_bohr: [number, number, number];
  origin_angstrom: [number, number, number];
  step_angstrom: [number, number, number];
  bounds_angstrom: [[number, number], [number, number], [number, number]];
  primitives: GtoPrimitiveTerm[];
}
