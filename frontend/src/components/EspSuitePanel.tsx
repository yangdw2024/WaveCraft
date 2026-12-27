import React from 'react';
import type { MoleculeInspection } from '../types/quantum';
import { EspHistogramSettingsModal } from './esp/EspHistogramSettingsModal';
import { EspTablesAndTclSection } from './esp/EspTablesAndTclSection';
import { EspWorkflowAndChartCard } from './esp/EspWorkflowAndChartCard';
import { useEspSuiteController } from './esp/useEspSuiteController';

export interface EspSuitePanelProps {
  inspection: MoleculeInspection | null;
}

export const EspSuitePanel: React.FC<EspSuitePanelProps> = ({ inspection }) => {
  const ctrl = useEspSuiteController(inspection);

  return (
    <div className="space-y-4">
      <EspWorkflowAndChartCard ctrl={ctrl} />
      <EspTablesAndTclSection ctrl={ctrl} />
      <EspHistogramSettingsModal ctrl={ctrl} />
    </div>
  );
};
