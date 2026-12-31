// Linux x86-64, TEST_PLUGIN=ON. Run with node companion/test/scan.mjs <BloodlineCompanion> <Rude.vst3>.
import assert from 'node:assert/strict'
import { spawn } from 'node:child_process'
import { once } from 'node:events'
import { copyFileSync, existsSync, mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { setTimeout as wait } from 'node:timers/promises'

async function check(exe, rude) {
  const home = mkdtempSync(join(tmpdir(), 'bloodline-plugins-'))
  const cache = join(home, 'bloodline-companion/plugins.txt')
  const folder = (name) => join(home, '.vst3', name + '.vst3')
  function install(name) {
    const dir = join(folder(name), 'Contents/x86_64-linux')
    mkdirSync(dir, { recursive: true })
    const file = join(dir, name + '.so')
    copyFileSync(rude, file)
    return file
  }
  // Wait for the checkpoint with the requested change, then stop the companion, even in mid-scan.
  async function scan(until, slow = false) {
    const env = { ...process.env, HOME: home, XDG_DATA_HOME: home }
    if (slow) env.BLOODLINE_TEST_SLOW_FACTORY = '1'
    const app = spawn(exe, ['--log'], { env, stdio: ['ignore', 'ignore', 'inherit'] })
    try {
      for (const end = Date.now() + 5000; Date.now() < end; await wait(15)) {
        assert.equal(app.exitCode, null)
        if (!existsSync(cache)) continue
        const text = readFileSync(cache, 'utf8')
        const block = (name) => text.split('\n\n').find((row) => row.startsWith(folder(name) + '\t')) ?? ''
        if (until(block('Quick'), block('Slow'))) return
      }
      assert.fail('No checkpoint for ' + until)
    } finally {
      if (app.exitCode === null) {
        app.kill()
        await once(app, 'exit')
      }
    }
  }

  try {
    const binary = install('Quick')
    install('Slow')
    const resources = join(folder('Quick'), 'Contents/Resources')
    mkdirSync(resources)
    const info = join(resources, 'moduleinfo.json')
    const plugin = {
      CID: '5a1d0c113b7e4f029c6a2d8471e05b94', Category: 'Audio Module Class', Name: 'From file',
      Vendor: '', Version: '1.0', SDKVersion: 'VST 3.8.0', 'Sub Categories': ['Instrument'], 'Class Flags': 0, Cardinality: 1,
    }
    writeFileSync(info, JSON.stringify({
      Name: 'Quick', Version: '1.0', 'Factory Info': { Vendor: 'Bloodline', URL: '', 'E-Mail': '', Flags: {} }, Classes: [plugin],
    }))
    const quick = (a) => a.includes(plugin.CID.toUpperCase() + '\tFrom file\tBloodline\t1.0\t1')
    // Both factories would wait. The description must be usable while the other one still waits.
    await scan((a, b) => quick(a) && !b, true)
    await scan((a, b) => quick(a) && b.includes('\tRude\t'))
    rmSync(folder('Slow'), { recursive: true })
    writeFileSync(info, '{bad')
    await scan((a, b) => a.includes('\tRude\t') && !b)
    writeFileSync(binary, 'broken')
    await scan((a) => a && !a.includes('\tok\n'))
    install('Quick')
    await scan((a) => a.includes('\tRude\t'))
    console.log('ok  metadata, early checkpoint, restart, removal, fallback, replacement and repair')
  } finally {
    rmSync(home, { recursive: true, force: true })
  }
}

if (process.argv[2] && process.argv[3]) await check(process.argv[2], process.argv[3])
