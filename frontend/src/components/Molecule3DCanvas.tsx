import React, { useContext } from 'react';
import { WorkspaceVisibilityContext } from '../contexts/WorkspaceVisibilityContext';
import {
  DEFAULT_DIPOLE_STYLE,
  DEFAULT_PLANARITY_VISUAL,
  chargeToHexColor,
  deviationToBwrHex,
  type CustomColorScaleConfig,
  type DipoleArrowStyleConfig,
  type FragmentDipoleVector,
  type FragmentStyleSpec,
  type PlanarityVisualConfig,
} from './canvas/canvasHelpers';
import { CanvasToolbar } from './canvas/CanvasToolbar';
import { CanvasViewportStage } from './canvas/CanvasViewportStage';
import {
  useMolecule3DController,
  type Molecule3DCanvasProps,
} from './canvas/useMolecule3DController';

export {
  DEFAULT_DIPOLE_STYLE,
  DEFAULT_PLANARITY_VISUAL,
  chargeToHexColor,
  deviationToBwrHex,
};
export type {
  CustomColorScaleConfig,
  DipoleArrowStyleConfig,
  FragmentDipoleVector,
  FragmentStyleSpec,
  Molecule3DCanvasProps,
  PlanarityVisualConfig,
};

const Molecule3DCanvasInner: React.FC<Molecule3DCanvasProps> = (props) => {
  const ctrl = useMolecule3DController(props);

  return (
    <div
      className={
        ctrl.isMaximized
          ? 'fixed inset-0 z-[90] bg-[#070b12] p-4 flex flex-col'
          : 'glass-panel rounded-2xl overflow-hidden flex flex-col'
      }
    >
      <CanvasToolbar ctrl={ctrl} />
      <CanvasViewportStage ctrl={ctrl} />
    </div>
  );
};

export const Molecule3DCanvas: React.FC<Molecule3DCanvasProps> = (props) => {
  const isWorkspaceActive = useContext(WorkspaceVisibilityContext);
  // Release WebGLRenderer contexts whenever a keep-alive workspace is hidden
  // so browsing all 14 tabs never exceeds browser WebGL context caps (8-16).
  if (!isWorkspaceActive) {
    return (
      <div
        className={`rounded-2xl border border-slate-800 bg-[#06090f] ${props.heightClass || 'h-[420px]'}`}
        aria-hidden="true"
      />
    );
  }
  return <Molecule3DCanvasInner {...props} />;
};
