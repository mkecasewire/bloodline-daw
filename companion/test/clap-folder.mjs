import { mkdirSync, mkdtempSync } from 'node:fs'
import { join } from 'node:path'

/** A Mac gets a temporary home. Only Wine and GitHub-hosted Windows runners
 *  also exercise the Windows user folder. Other runs use CLAP_PATH alone. */
export function pluginFolder(kind, data, temporary, env) {
  const hosted = env.GITHUB_ACTIONS === 'true' && env.RUNNER_ENVIRONMENT === 'github-hosted'
  let root = temporary
  if (kind === 'mac') root = join(data, '../../Audio/Plug-Ins/CLAP')
  else if ((process.platform !== 'win32' && env.WINE) || hosted) root = join(data, '../Programs/Common/CLAP')
  mkdirSync(root, { recursive: true })
  return mkdtempSync(join(root, 'bloodline-check-'))
}
