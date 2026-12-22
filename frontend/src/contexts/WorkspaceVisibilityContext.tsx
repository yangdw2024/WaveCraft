import { createContext } from 'react';

/**
 * Reports whether the enclosing keep-alive workspace is currently visible.
 * Defaults to `true` so modal/standalone previews (e.g. RemoteCubePreview)
 * mount WebGL contexts normally.
 */
export const WorkspaceVisibilityContext = createContext<boolean>(true);
