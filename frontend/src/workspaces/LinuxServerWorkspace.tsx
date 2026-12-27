import React from 'react';
import { ResizableSplitPane } from '../components/ResizableSplitPane';
import { LinuxBannerAndConfigDrawer } from './linux/LinuxBannerAndConfigDrawer';
import { LinuxHpcAndEditorSection } from './linux/LinuxHpcAndEditorSection';
import { LinuxSftpExplorerPane } from './linux/LinuxSftpExplorerPane';
import { LinuxTerminalAndMultiwfnPane } from './linux/LinuxTerminalAndMultiwfnPane';
import {
  useLinuxServerController,
  type LinuxServerWorkspaceProps,
} from './linux/useLinuxServerController';

export type { LinuxServerWorkspaceProps };

export const LinuxServerWorkspace: React.FC<LinuxServerWorkspaceProps> = (props) => {
  const ctrl = useLinuxServerController(props);

  return (
    <div className="space-y-4">
      <LinuxBannerAndConfigDrawer ctrl={ctrl} />
      <ResizableSplitPane
        storageKey="linux_bridge"
        defaultSplit={44}
        leftClassName="lg:self-stretch"
        left={<LinuxSftpExplorerPane ctrl={ctrl} />}
        right={<LinuxTerminalAndMultiwfnPane ctrl={ctrl} />}
      />
      <LinuxHpcAndEditorSection ctrl={ctrl} />
    </div>
  );
};
