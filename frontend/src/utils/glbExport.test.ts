import { describe, expect, it } from 'vitest';
import { exportSceneToGlb } from './glbExport';
import type { InteractiveScene } from './interactiveHtmlExport';

describe('glbExport (binary glTF 2.0)', () => {
  it('encodes atoms, bonds, and vertex-colored translucent isosurfaces into valid GLB v2', () => {
    const sampleScene: InteractiveScene = {
      title: 'CH3Cl ESP Surface',
      background: 0x0b1220,
      atoms: [
        { symbol: 'C', position: [0, 0, 0], radius: 0.42, color: 0x909090, opacity: 1 },
        { symbol: 'Cl', position: [0, 0, 1.78], radius: 0.55, color: 0x1ff01f, opacity: 1 },
      ],
      bonds: [
        {
          position: [0, 0, 0.89],
          radius: 0.12,
          length: 1.78,
          rotation: [0, 0, 0, 1],
          color: 0xcccccc,
          opacity: 1,
        },
      ],
      camera: { target: [0, 0, 0.89], rotation: [0, 0, 0, 1], distance: 6, fov: 45 },
      surface: {
        isovalue: 0.001,
        opacity: 0.75,
        visible: true,
        wireframe: false,
        layers: [
          {
            color: 0x3b82f6,
            mesh: {
              positions: [0, 0, 0, 1, 0, 0, 0, 1, 0],
              normals: [0, 0, 1, 0, 0, 1, 0, 0, 1],
              indices: [0, 1, 2],
              colors: [1, 0, 0, 1, 1, 1, 0, 0, 1],
              vertex_count: 3,
              triangle_count: 1,
            },
          },
        ],
      },
    };

    const glb = exportSceneToGlb(sampleScene);
    const dv = new DataView(glb.buffer, glb.byteOffset, glb.byteLength);

    // 12-byte GLB header
    expect(dv.getUint32(0, true)).toBe(0x46546c67); // "glTF"
    expect(dv.getUint32(4, true)).toBe(2);
    expect(dv.getUint32(8, true)).toBe(glb.byteLength);
    expect(glb.byteLength % 4).toBe(0);

    // Chunk 0: JSON
    const jsonLen = dv.getUint32(12, true);
    expect(jsonLen % 4).toBe(0);
    expect(dv.getUint32(16, true)).toBe(0x4e4f534a);
    const jsonStr = new TextDecoder().decode(glb.subarray(20, 20 + jsonLen));
    const parsed = JSON.parse(jsonStr);

    expect(parsed.asset.version).toBe('2.0');
    expect(parsed.nodes).toHaveLength(4); // 2 atoms + 1 bond + 1 isosurface
    expect(parsed.meshes.length).toBeGreaterThanOrEqual(3);

    // Chunk 1: BIN
    const binHeaderOffset = 20 + jsonLen;
    const binLen = dv.getUint32(binHeaderOffset, true);
    expect(binLen % 4).toBe(0);
    expect(dv.getUint32(binHeaderOffset + 4, true)).toBe(0x004e4942);
    expect(parsed.buffers[0].byteLength).toBe(binLen);
    expect(binHeaderOffset + 8 + binLen).toBe(glb.byteLength);

    // Isosurface primitive has COLOR_0 and BLEND alphaMode
    const isoMesh = parsed.meshes.find((m: { name: string }) => m.name === 'Isosurface_1');
    expect(isoMesh).toBeDefined();
    expect(isoMesh.primitives[0].attributes.COLOR_0).toBeTypeOf('number');
    const isoMat = parsed.materials[isoMesh.primitives[0].material];
    expect(isoMat.alphaMode).toBe('BLEND');
    expect(isoMat.doubleSided).toBe(true);

    // Every POSITION accessor must carry min/max bounds per glTF 2.0 spec
    for (const mesh of parsed.meshes) {
      const posAcc = parsed.accessors[mesh.primitives[0].attributes.POSITION];
      expect(posAcc.min).toHaveLength(3);
      expect(posAcc.max).toHaveLength(3);
    }
  });
});
