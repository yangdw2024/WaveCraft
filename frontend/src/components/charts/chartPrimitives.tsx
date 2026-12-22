import React from 'react';
import { isDarkStyle, type ChartStyleConfig } from '../../utils/chartTheme';

const TRANSPARENT_CHECKER_STYLE: React.CSSProperties = {
  backgroundImage:
    'linear-gradient(45deg, rgba(148,163,184,0.22) 25%, transparent 25%), linear-gradient(-45deg, rgba(148,163,184,0.22) 25%, transparent 25%), linear-gradient(45deg, transparent 75%, rgba(148,163,184,0.22) 75%), linear-gradient(-45deg, transparent 75%, rgba(148,163,184,0.22) 75%)',
  backgroundSize: '14px 14px',
  backgroundPosition: '0 0, 0 7px, 7px -7px, -7px 0px',
  backgroundColor: '#f8fafc',
};

export function chartContainerCss(style: ChartStyleConfig): React.CSSProperties {
  if (style.bgKind === 'transparent') {
    return TRANSPARENT_CHECKER_STYLE;
  }
  return { backgroundColor: style.bgColor };
}

/** Injects live publication font/color/grid overrides into any SVG chart for WYSIWYG preview. */
export const SvgThemeScope: React.FC<{ style: ChartStyleConfig; scopeId: string }> = ({ style, scopeId }) => {
  const dark = isDarkStyle(style);
  const css = `
    #${scopeId} text {
      font-family: ${style.fontFamily} !important;
      font-weight: ${style.fontWeight} !important;
    }
    #${scopeId} text:not([data-keep-fill="true"]) {
      fill: ${style.textColor};
    }
    ${
      !dark
        ? `#${scopeId} line[data-axis="true"], #${scopeId} rect[data-axis="true"] { stroke: ${style.borderColor}; }
           #${scopeId} line[data-grid="true"] { stroke: ${style.showGrid ? style.gridColor : 'transparent'}; }`
        : `#${scopeId} line[data-axis="true"], #${scopeId} rect[data-axis="true"] { stroke: ${style.borderColor}; }
           #${scopeId} line[data-grid="true"] { stroke: ${style.showGrid ? style.gridColor : 'transparent'}; }`
    }
  `;
  return <style>{css}</style>;
};

export const SvgAxisFrame: React.FC<{
  axisFrame: ChartStyleConfig['axisFrame'];
  padL: number;
  padT: number;
  plotW: number;
  plotH: number;
  borderColor: string;
}> = ({ axisFrame, padL, padT, plotW, plotH, borderColor }) =>
  axisFrame === 'l-axes' ? (
    <g>
      <line data-axis="true" x1={padL} y1={padT} x2={padL} y2={padT + plotH} stroke={borderColor} strokeWidth="1.5" />
      <line data-axis="true" x1={padL} y1={padT + plotH} x2={padL + plotW} y2={padT + plotH} stroke={borderColor} strokeWidth="1.5" />
    </g>
  ) : (
    <rect data-axis="true" x={padL} y={padT} width={plotW} height={plotH} fill="none" stroke={borderColor} strokeWidth="1.5" />
  );
