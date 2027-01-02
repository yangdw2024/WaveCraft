import { describe, expect, it } from 'vitest';
import { batchSource, resultStatus } from '../batchSource';

describe('batch result provenance', () => {
  const menu = { id: '7_1', name: 'Hirshfeld' };
  const script = '7\n1\n\nq';
  const a = batchSource('a/water.fch', menu, script);
  const b = batchSource('b/water.fch', menu, script);
  it('matches submitted lines, retaining blank responses', () => {
    expect(batchSource('a/water.fch', menu, '7  \r\n1\r\n\r\nq')).toEqual(a);
    expect(a.commands).toEqual(['7', '1', '', 'q']);
  });
  it('distinguishes identical basenames', () => {
    expect(resultStatus(a, b, null).label).toContain('输入文件已切换');
  });
  it('marks menu and script changes separately', () => {
    expect(resultStatus(a, batchSource(a.path, null, script), null).label).toContain('菜单已切换');
    expect(resultStatus(a, batchSource(a.path, menu, '7\n1\nq'), null).label).toContain('指令已修改');
  });
  it('keeps previous output separate during retries and failures', () => {
    expect(resultStatus(a, a, { kind: 'running', source: a }).historical).toBe(true);
    expect(resultStatus(a, a, { kind: 'failed', source: a, message: 'error' }).historical).toBe(true);
  });
  it('allows returning to a previous selection after a different run failed', () => {
    expect(resultStatus(a, a, { kind: 'failed', source: b, message: 'error' }).historical).toBe(false);
    expect(resultStatus(b, b, null).historical).toBe(false);
  });
});
