use super::*;

    fn sphere() -> CubeData {
        let values = (0..35usize.pow(3))
            .map(|i| {
                let [x, y, z] = [i / 1225, i / 35 % 35, i % 35].map(|v| v as f64 - 17.);
                110. - x * x - y * y - z * z
            })
            .collect();
        CubeData {
            title: "球".into(),
            comment: String::new(),
            atoms: vec![],
            dims: [35; 3],
            origin: [0.; 3],
            axes: [[1., 0., 0.], [0., 1., 0.], [0., 0., 1.]],
            values,
            min_value: -757.,
            max_value: 110.,
        }
    }

    #[test]
    fn shared_edges_preserve_unindexed_geometry() {
        let mesh = sphere().extract_dual_isosurface(0.5).positive;
        // Reference measurements from the unindexed extractor on this grid.
        assert_eq!(mesh.indices.len(), 12552);
        assert!((mesh.surface_area() / 1370.7869220380987 - 1.).abs() < 1e-6);
        assert!((mesh.signed_volume() / 4766.910815222425 - 1.).abs() < 1e-6);
        assert!(mesh
            .indices
            .iter()
            .all(|&i| (i as usize) < mesh.vertex_count));
        assert!((5.9..6.).contains(&(mesh.indices.len() as f64 / mesh.vertex_count as f64)));
        for (p, n) in mesh
            .positions
            .as_chunks::<3>()
            .0
            .iter()
            .zip(mesh.normals.as_chunks::<3>().0)
        {
            assert!((0..3).map(|i| (p[i] - 17.) * n[i]).sum::<f32>() > 0.);
        }
    }

    #[test]
    fn binary_lobes_round_trip() {
        let cube = sphere();
        let dual = cube.extract_dual_isosurface(0.5);
        assert!(dual.has_negative);
        let empty = cube.extract_dual_isosurface(1000.);
        assert_eq!(empty.positive.vertex_count, 0);
        let mapped = cube.extract_mapped_isosurface(0.5, Some(&cube), "bwr");
        assert!(mapped
            .positive
            .scalars
            .as_ref()
            .unwrap()
            .iter()
            .all(|&v| v == 0.5));
        for (surface, rgb) in [
            (&empty, false),
            (&dual, false),
            (&mapped, false),
            (&mapped, true),
        ] {
            let bytes = encode_dual_isosurface_binary(surface, rgb);
            assert_eq!(&bytes[..8], b"WCISO001");
            let end = 12 + u32::from_le_bytes(bytes[8..12].try_into().unwrap()) as usize;
            let header: serde_json::Value = serde_json::from_slice(&bytes[12..end]).unwrap();
            assert_eq!(header["isovalue"], surface.isovalue);
            assert_eq!(header["negative"].is_null(), !surface.has_negative);
            let (chunks, rem) = bytes[end.next_multiple_of(4)..].as_chunks::<4>();
            assert!(rem.is_empty());
            let mut words = chunks.iter();
            for (key, mesh) in [
                ("positive", Some(&surface.positive)),
                ("negative", surface.negative.as_ref()),
            ] {
                let Some(mesh) = mesh else { continue };
                let h = &header[key];
                assert_eq!(h["vertex_count"], mesh.vertex_count);
                assert_eq!(h["triangle_count"], mesh.triangle_count);
                assert_eq!(h["has_scalars"], mesh.scalars.is_some());
                assert_eq!(h["has_colors"], rgb && mesh.colors.is_some());
                let expected = mesh
                    .positions
                    .iter()
                    .chain(&mesh.normals)
                    .map(|v| v.to_bits())
                    .chain(mesh.indices.iter().copied())
                    .chain(mesh.scalars.iter().flatten().map(|v| v.to_bits()))
                    .chain(
                        mesh.colors
                            .iter()
                            .filter(|_| rgb)
                            .flatten()
                            .map(|v| v.to_bits()),
                    );
                for word in expected {
                    assert_eq!(*words.next().unwrap(), word.to_le_bytes());
                }
            }
            assert_eq!(words.len(), 0);
        }
    }

    #[test]
    fn test_cube_parse_slice_and_marching_cubes() {
        let mut cube_str = String::from(
            "Test Cube\nSynthetic radial scalar field\n\
             1 -2.0 -2.0 -2.0\n\
             5 1.0 0.0 0.0\n\
             5 0.0 1.0 0.0\n\
             5 0.0 0.0 1.0\n\
             6 6.0 0.0 0.0 0.0\n",
        );
        for ix in 0..5 {
            for iy in 0..5 {
                for iz in 0..5 {
                    let dx = (ix as f64) - 2.0;
                    let dy = (iy as f64) - 2.0;
                    let dz = (iz as f64) - 2.0;
                    let r2 = dx * dx + dy * dy + dz * dz;
                    // Positive peak at center, negative rim to exercise dual isosurface
                    let val = (-0.5 * r2).exp() - 0.15;
                    cube_str.push_str(&format!("{val:.6} "));
                }
                cube_str.push('\n');
            }
        }

        let cube = CubeData::parse(&cube_str).expect("Cube parse should succeed");
        assert_eq!(cube.dims, [5, 5, 5]);
        assert_eq!(cube.atoms.len(), 1);
        assert_eq!(cube.atoms[0].symbol, "C");

        let slice = cube.extract_slice("xy", Some(2));
        assert_eq!(slice.width, 5);
        assert_eq!(slice.height, 5);
        assert_eq!(slice.values.len(), 25);
        assert!(slice.slice_max > 0.5);

        let dual = cube.extract_dual_isosurface(0.1);
        assert!(dual.positive.triangle_count > 0);
        assert_eq!(dual.positive.positions.len(), dual.positive.vertex_count * 3);
        assert_eq!(dual.positive.normals.len(), dual.positive.vertex_count * 3);
        assert!(dual.has_negative);
        assert!(dual.negative.as_ref().unwrap().triangle_count > 0);
    }

    #[test]
    fn test_cation_esp_auto_surface_range_avoids_solid_red() {
        // Synthetic electron density sphere + strictly positive cation ESP (+0.08 to +0.22 a.u.)
        let make_cube = |f: &dyn Fn(f64, f64, f64) -> f64| -> CubeData {
            let mut s = String::from(
                "Cation Test\nSynthetic field\n\
                 1 -2.0 -2.0 -2.0\n\
                 7 0.666667 0.0 0.0\n\
                 7 0.0 0.666667 0.0\n\
                 7 0.0 0.0 0.666667\n\
                 7 7.0 0.0 0.0 0.0\n",
            );
            for ix in 0..7 {
                for iy in 0..7 {
                    for iz in 0..7 {
                        let x = -2.0 + (ix as f64) * 0.666667;
                        let y = -2.0 + (iy as f64) * 0.666667;
                        let z = -2.0 + (iz as f64) * 0.666667;
                        s.push_str(&format!("{:.6} ", f(x, y, z)));
                    }
                    s.push('\n');
                }
            }
            CubeData::parse(&s).unwrap()
        };

        let density = make_cube(&|x, y, z| (-0.5 * (x * x + y * y + z * z)).exp());
        // Strictly positive ESP gradient along x (+0.08 at x=-2 to +0.22 at x=+2)
        let cation_esp = make_cube(&|x, _y, _z| 0.15 + 0.035 * x);

        let res = density.extract_mapped_isosurface_with_range(0.25, Some(&cation_esp), "bwr", None);
        assert!(res.positive.triangle_count > 0);
        let surf = res.surface_value_range.expect("surface_value_range should be populated");
        let applied = res.color_range.expect("color_range should be populated");
        assert!(surf[0] > 0.08 && surf[1] < 0.22 && surf[1] > surf[0] + 0.05);
        assert!((applied[0] - surf[0]).abs() < 1e-12);
        assert!((applied[1] - surf[1]).abs() < 1e-12);

        let colors = res.positive.colors.as_ref().expect("vertex colors present");
        let mut has_blue = false;
        let mut has_red = false;
        for rgb in colors.as_chunks::<3>().0 {
            if rgb[2] > rgb[0] + 0.2 {
                has_blue = true;
            }
            if rgb[0] > rgb[2] + 0.2 {
                has_red = true;
            }
        }
        assert!(has_blue && has_red, "Cation ESP auto-range should span blue to red, not solid red");
    }

    #[test]
    fn test_vmd_bgr_default_range_and_custom_stops() {
        // VMD IGM_inter.vmd default: [-0.05, 0.05], pure Blue -> Green -> Red
        assert_eq!(bgr_color_map(-0.05), [0.0, 0.0, 1.0]);
        assert_eq!(bgr_color_map(0.0), [0.0, 1.0, 0.0]);
        assert_eq!(bgr_color_map(0.05), [1.0, 0.0, 0.0]);
        // Custom 3-stop hex parsing & interpolation
        let lo = parse_hex_rgb("#112233").unwrap();
        let mid = parse_hex_rgb("#ffffff").unwrap();
        let hi = parse_hex_rgb("#ff0000").unwrap();
        assert_eq!(three_stop_color_map(-1.0, -1.0, 1.0, [lo, mid, hi]), lo);
        assert_eq!(three_stop_color_map(0.0, -1.0, 1.0, [lo, mid, hi]), mid);
        assert_eq!(three_stop_color_map(1.0, -1.0, 1.0, [lo, mid, hi]), hi);
    }

    #[test]
    fn test_large_grid_full_res_override_disables_stride_2() {
        let dims = [165usize, 19, 19];
        let mut values = Vec::with_capacity(dims[0] * dims[1] * dims[2]);
        let mut min_v = f64::INFINITY;
        let mut max_v = f64::NEG_INFINITY;
        for ix in 0..dims[0] {
            let x = (ix as f64 - 82.0) * 0.12;
            for iy in 0..dims[1] {
                let y = (iy as f64 - 9.0) * 0.25;
                for iz in 0..dims[2] {
                    let z = (iz as f64 - 9.0) * 0.25;
                    let v = (-0.22 * (x * x + y * y + z * z)).exp();
                    min_v = min_v.min(v);
                    max_v = max_v.max(v);
                    values.push(v);
                }
            }
        }
        let cube = CubeData {
            title: "elongated_dimer".into(),
            comment: String::new(),
            atoms: vec![],
            dims,
            origin: [-9.84, -2.25, -2.25],
            axes: [[0.12, 0.0, 0.0], [0.0, 0.25, 0.0], [0.0, 0.0, 0.25]],
            values,
            min_value: min_v,
            max_value: max_v,
        };

        let preview = cube.extract_dual_isosurface(0.25);
        assert_eq!(preview.applied_stride, Some(2));
        assert!(preview.positive.triangle_count > 50);

        let exact = cube.extract_dual_isosurface_with_options(0.25, true);
        assert_eq!(exact.applied_stride, Some(1));
        assert!(
            exact.positive.triangle_count > preview.positive.triangle_count * 2,
            "full_res stride=1 should produce >2x triangles vs stride=2 ({} vs {})",
            exact.positive.triangle_count,
            preview.positive.triangle_count
        );

        let bytes = encode_dual_isosurface_binary(&exact, false);
        let end = 12 + u32::from_le_bytes(bytes[8..12].try_into().unwrap()) as usize;
        let header: serde_json::Value = serde_json::from_slice(&bytes[12..end]).unwrap();
        assert_eq!(header["applied_stride"], 1);
    }
