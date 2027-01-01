// Lets the engine call out from deep inside. Blood allows a call to another module only in an exported function, which must then hand the
// right to call to everything between. So `synth` calls a stand-in that answers 0, and this makes the stand-in call the import of the same
// form. Only numbers go through, so nothing that Blood knows about its memory becomes untrue.

const leb = (n) => {
  const out = []
  do {
    const low = n & 127
    n >>>= 7
    out.push(n ? low | 128 : low)
  } while (n)
  return out
}

function reader(bytes, at = 0) {
  const number = () => {
    let value = 0
    for (let shift = 0; ; shift += 7) {
      const b = bytes[at++]
      value |= (b & 127) << shift
      if (b < 128) return value >>> 0
    }
  }
  const take = (n) => bytes.subarray(at, (at += n))
  return { number, take, name: () => Buffer.from(take(number())).toString(), byte: () => bytes[at++], get at() { return at } }
}

/** The module with the body of the private function `from` of Blood replaced by a call to the import `to`, and without its names. */
export function linkCall(bytes, from, to) {
  const fail = (why) => { throw Error(`The engine cannot be joined to what is outside it: ${why}.`) }
  const sections = []
  for (const r = reader(bytes, 8); r.at < bytes.length;) {
    const id = r.byte()
    const body = r.take(r.number())
    sections.push({ id, body, name: id === 0 ? reader(body).name() : '' })
  }
  const section = (id, name = '') => {
    const s = sections.find((x) => x.id === id && x.name === name) ?? fail(`it has no section ${id} ${name}`)
    return s
  }

  const imports = []
  const i = reader(section(2).body)
  for (let n = i.number(); n > 0; n--) {
    i.name()
    const name = i.name()
    if (i.byte() !== 0) fail('it imports more than functions')
    imports.push({ name, type: i.number() })
  }
  const f = reader(section(3).body)
  const types = Array.from({ length: f.number() }, () => f.number())
  const target = imports.findIndex((x) => x.name === to)
  if (target < 0) fail(`it does not import ${to}`)

  const found = []
  const names = reader(section(0, 'name').body)
  names.name()
  while (names.at < section(0, 'name').body.length) {
    const kind = names.byte()
    const part = reader(names.take(names.number()))
    if (kind !== 1) continue
    for (let n = part.number(); n > 0; n--) {
      const index = part.number()
      if (part.name().includes(`_${from}$`)) found.push(index)
    }
  }
  if (found.length !== 1) fail(`${found.length} functions are called ${from}`)
  const place = found[0] - imports.length
  const { type } = imports[target]
  if (types[place] !== type) fail(`${from} and ${to} take different values`)

  const t = reader(section(1).body)
  let values = 0
  for (let n = t.number(), k = 0; k < n; k++) {
    if (t.byte() !== 0x60) fail('it has a type that is not of a function')
    const count = t.number()
    t.take(count)
    t.take(t.number())
    if (k === type) values = count
  }
  const call = [0, ...Array.from({ length: values }, (_, k) => [0x20, ...leb(k)]).flat(), 0x10, ...leb(target), 0x0b]

  const code = reader(section(10).body)
  const count = code.number()
  const parts = [Buffer.from(leb(count))]
  for (let k = 0; k < count; k++) {
    const body = code.take(code.number())
    const now = k === place ? call : body
    parts.push(Buffer.from(leb(now.length)), Buffer.from(now))
  }
  section(10).body = Buffer.concat(parts)
  return Buffer.concat([bytes.subarray(0, 8), ...sections.filter((s) => s.name !== 'name')
    .flatMap((s) => [Buffer.from([s.id, ...leb(s.body.length)]), s.body])])
}
