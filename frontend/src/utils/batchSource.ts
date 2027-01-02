export function batchSource(path: string, template: { id: string; name: string } | null, script: string) {
  return {
    path,
    file: path.split(/[\\/]/).pop() ?? path,
    menu: template ? template.id + ' ' + template.name : '自定义指令',
    commands: script.split(/\r?\n/).map(line => line.trimEnd()),
  };
}

export type BatchSource = ReturnType<typeof batchSource>;
export type BatchAttempt =
  | { kind: 'running'; source: BatchSource }
  | { kind: 'failed'; source: BatchSource; message: string };

// A matching path is not proof that a file on disk has not been replaced.
export function resultStatus(saved: BatchSource, current: BatchSource, attempt: BatchAttempt | null) {
  const reason = saved.path !== current.path ? '输入文件已切换'
    : saved.menu !== current.menu ? '菜单已切换'
    : saved.commands.join('\n') !== current.commands.join('\n') ? '指令已修改'
    : attempt?.kind === 'running' ? '等待新结果'
    : attempt?.kind === 'failed' && attempt.source.path === current.path
      && attempt.source.menu === current.menu
      && attempt.source.commands.join('\n') === current.commands.join('\n') ? '最近执行失败'
    : '';
  return { historical: !!reason, label: reason ? '上次成功结果 · ' + reason : '最近成功结果 · 路径与指令一致' };
}
