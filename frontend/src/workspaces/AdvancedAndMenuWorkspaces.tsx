import React from 'react';
import { CheckCircle2 } from 'lucide-react';
import type { MoleculeInspection, ReusedAnalysisPayload } from '../types/quantum';
import { CapabilityNotice } from '../components/CapabilityNotice';
import { ElectronicCouplingPanel } from '../components/ElectronicCouplingPanel';
import { EnergyProfilePanel } from '../components/EnergyProfilePanel';
import { ExcitedStatePanel } from '../components/ExcitedStatePanel';
import { PbcBandDosPanel } from '../components/PbcBandDosPanel';
import { ResizablePanel } from '../components/ResizablePanel';
import { ResizableSplitPane } from '../components/ResizableSplitPane';
import { AimAndViewportPane } from './advanced/AimAndViewportPane';
import { AromaticityAndConverterPane } from './advanced/AromaticityAndConverterPane';
import { BatchQueueSection } from './advanced/BatchQueueSection';
import { FuzzyCdftDipoleSection } from './advanced/FuzzyCdftDipoleSection';
import { PlanarityAndEspSection } from './advanced/PlanarityAndEspSection';
import { useAdvancedToolsController } from './advanced/useAdvancedToolsController';

export const AdvancedToolsWorkspace: React.FC<{
  inspection: MoleculeInspection | null;
  reusedPayload?: ReusedAnalysisPayload | null;
  onReusedPayloadConsumed?: () => void;
}> = ({ inspection, reusedPayload, onReusedPayloadConsumed }) => {
  const ctrl = useAdvancedToolsController({
    inspection,
    reusedPayload,
    onReusedPayloadConsumed,
  });

  return (
    <div className="space-y-4">
      <CapabilityNotice
        inspection={inspection}
        needs={['advanced']}
        title="当前文件不含完整波函数：AIM 拓扑、芳香性、CDFT 等高级波函数分析不可用"
      />
      {ctrl.reuseBanner && (
        <div className="p-3 rounded-xl bg-emerald-500/15 border border-emerald-500/35 text-xs text-emerald-200 flex items-center gap-2">
          <CheckCircle2 className="w-4 h-4 shrink-0" />
          <span>{ctrl.reuseBanner}</span>
        </div>
      )}
      {ctrl.error && (
        <div className="p-3 rounded-xl bg-rose-500/10 border border-rose-500/30 text-xs text-rose-300">
          {ctrl.error}
        </div>
      )}

      <ResizableSplitPane
        storageKey="aim_topology"
        defaultSplit={58}
        left={<AimAndViewportPane ctrl={ctrl} />}
        right={<AromaticityAndConverterPane ctrl={ctrl} />}
      />

      <FuzzyCdftDipoleSection ctrl={ctrl} />
      <PlanarityAndEspSection ctrl={ctrl} />

      <BatchQueueSection onError={ctrl.setError} />
      <ExcitedStatePanel inspection={inspection} />

      <ResizablePanel
        storageKey="adv_coupling_panel"
        defaultHeight={560}
        minHeight={320}
        header={<span className="text-xs font-bold text-slate-200">片段电荷转移积分 / 电子耦合 (Menu 300-12)</span>}
        bodyClassName="p-4 overflow-y-auto"
      >
        <ElectronicCouplingPanel inspection={inspection} onStdout={(s) => ctrl.setStdout(s)} />
      </ResizablePanel>

      <ResizablePanel
        storageKey="adv_energy_profile_panel"
        defaultHeight={680}
        minHeight={360}
        header={<span className="text-xs font-bold text-slate-200">反应能面 / 能量分布图</span>}
        bodyClassName="p-4 overflow-y-auto"
      >
        <EnergyProfilePanel />
      </ResizablePanel>

      <PbcBandDosPanel />
    </div>
  );
};

export { FunctionMenuWorkspace } from './MenuExplorerWorkspace';
