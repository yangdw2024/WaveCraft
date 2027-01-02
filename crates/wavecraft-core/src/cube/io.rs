use encoding_rs::GBK;
use std::fs;
use std::path::Path;

use super::colormap::{finite_or, parse_cube_float};
use super::{
    check_cube_memory_budget, CubeAtom, CubeData, CubeMetadata, BOHR_TO_ANGSTROM, MAX_CUBE_ATOMS,
};

impl CubeData {
    pub fn from_file(path: impl AsRef<Path>) -> Result<Self, String> {
        let p = path.as_ref();
        let meta = fs::metadata(p).map_err(|e| format!("无法访问 Cube 文件: {e}"))?;
        if !meta.is_file() {
            return Err("指定的 Cube 路径不是普通文件".to_string());
        }
        if meta.len() > 1024 * 1024 * 1024 {
            return Err("Cube 文件体积超过 1 GB 内存解析上限".to_string());
        }
        let bytes = fs::read(p).map_err(|e| format!("无法读取 Cube 文件: {e}"))?;
        if let Ok(utf8_str) = std::str::from_utf8(&bytes) {
            Self::parse(utf8_str)
        } else {
            let (cow, _, _) = GBK.decode(&bytes);
            Self::parse(&cow)
        }
    }

    pub fn parse(content: &str) -> Result<Self, String> {
        let mut lines = content.lines();
        let title = lines.next().unwrap_or("").trim().to_string();
        let comment = lines.next().unwrap_or("").trim().to_string();

        let line3 = lines.next().ok_or("Cube 文件第 3 行缺失")?;
        let p3: Vec<&str> = line3.split_whitespace().collect();
        if p3.len() < 4 {
            return Err("Cube 文件头原子行格式无效".to_string());
        }
        let natoms_raw: i64 = p3[0].parse().map_err(|_| "Cube 原子数无效")?;
        let has_mo_header = natoms_raw < 0;
        let natoms_u64 = natoms_raw.unsigned_abs();
        if natoms_u64 > MAX_CUBE_ATOMS as u64 {
            return Err(format!(
                "Cube 原子数 ({natoms_u64}) 超过安全上限 ({MAX_CUBE_ATOMS})"
            ));
        }
        let natoms = natoms_u64 as usize;

        let mut origin_raw = [
            finite_or(parse_cube_float(p3[1]).unwrap_or(0.0), 0.0),
            finite_or(parse_cube_float(p3[2]).unwrap_or(0.0), 0.0),
            finite_or(parse_cube_float(p3[3]).unwrap_or(0.0), 0.0),
        ];

        let mut dims = [0usize; 3];
        let mut axes = [[0.0f64; 3]; 3];
        let mut origin_in_angstrom = false;

        for i in 0..3 {
            let line = lines.next().ok_or("Cube 文件网格轴行缺失")?;
            let parts: Vec<&str> = line.split_whitespace().collect();
            if parts.len() < 4 {
                return Err("Cube 网格轴定义无效".to_string());
            }
            let n_raw: i64 = parts[0].parse().map_err(|_| "Cube 网格维数无效")?;
            let axis_in_angstrom = n_raw < 0;
            if i == 0 && axis_in_angstrom {
                origin_in_angstrom = true;
            }
            let dim_u64 = n_raw.unsigned_abs();
            let dim_usize = usize::try_from(dim_u64).map_err(|_| "Cube 网格维数溢出")?;
            dims[i] = dim_usize;
            let axis_scale = if axis_in_angstrom {
                1.0
            } else {
                BOHR_TO_ANGSTROM
            };
            axes[i] = [
                finite_or(parse_cube_float(parts[1]).unwrap_or(0.0) * axis_scale, 0.0),
                finite_or(parse_cube_float(parts[2]).unwrap_or(0.0) * axis_scale, 0.0),
                finite_or(parse_cube_float(parts[3]).unwrap_or(0.0) * axis_scale, 0.0),
            ];
        }

        let expected = dims[0]
            .checked_mul(dims[1])
            .and_then(|xy| xy.checked_mul(dims[2]))
            .ok_or("Cube 网格总维数整数溢出")?;
        if expected == 0 {
            return Err("Cube 网格尺寸不能为 0".to_string());
        }
        check_cube_memory_budget(expected, natoms)?;

        let origin_scale = if origin_in_angstrom {
            1.0
        } else {
            BOHR_TO_ANGSTROM
        };
        for v in &mut origin_raw {
            *v = finite_or(*v * origin_scale, 0.0);
        }

        let mut atoms = Vec::with_capacity(natoms.min(4096));
        for idx in 0..natoms {
            let line = lines.next().ok_or("Cube 文件原子坐标行不足")?;
            let parts: Vec<&str> = line.split_whitespace().collect();
            if parts.len() < 5 {
                continue;
            }
            let z: u8 = parts[0].parse::<i64>().unwrap_or(0).clamp(0, 118) as u8;
            let charge: f64 = finite_or(parse_cube_float(parts[1]).unwrap_or(z as f64), z as f64);
            let x = finite_or(
                parse_cube_float(parts[2]).unwrap_or(0.0) * origin_scale,
                0.0,
            );
            let y = finite_or(
                parse_cube_float(parts[3]).unwrap_or(0.0) * origin_scale,
                0.0,
            );
            let z_coord = finite_or(
                parse_cube_float(parts[4]).unwrap_or(0.0) * origin_scale,
                0.0,
            );
            atoms.push(CubeAtom {
                index: idx + 1,
                atomic_number: z,
                symbol: crate::parser::atomic_symbol(z).to_string(),
                charge,
                x,
                y,
                z: z_coord,
            });
        }

        let mut token_iter = lines.flat_map(|line| line.split_whitespace());
        if has_mo_header {
            if let Some(first_tok) = token_iter.next() {
                if let Ok(nmo) = first_tok.parse::<usize>() {
                    for _ in 0..nmo.min(100_000) {
                        if token_iter.next().is_none() {
                            break;
                        }
                    }
                }
            }
        }

        let mut values = Vec::with_capacity(expected.min(1_048_576));
        let mut min_val = f64::INFINITY;
        let mut max_val = f64::NEG_INFINITY;

        for tok in token_iter {
            if values.len() >= expected {
                break;
            }
            if let Some(raw_v) = parse_cube_float(tok) {
                let v = finite_or(raw_v, 0.0);
                if v < min_val {
                    min_val = v;
                }
                if v > max_val {
                    max_val = v;
                }
                values.push(v);
            }
        }

        if values.len() < expected {
            if expected > values.len() && 0.0 < min_val {
                min_val = 0.0;
            }
            if expected > values.len() && 0.0 > max_val {
                max_val = 0.0;
            }
            values.resize(expected, 0.0);
        }
        if !min_val.is_finite() || !max_val.is_finite() {
            min_val = 0.0;
            max_val = 0.0;
        }

        Ok(Self {
            title,
            comment,
            dims,
            origin: origin_raw,
            axes,
            atoms,
            values,
            min_value: min_val,
            max_value: max_val,
        })
    }

    #[inline]
    pub fn get(&self, ix: usize, iy: usize, iz: usize) -> f64 {
        let ny = self.dims[1];
        let nz = self.dims[2];
        self.values[(ix * ny + iy) * nz + iz]
    }

    /// Stream standard Gaussian Cube format directly to a writer (avoids multi-GB String allocations).
    pub fn write_cube_to_writer<W: std::io::Write>(&self, mut w: W) -> std::io::Result<()> {
        let inv_bohr = 1.0 / BOHR_TO_ANGSTROM;
        writeln!(
            w,
            "{}",
            if self.title.is_empty() {
                "WaveCraft Cube Export"
            } else {
                &self.title
            }
        )?;
        writeln!(
            w,
            "{}",
            if self.comment.is_empty() {
                "Generated by WaveCraft Core"
            } else {
                &self.comment
            }
        )?;
        writeln!(
            w,
            "{:5} {:12.6} {:12.6} {:12.6}",
            self.atoms.len(),
            self.origin[0] * inv_bohr,
            self.origin[1] * inv_bohr,
            self.origin[2] * inv_bohr
        )?;
        for axis in 0..3 {
            writeln!(
                w,
                "{:5} {:12.6} {:12.6} {:12.6}",
                self.dims[axis],
                self.axes[axis][0] * inv_bohr,
                self.axes[axis][1] * inv_bohr,
                self.axes[axis][2] * inv_bohr
            )?;
        }
        for a in &self.atoms {
            writeln!(
                w,
                "{:5} {:12.6} {:12.6} {:12.6} {:12.6}",
                a.atomic_number,
                a.charge,
                a.x * inv_bohr,
                a.y * inv_bohr,
                a.z * inv_bohr
            )?;
        }
        let mut count = 0usize;
        for val in &self.values {
            write!(w, " {:15.7E}", val)?;
            count += 1;
            if count.is_multiple_of(6) {
                writeln!(w)?;
            }
        }
        if !count.is_multiple_of(6) {
            writeln!(w)?;
        }
        w.flush()
    }

    /// Export standard Gaussian Cube format (coordinates & lattice vectors in Bohr, positive N).
    pub fn to_cube_format(&self) -> String {
        let mut buf =
            Vec::with_capacity(self.values.len().saturating_mul(16).min(64 * 1024 * 1024));
        let _ = self.write_cube_to_writer(&mut buf);
        String::from_utf8(buf).unwrap_or_default()
    }

    #[inline]
    pub fn voxel_pos(&self, ix: f64, iy: f64, iz: f64) -> [f64; 3] {
        [
            self.origin[0] + ix * self.axes[0][0] + iy * self.axes[1][0] + iz * self.axes[2][0],
            self.origin[1] + ix * self.axes[0][1] + iy * self.axes[1][1] + iz * self.axes[2][1],
            self.origin[2] + ix * self.axes[0][2] + iy * self.axes[1][2] + iz * self.axes[2][2],
        ]
    }

    pub fn metadata(&self) -> CubeMetadata {
        let p0 = self.voxel_pos(0.0, 0.0, 0.0);
        let p1 = self.voxel_pos(
            (self.dims[0].saturating_sub(1)) as f64,
            (self.dims[1].saturating_sub(1)) as f64,
            (self.dims[2].saturating_sub(1)) as f64,
        );
        CubeMetadata {
            title: self.title.clone(),
            comment: self.comment.clone(),
            dimensions: self.dims,
            origin_angstrom: self.origin,
            step_angstrom: self.axes,
            bounds_angstrom: [
                [p0[0].min(p1[0]), p0[0].max(p1[0])],
                [p0[1].min(p1[1]), p0[1].max(p1[1])],
                [p0[2].min(p1[2]), p0[2].max(p1[2])],
            ],
            min_value: self.min_value,
            max_value: self.max_value,
            atom_count: self.atoms.len(),
            voxel_count: self.values.len(),
        }
    }
}
