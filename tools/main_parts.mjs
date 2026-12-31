// Runs functions of web/main.js in a test. The page starts with that script, so a test cannot import it.
import { readFileSync } from 'node:fs'

/**
 * The functions of web/main.js with these names, with `scope` in place of all else that the script has. `scope.load(name)` answers for
 * scripts that they import. A name that is in neither throws when it is used.
 */
export function mainParts(names, scope) {
  const text = readFileSync(new URL('../web/main.js', import.meta.url), 'utf8')
  const parts = names.map((name) => {
    const found = text.match(new RegExp(`^(?:async )?function ${name}\\([^]*?\\n}$`, 'm')) ?? text.match(new RegExp(`^const ${name} = .*$`, 'm'))
    if (!found) throw Error(`web/main.js has no ${name}`)
    return found[0].replaceAll('import.meta.url', '"file:///web/main.js"').replaceAll(/\bimport\(/g, 'load(')
  })
  const all = new Proxy(scope, {
    has: (_, name) => typeof name === 'string' && (name in scope || !(name in globalThis)),
    get(_, name) {
      if (typeof name === 'string' && !(name in scope)) throw Error(`the test has no ${name}`)
      return scope[name]
    },
  })
  return Function('scope', `with (scope) {\n${parts.join('\n')}\nreturn { ${names.join(', ')} }\n}`)(all)
}
