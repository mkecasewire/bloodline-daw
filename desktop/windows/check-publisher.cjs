// Checks that an installed copy takes updates from our publisher and from nobody else. Needs the packages of npm ci.
// Usage: PUBLISHER=<name> node windows/check-publisher.cjs <app-update.yml>
const { readFileSync } = require('node:fs')
const { load } = require('js-yaml')

function checkPublisher(file, expected) {
  if (!expected?.trim()) throw Error('Set PUBLISHER to the expected name')
  // electron-builder writes a list, and the updater also takes a single name.
  const names = [load(readFileSync(file, 'utf8'))?.publisherName ?? []].flat()
  if (names.length !== 1 || names[0] !== expected) throw Error(`The updater expects ${JSON.stringify(names)} instead of only ${JSON.stringify(expected)}`)
  return expected
}

module.exports = { checkPublisher }
if (require.main === module) console.log(`Takes updates only from ${checkPublisher(process.argv[2], process.env.PUBLISHER)}`)
