import { useEffect, useRef } from 'react'
import { supabase } from '../lib/supabase'

// Bunyi + notifikasi HP saat ada SO (Sales Order) baru masuk.
// Bekerja selama app terbuka / di background tab. (Notif saat app
// benar-benar tertutup butuh Web Push + server — belum termasuk di sini.)
export function useSoNotifier(enabled = true) {
  const ctxRef = useRef(null)

  useEffect(() => {
    if (!enabled) return

    // Minta izin notifikasi sekali
    try {
      if ('Notification' in window && Notification.permission === 'default') {
        Notification.requestPermission().catch(() => {})
      }
    } catch { /* abaikan */ }

    // Unlock audio pada interaksi pertama (syarat autoplay browser)
    const unlock = () => {
      try {
        const Ctx = window.AudioContext || window.webkitAudioContext
        if (Ctx && !ctxRef.current) ctxRef.current = new Ctx()
        if (ctxRef.current?.state === 'suspended') ctxRef.current.resume()
      } catch { /* abaikan */ }
    }
    window.addEventListener('pointerdown', unlock)
    window.addEventListener('keydown', unlock)

    function beep() {
      try {
        const Ctx = window.AudioContext || window.webkitAudioContext
        if (!Ctx) return
        const ctx = ctxRef.current || (ctxRef.current = new Ctx())
        if (ctx.state === 'suspended') ctx.resume()
        const now = ctx.currentTime
        ;[880, 1320].forEach((f, i) => {
          const o = ctx.createOscillator()
          const g = ctx.createGain()
          o.type = 'sine'
          o.frequency.value = f
          o.connect(g); g.connect(ctx.destination)
          const t = now + i * 0.18
          g.gain.setValueAtTime(0.0001, t)
          g.gain.exponentialRampToValueAtTime(0.3, t + 0.02)
          g.gain.exponentialRampToValueAtTime(0.0001, t + 0.16)
          o.start(t); o.stop(t + 0.2)
        })
      } catch { /* abaikan */ }
    }

    const channel = supabase
      .channel('so-notifier')
      .on(
        'postgres_changes',
        { event: 'INSERT', schema: 'public', table: 'documents', filter: 'type=eq.SO' },
        payload => {
          const row = payload.new || {}
          beep()
          try { if (navigator.vibrate) navigator.vibrate([120, 60, 120]) } catch { /* abaikan */ }
          try {
            if ('Notification' in window && Notification.permission === 'granted') {
              const n = new Notification('SO baru masuk 🧾', {
                body: `${row.client_name || 'Klien'}${row.number ? ' · ' + row.number : ''}`,
                tag: 'so-' + (row.id || Date.now()),
              })
              setTimeout(() => { try { n.close() } catch { /* abaikan */ } }, 8000)
            }
          } catch { /* abaikan */ }
        }
      )
      .subscribe()

    return () => {
      supabase.removeChannel(channel)
      window.removeEventListener('pointerdown', unlock)
      window.removeEventListener('keydown', unlock)
    }
  }, [enabled])
}

