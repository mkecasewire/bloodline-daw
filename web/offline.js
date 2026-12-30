/** Offer the page a function to call after the user agrees to reload. Never interrupt startup. */
export async function startOffline(onUpdate, report) {
  try {
    const workers = navigator.serviceWorker
    if (!workers) return
    const registration = await workers.register(new URL('./sw.js', import.meta.url), {
      type: 'module',
      updateViaCache: 'none',
    })
    let offered
    function offer() {
      const next = registration.waiting
      if (!registration.active || !next || next === offered) return
      offered = next
      onUpdate(() => {
        if (registration.waiting !== next) return
        const channel = new MessageChannel()
        function reload() {
          if (workers.controller === next) location.reload()
        }
        workers.addEventListener('controllerchange', reload)
        channel.port1.onmessage = () => {
          workers.removeEventListener('controllerchange', reload)
          channel.port1.close()
          report('Close the other Bloodline tabs before switching versions.')
        }
        next.postMessage('switch', [channel.port2])
      })
    }
    function watch() {
      registration.installing?.addEventListener('statechange', offer)
      offer()
    }
    registration.addEventListener('updatefound', watch)
    watch()
  } catch {
    // Storage or service workers may be disabled. The page can still run online.
  }
}
