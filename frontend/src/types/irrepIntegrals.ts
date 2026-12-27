export interface OrbitalIrrepEntry {
  index: number;
  beta_sub_index?: number | null;
  energy_ev: number;
  occupancy: number;
  spin_type: string;
  irrep: string;
  purity_pct: number;
  details?: string | null;
}

export interface OrbitalIrrepReport {
  active_group?: string | null;
  max_sym_err_angstrom?: number | null;
  geom_tol_angstrom?: number | null;
  purity_threshold_pct?: number | null;
  electronic_state_irrep?: string | null;
  electronic_state_purity_pct?: number | null;
  count_summary: string[];
  orbitals: OrbitalIrrepEntry[];
}

export interface TwoElectronOrbitalIntegralResult {
  orb_i: number;
  orb_j: number;
  operator: string;
  coulomb_au: number;
  coulomb_ev: number;
  coulomb_kcal_mol: number;
  exchange_au: number;
  exchange_ev: number;
  exchange_kcal_mol: number;
  singlet_triplet_split_2k_ev: number;
  exchange_to_coulomb_ratio: number;
}
