// The installed program, or null in a browser. Its contract is docs/design/desktop.md. A part of it adds its functions here.
export const desktop = globalThis.bloodlineDesktop ?? null

export const desktopCopies = desktop && (async (action, data) => {
  const { value, error } = await desktop.ask('copies', action, data)
  if (error) throw Error(error)
  return value
})
