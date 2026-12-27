# Cover Letter — Journal of Chemical Information and Modeling (Application Note)

**Department of Chemistry, Yanbian University**  
977 Gongyuan Road, Yanji, Jilin 133002, China · E-mail: yangdw2021@gmail.com · ORCID: 0009-0006-6247-4924

December 27, 2026

**Prof. Kenneth M. Merz, Jr.**  
Editor-in-Chief, *Journal of Chemical Information and Modeling*  
Department of Chemistry and Department of Biochemistry and Molecular Biology  
Michigan State University, East Lansing, Michigan 48824, United States

Dear Prof. Merz,

Please find enclosed our manuscript entitled **“WaveCraft: Zero-Disk WebGPU and Rust Workbench for Multiwfn Wavefunction Analysis”** by **Dewu Yang**, submitted for consideration as an **Application Note** in the *Journal of Chemical Information and Modeling*.

Wavefunction analysis with Multiwfn underpins bonding, electrostatic potential (ESP), and noncovalent interaction studies across computational chemistry, yet high-throughput donor–acceptor screening remains hindered by multi-hundred-megabyte intermediate `.cub` disk I/O and version-fragile menu scripts. WaveCraft (`v4.1.5`) pairs a native Rust core with browser-side 4 × 4 × 4 shared-memory WebGPU WGSL `@compute` shaders to evaluate Cartesian and Schlegel–Frisch (`5D`/`7F`/`9G`) Gaussian-type orbitals directly in memory—including automatic self-overlap renormalization of ORCA `orca_2mkl` `.molden` contractions—without writing cube files. Coupled with a fail-closed version contract for Multiwfn (`2026.12.26`), WaveCraft integrates orbital and electronic-state IRREP purity decomposition, OpenMP two-electron integrals, 23 population/charge models (`EEQBC`, `QEq`, `EQEq`, `HLY`, `ADCH`), and a streaming Universal ESP Publication Suite.

In accordance with *JCIM*'s guidelines for *Application Notes* (*J. Chem. Inf. Model.* **2026**, *66*, 10447–10449), WaveCraft meets all validation, licensing, and FAIR accessibility standards: *(1)* pointwise orbital parity better than 10⁻⁸ a.u. against Multiwfn across `.fchk`, `.molden`, `.wfn`, and `.wfx` formats, bit-identical total SCF energies (Δ*E* = 0.00 Ha) across Gaussian 16, CalChem, and REST, and 33×–901× faster inspection on multi-gigabyte organic photovoltaic oligomers (5.63 GB `p4-PM6` in 41.3 ms); *(2)* open-source release under the **MIT License** permitting unrestricted academic and commercial use; and *(3)* anonymous, no-login access to source code, 16-fixture CI tests, and prebuilt Windows, Linux (`glibc ≤ 2.17`), and macOS bundles via GitHub (https://github.com/yangdw2024/WaveCraft), Zenodo (https://doi.org/10.5281/zenodo.25469910), PyPI (`wavecraft-gui`), and npm (`@yangdw2024/wavecraft`).

This manuscript is original, unpublished, and not under consideration elsewhere; the author declares no competing financial interests. Optional suggested reviewers: **[Suggested Reviewer 1: Name, Institution, E-mail]**; **[Suggested Reviewer 2: Name, Institution, E-mail]**; and **[Suggested Reviewer 3: Name, Institution, E-mail]**.

Sincerely,

**Dewu Yang**  
Department of Chemistry, Yanbian University, Yanji, Jilin 133002, China · yangdw2021@gmail.com
