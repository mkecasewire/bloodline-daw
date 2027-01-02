/** Offer update(canReload). Check again just before reloading, since activating a worker takes time. */
export async function startOffline(onUpdate, report, preload) {
  try {
    const workers = navigator.serviceWorker
    if (!workers) return
    const registration = await workers.register(new URL('./sw.js', import.meta.url), {
      type: 'module',
      updateViaCache: 'none',
    })
    let offered, cancel
    function offer() {
      const next = registration.waiting
      if (!registration.active || !next || next === offered) return
      cancel?.()
      offered = next
      onUpdate((canReload) => {
        if (next !== offered || cancel) return
        function reload() {
          if (typeof canReload === 'function' && !canReload()) return
          offered = undefined
          location.reload()
        }
        // A previous click may have switched workers just as playback started.
        if (workers.controller === next) return reload()
        if (registration.waiting !== next) return
        const channel = new MessageChannel()
        function changed() {
          if (workers.controller !== next) return
          finish()
          reload()
        }
        function finish() {
          workers.removeEventListener('controllerchange', changed)
          channel.port1.close()
          cancel = undefined
        }
        cancel = finish
        workers.addEventListener('controllerchange', changed)
        channel.port1.onmessage = () => {
          finish()
          report('Close the other Bloodline tabs before switching versions.')
        }
        try {
          next.postMessage('switch', [channel.port2])
        } catch {
          // The waiting worker can be replaced as the user clicks.
          finish()
        }
      })
    }
    function watch() {
      registration.installing?.addEventListener('statechange', offer)
      offer()
    }
    registration.addEventListener('updatefound', watch)
    watch()
    // Let the installed worker keep the instruments for a later trip. Demand loading still works on any network.
    if (preload && globalThis.requestIdleCallback) {
      await workers.ready
      requestIdleCallback(() => {
        if (workers.controller && canPreload(navigator)) preload().catch(() => {})
      })
    }
  } catch {
    // Storage or service workers may be disabled. The page can still run online.
  }
}

export function canPreload({ onLine, connection }) {
  return onLine !== false && !connection?.saveData && !connection?.metered && connection?.type !== 'cellular'
    && !['slow-2g', '2g'].includes(connection?.effectiveType)
}
