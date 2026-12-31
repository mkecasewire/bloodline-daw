// Linux x86-64, TEST_PLUGIN=ON. Run with node companion/test/scan.mjs <BloodlineCompanion> <Rude.vst3>.
import assert from 'node:assert/strict'
import { spawn } from 'node:child_process'
import { once } from 'node:events'
import { copyFileSync, existsSync, mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { setTimeout as wait } from 'node:timers/promises'
import { connectCompanion } from '../../web/companion.js'

async function check(exe, rude) {
  const home = mkdtempSync(join(tmpdir(), 'bloodline-plugins-'))
  const cache = join(home, 'bloodline-companion/plugins-kinds.txt')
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

  async function connected(run) {
    const app = spawn(exe, ['--log'], { env: { ...process.env, HOME: home, XDG_DATA_HOME: home }, stdio: ['ignore', 'pipe', 'inherit'] })
    let out = ''
    app.stdout.on('data', (text) => (out += text))
    const Socket = class extends WebSocket {
      constructor(url) {
        super(url, { headers: { origin: 'http://localhost:4173' } })
      }
    }
    try {
      let companion
      for (const end = Date.now() + 5000; !companion && Date.now() < end; await wait(50)) companion = await connectCompanion({ Socket })
      await companion.showCode()
      while (!/code \d{6}/.test(out)) await wait(15)
      const key = await companion.enterCode(out.match(/code (\d{6})/)[1])
      companion.end()
      companion = await connectCompanion({ Socket, key })
      await run(companion)
      companion.end()
    } finally {
      app.kill()
      await once(app, 'exit')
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
      Vendor: '', Version: '1.0', SDKVersion: 'VST 3.8.0', 'Sub Categories': ['Instrument', 'Synth', 'Mono'], 'Class Flags': 0, Cardinality: 1,
    }
    writeFileSync(info, JSON.stringify({
      Name: 'Quick', Version: '1.0', 'Factory Info': { Vendor: 'Bloodline', URL: '', 'E-Mail': '', Flags: {} }, Classes: [plugin],
    }))
    const quick = (a) => a.includes(plugin.CID.toUpperCase() + '\tFrom file\tBloodline\t1.0\t1\tSynth, Mono')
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

    // A description may promise what the file cannot keep. After the first try it is listed as failed, also when looking again.
    writeFileSync(info, JSON.stringify({
      Name: 'Quick', Version: '1.0', 'Factory Info': { Vendor: 'Bloodline', URL: '', 'E-Mail': '', Flags: {} }, Classes: [plugin],
    }))
    writeFileSync(binary, 'broken')
    await scan(quick)
    await connected(async (companion) => {
      const listed = async () => {
        for (;;) {
          const { scanning, plugins, failed } = await companion.list()
          if (!scanning) return [plugins.length, failed.map(({ file }) => file)]
          await wait(15)
        }
      }
      assert.deepEqual(await listed(), [1, []])
      await assert.rejects(companion.open(plugin.CID.toUpperCase(), 48000), /could not be opened/)
      const after = [0, ['Quick.vst3']]
      assert.deepEqual(await listed(), after)
      await companion.scan()
      assert.deepEqual(await listed(), after)
    })
    await scan((a) => a && !a.includes('\tok\n'))
    install('Quick')
    await scan(quick)
    console.log('ok  metadata, early checkpoint, restart, removal, fallback, replacement, repair and an empty promise')
  } finally {
    rmSync(home, { recursive: true, force: true })
  }
}

if (process.argv[2] && process.argv[3]) await check(process.argv[2], process.argv[3])
