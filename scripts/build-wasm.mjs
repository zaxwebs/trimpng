import { spawnSync } from 'node:child_process'
import { resolve, delimiter } from 'node:path'

const env = {
  ...process.env,
  BLOOD_CACHE_DIR: resolve('.tools/cache'),
  BLOOD_CACHE: resolve('.tools/cache'),
  PATH: [resolve('.tools/bin'), resolve('.tools/sdk/bin'), process.env.PATH].join(delimiter),
}
for (const args of [
  ['test', '--engine', 'vm'],
  ['check'],
  ['lint'],
  [
    'build',
    'engine',
    '--emit',
    'cdylib',
    '--target',
    'wasm32-unknown-unknown',
    '--opt',
    '3',
    '-o',
    '../src/trim.wasm',
  ],
]) {
  const run = spawnSync('blood', args, { cwd: 'engine', env, stdio: 'inherit' })
  if (run.error) throw run.error
  if (run.status !== 0) process.exit(run.status ?? 1)
}
