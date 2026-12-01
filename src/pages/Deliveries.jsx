import { useState, useEffect, useRef } from 'react'
import { Camera, Check, X, Truck, Calendar, Package, Store, FileText, ChevronLeft, ChevronRight, CheckCircle2, History } from 'lucide-react'
import { useAuth } from '../contexts/AuthContext'
import { supabase } from '../lib/supabase'

const FF = { fontFamily: "-apple-system, BlinkMacSystemFont, 'SF Pro Text', system-ui, sans-serif" }
const MONTH_NAMES = ['Januari','Februari','Maret','April','Mei','Juni','Juli','Agustus','September','Oktober','November','Desember']

function formatDate(str) {
  if (!str) return ''
  return new Date(str + 'T00:00:00').toLocaleDateString('id-ID', { day: 'numeric', month: 'short', year: 'numeric' })
}
function shiftDay(d, delta) {
  const dt = new Date(d + 'T12:00:00')
  dt.setDate(dt.getDate() + delta)
  return dt.toISOString().slice(0, 10)
}
function fmtDay(d) {
  if (!d) return ''
  return new Date(d + 'T12:00:00').toLocaleDateString('id-ID', { weekday: 'short', day: 'numeric', month: 'short', year: 'numeric' })
}
function fmtMonth(ym) {
  if (!ym) return 'Tanpa tanggal'
  const [y, m] = ym.split('-').map(Number)
  return `${MONTH_NAMES[m - 1]} ${y}`
}
function itemsSummary(items) {
  if (!Array.isArray(items) || items.length === 0) return '–'
  return items.map(it => `${it.qty ?? ''} ${it.unit || ''} ${it.name || ''}`.trim()).join(', ')
}

function dbToSo(r) {
  return {
    id: r.id, number: r.number, date: r.date, status: r.status,
    clientName: r.client_name, clientAddress: r.client_address || '',
    items: r.items || [],
  }
}
function mapReport(r) {
  return {
    id: r.id,
    clientName: r.client_name,
    deliveryDate: r.delivery_date,
    weightReceived: r.weight_received,
    photoReceivedUrl: r.photo_received_url,
    notes: r.notes,
    createdByName: r.created_by_name,
    soId: r.do_id || null,
    soRef: r.do_ref || '',
    items: Array.isArray(r.items) ? r.items : null,
  }
}

export default function Deliveries() {
  const { user, profile } = useAuth()
  const [sos, setSos] = useState([])
  const [reports, setReports] = useState([])
  const [view, setView] = useState('today')     // 'today' | 'history'
  const [selectedDate, setSelectedDate] = useState(() => new Date().toISOString().slice(0, 10))
  const [active, setActive] = useState(null)     // SO sedang diisi
  const [detailReport, setDetailReport] = useState(null) // laporan di-view dari Riwayat
  const [form, setForm] = useState({ received: {}, photoFile: null, photoPreview: null, notes: '' })
  const [saving, setSaving] = useState(false)
  const [saved, setSaved] = useState(false)
  const photoRef = useRef(null)

  useEffect(() => {
    supabase.from('documents').select('*').eq('type', 'SO').order('created_at', { ascending: false })
      .then(({ data }) => { if (data) setSos(data.map(dbToSo)) })
    supabase.from('delivery_reports').select('*').order('created_at', { ascending: false })
      .then(({ data }) => { if (data) setReports(data.map(mapReport)) })
  }, [])

  // Midnight auto-advance
  useEffect(() => {
    const t = setInterval(() => {
      const now = new Date().toISOString().slice(0, 10)
      if (now !== selectedDate) setSelectedDate(now)
    }, 60_000)
    return () => clearInterval(t)
  }, [selectedDate])

  const todayStr = new Date().toISOString().slice(0, 10)
  const isToday  = selectedDate === todayStr

  // SO hari terpilih (semua kecuali batal) — langsung masuk otomatis
  const daySOs = sos.filter(d => (d.date || '') === selectedDate && d.status !== 'cancelled')
  // Laporan terima per SO
  const reportBySo = {}
  reports.forEach(r => { if (r.soId) reportBySo[r.soId] = r })

  // Riwayat: semua laporan yang sudah terisi berat, dikelompokkan per bulan
  const receivedReports = reports
    .filter(r => r.weightReceived != null)
    .slice()
    .sort((a, b) => (b.deliveryDate || '').localeCompare(a.deliveryDate || ''))
  const byMonth = {}
  receivedReports.forEach(r => {
    const ym = (r.deliveryDate || '').slice(0, 7)
    ;(byMonth[ym] = byMonth[ym] || []).push(r)
  })
  const months = Object.keys(byMonth).sort().reverse()

  function handlePhoto(e) {
    const file = e.target.files?.[0]
    if (!file) return
    setForm(f => ({ ...f, photoFile: file, photoPreview: URL.createObjectURL(file) }))
    e.target.value = ''
  }

  function openSO(doc) {
    const existing = reportBySo[doc.id]
    const recMap = {}
    ;(doc.items || []).forEach((it, i) => {
      const prev = existing?.items?.find(x => x.name === it.name)
      recMap[i] = prev && prev.received != null ? String(prev.received) : ''
    })
    setForm({ received: recMap, photoFile: null, photoPreview: existing?.photoReceivedUrl || null, notes: existing?.notes || '' })
    setSaved(false)
    setActive(doc)
  }

  const activeTotal = active
    ? (active.items || []).reduce((a, it, i) => {
        const v = parseFloat(form.received[i])
        return a + (isNaN(v) ? 0 : v)
      }, 0)
    : 0

  async function uploadPhoto(file, path) {
    try {
      await supabase.storage.from('delivery-photos').upload(path, file, { upsert: true })
      const { data } = supabase.storage.from('delivery-photos').getPublicUrl(path)
      return data?.publicUrl || null
    } catch { return null }
  }

  async function saveReceipt() {
    if (!active) return
    setSaving(true)
    try {
      const existing = reportBySo[active.id]
      const id = existing?.id || crypto.randomUUID()

      let photoUrl = existing?.photoReceivedUrl || null
      if (form.photoFile) photoUrl = await uploadPhoto(form.photoFile, `${id}/received.jpg`)

      const itemsArr = (active.items || []).map((it, i) => {
        const raw = form.received[i]
        const rec = raw !== '' && raw != null && !isNaN(parseFloat(raw)) ? parseFloat(raw) : null
        return { name: it.name || '', unit: it.unit || '', qty: it.qty ?? null, received: rec }
      })
      const anyFilled = itemsArr.some(x => x.received != null)
      const totalReceived = itemsArr.reduce((a, x) => a + (x.received || 0), 0)
      const weightReceived = anyFilled ? totalReceived : null

      const row = {
        id,
        client_name: active.clientName,
        delivery_date: active.date || selectedDate,
        weight_received: weightReceived,
        photo_received_url: photoUrl,
        notes: form.notes.trim() || null,
        created_by: user?.id,
        created_by_name: profile?.name || '',
        do_id: active.id,
        do_ref: active.number || null,
        items: itemsArr,
      }

      if (existing) {
        await supabase.from('delivery_reports').update({
          weight_received: weightReceived,
          photo_received_url: photoUrl,
          notes: row.notes,
          items: itemsArr,
        }).eq('id', id)
      } else {
        await supabase.from('delivery_reports').insert(row)
      }

      const mapped = mapReport(row)
      setReports(prev => {
        const others = prev.filter(r => r.id !== id)
        return [mapped, ...others]
      })

      setSaved(true)
      setTimeout(() => { setSaved(false); setActive(null) }, 900)
    } finally {
      setSaving(false)
    }
  }

  const doneCount = daySOs.filter(d => reportBySo[d.id]?.weightReceived != null).length

  const segBtn = (key, label) => (
    <button
      onClick={() => setView(key)}
      style={{
        flex: 1, padding: '9px 10px', border: 'none', cursor: 'pointer', ...FF,
        fontSize: 13.5, fontWeight: 600, borderRadius: 9,
        background: view === key ? 'white' : 'transparent',
        color: view === key ? '#007aff' : '#8e8e93',
        boxShadow: view === key ? '0 1px 2px rgba(0,0,0,0.12)' : 'none',
      }}
    >
      {label}
    </button>
  )

  return (
    <div style={{ maxWidth: 600, ...FF, display: 'flex', flexDirection: 'column', gap: 20 }}>

      {/* Header */}
      <div>
        <h2 style={{ fontSize: 22, fontWeight: 700, color: '#1c1c1e', margin: 0 }}>Laporan Terima Barang</h2>
        <p style={{ fontSize: 13, color: '#8e8e93', margin: '4px 0 0' }}>
          Order (SO) hari itu muncul otomatis. Klik vendor untuk isi berat diterima per barang & foto timbangan.
        </p>
      </div>

      {/* Segment Hari Ini / Riwayat */}
      <div style={{ display: 'flex', gap: 4, background: '#e9e9eb', borderRadius: 11, padding: 3 }}>
        {segBtn('today', 'Harian')}
        {segBtn('history', 'Riwayat')}
      </div>

      {/* ───────── TAB HARIAN ───────── */}
      {view === 'today' && <>
        {/* Day Navigator */}
        <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', background: 'white', borderRadius: 13, padding: '11px 16px', boxShadow: '0 1px 1px rgba(0,0,0,0.04), 0 0 0 0.5px rgba(0,0,0,0.07)' }}>
          <button
            onClick={() => setSelectedDate(d => shiftDay(d, -1))}
            style={{ background: 'none', border: 'none', cursor: 'pointer', color: '#8e8e93', padding: 4, display: 'flex', alignItems: 'center' }}
          >
            <ChevronLeft size={18} />
          </button>
          <div style={{ display: 'flex', alignItems: 'center', gap: 8 }}>
            <Calendar size={14} color="#007aff" />
            <span style={{ fontSize: 14, fontWeight: 600, color: '#1c1c1e' }}>{fmtDay(selectedDate)}</span>
            {isToday && <span style={{ fontSize: 10, background: '#007aff', color: 'white', borderRadius: 20, padding: '2px 8px', fontWeight: 700 }}>Hari Ini</span>}
          </div>
          <button
            onClick={() => setSelectedDate(d => shiftDay(d, 1))}
            disabled={isToday}
            style={{ background: 'none', border: 'none', cursor: isToday ? 'default' : 'pointer', color: isToday ? '#c7c7cc' : '#8e8e93', padding: 4, display: 'flex', alignItems: 'center' }}
          >
            <ChevronRight size={18} />
          </button>
        </div>

        {/* Ringkasan */}
        {daySOs.length > 0 && (
          <div style={{ display: 'flex', alignItems: 'center', gap: 10, padding: '12px 16px', background: 'white', borderRadius: 13, boxShadow: '0 1px 1px rgba(0,0,0,0.04), 0 0 0 0.5px rgba(0,0,0,0.07)' }}>
            <div style={{ width: 38, height: 38, borderRadius: 10, flexShrink: 0, background: doneCount === daySOs.length ? '#f0fdf4' : '#eff6ff', display: 'flex', alignItems: 'center', justifyContent: 'center' }}>
              <CheckCircle2 size={18} color={doneCount === daySOs.length ? '#34c759' : '#007aff'} />
            </div>
            <div style={{ flex: 1 }}>
              <p style={{ fontSize: 14, fontWeight: 700, color: '#1c1c1e', margin: 0 }}>{doneCount}/{daySOs.length} vendor sudah diterima</p>
              <p style={{ fontSize: 12, color: '#8e8e93', margin: '2px 0 0' }}>
                {doneCount === daySOs.length ? 'Semua order hari ini selesai' : `${daySOs.length - doneCount} vendor belum diisi`}
              </p>
            </div>
          </div>
        )}

        {/* List SO hari itu */}
        {daySOs.length === 0 ? (
          <div style={{
            background: 'white', borderRadius: 13,
            boxShadow: '0 1px 1px rgba(0,0,0,0.04), 0 0 0 0.5px rgba(0,0,0,0.07)',
            padding: '48px 24px', textAlign: 'center',
          }}>
            <Truck size={36} color="#c7c7cc" style={{ margin: '0 auto 12px', display: 'block' }} />
            <p style={{ color: '#8e8e93', fontSize: 15, margin: 0 }}>Belum ada order (SO) di tanggal ini</p>
            <p style={{ color: '#c7c7cc', fontSize: 13, marginTop: 4 }}>Order muncul otomatis begitu Sales Order dibuat</p>
          </div>
        ) : (
          <div style={{
            background: 'white', borderRadius: 13, overflow: 'hidden',
            boxShadow: '0 1px 1px rgba(0,0,0,0.04), 0 0 0 0.5px rgba(0,0,0,0.07)',
          }}>
            {daySOs.map((d, idx) => {
              const rep = reportBySo[d.id]
              const received = rep?.weightReceived != null
              return (
                <div
                  key={d.id}
                  onClick={() => openSO(d)}
                  style={{
                    display: 'flex', alignItems: 'center', gap: 14,
                    padding: '14px 16px', cursor: 'pointer',
                    borderBottom: idx === daySOs.length - 1 ? 'none' : '0.5px solid #f0f0f0',
                  }}
                >
                  <div style={{
                    width: 44, height: 44, borderRadius: 12, flexShrink: 0,
                    background: received ? 'linear-gradient(135deg, #34c759, #30d158)' : 'linear-gradient(135deg, #ff9500, #ff6b00)',
                    display: 'flex', alignItems: 'center', justifyContent: 'center',
                  }}>
                    {received ? <Check size={20} color="white" strokeWidth={2.5} /> : <Store size={20} color="white" strokeWidth={1.8} />}
                  </div>
                  <div style={{ flex: 1, minWidth: 0 }}>
                    <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', marginBottom: 3 }}>
                      <p style={{ fontSize: 15, fontWeight: 600, color: '#1c1c1e', margin: 0, overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap' }}>
                        {d.clientName}
                      </p>
                      <p style={{ fontSize: 12, color: '#8e8e93', margin: 0, flexShrink: 0, marginLeft: 8 }}>{d.number}</p>
                    </div>
                    <p style={{ fontSize: 12.5, color: '#8e8e93', margin: 0, overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap' }}>
                      {itemsSummary(d.items)}
                    </p>
                    <div style={{ marginTop: 5 }}>
                      {received ? (
                        <span style={{ fontSize: 11.5, fontWeight: 600, padding: '2px 8px', borderRadius: 6, background: '#f0fdf4', color: '#1b7a5a' }}>
                          Diterima {rep.weightReceived} kg
                        </span>
                      ) : (
                        <span style={{ fontSize: 11.5, fontWeight: 600, padding: '2px 8px', borderRadius: 6, background: '#fff3e0', color: '#e65100' }}>
                          Belum diterima · tap untuk isi
                        </span>
                      )}
                    </div>
                  </div>
                  {rep?.photoReceivedUrl && (
                    <div style={{ width: 40, height: 40, borderRadius: 8, overflow: 'hidden', background: '#f0f0f0', flexShrink: 0 }}>
                      <img src={rep.photoReceivedUrl} alt="" style={{ width: '100%', height: '100%', objectFit: 'cover' }} />
                    </div>
                  )}
                </div>
              )
            })}
          </div>
        )}
      </>}

      {/* ───────── TAB RIWAYAT ───────── */}
      {view === 'history' && (
        receivedReports.length === 0 ? (
          <div style={{
            background: 'white', borderRadius: 13,
            boxShadow: '0 1px 1px rgba(0,0,0,0.04), 0 0 0 0.5px rgba(0,0,0,0.07)',
            padding: '48px 24px', textAlign: 'center',
          }}>
            <History size={36} color="#c7c7cc" style={{ margin: '0 auto 12px', display: 'block' }} />
            <p style={{ color: '#8e8e93', fontSize: 15, margin: 0 }}>Belum ada data terima barang</p>
            <p style={{ color: '#c7c7cc', fontSize: 13, marginTop: 4 }}>Data yang sudah diisi akan muncul & terlacak di sini per bulan</p>
          </div>
        ) : (
          <div style={{ display: 'flex', flexDirection: 'column', gap: 20 }}>
            {months.map(ym => {
              const list = byMonth[ym]
              const totalKg = list.reduce((a, r) => a + (r.weightReceived || 0), 0)
              return (
                <div key={ym}>
                  <div style={{ display: 'flex', alignItems: 'baseline', justifyContent: 'space-between', padding: '0 6px 8px' }}>
                    <p style={{ fontSize: 13, fontWeight: 700, color: '#1c1c1e', margin: 0 }}>{fmtMonth(ym)}</p>
                    <p style={{ fontSize: 12, color: '#8e8e93', margin: 0 }}>{list.length} terima · {totalKg.toLocaleString('id-ID')} kg</p>
                  </div>
                  <div style={{
                    background: 'white', borderRadius: 13, overflow: 'hidden',
                    boxShadow: '0 1px 1px rgba(0,0,0,0.04), 0 0 0 0.5px rgba(0,0,0,0.07)',
                  }}>
                    {list.map((r, idx) => (
                      <div
                        key={r.id}
                        onClick={() => setDetailReport(r)}
                        style={{
                          display: 'flex', alignItems: 'center', gap: 14,
                          padding: '13px 16px', cursor: 'pointer',
                          borderBottom: idx === list.length - 1 ? 'none' : '0.5px solid #f0f0f0',
                        }}
                      >
                        <div style={{
                          width: 40, height: 40, borderRadius: 10, flexShrink: 0, overflow: 'hidden',
                          background: r.photoReceivedUrl ? '#f0f0f0' : 'linear-gradient(135deg, #34c759, #30d158)',
                          display: 'flex', alignItems: 'center', justifyContent: 'center',
                        }}>
                          {r.photoReceivedUrl
                            ? <img src={r.photoReceivedUrl} alt="" style={{ width: '100%', height: '100%', objectFit: 'cover' }} />
                            : <Check size={18} color="white" strokeWidth={2.5} />}
                        </div>
                        <div style={{ flex: 1, minWidth: 0 }}>
                          <p style={{ fontSize: 14.5, fontWeight: 600, color: '#1c1c1e', margin: 0, overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap' }}>
                            {r.clientName}
                          </p>
                          <p style={{ fontSize: 12, color: '#8e8e93', margin: '2px 0 0' }}>
                            {formatDate(r.deliveryDate)}{r.soRef ? ` · ${r.soRef}` : ''}
                          </p>
                        </div>
                        <span style={{ fontSize: 13.5, fontWeight: 700, color: '#1b7a5a', flexShrink: 0 }}>
                          {r.weightReceived} kg
                        </span>
                      </div>
                    ))}
                  </div>
                </div>
              )
            })}
          </div>
        )
      )}

      {/* MODAL: Isi terima barang per vendor */}
      {active && (
        <div style={{
          position: 'fixed', inset: 0, zIndex: 50,
          background: 'rgba(0,0,0,0.45)',
          display: 'flex', alignItems: 'flex-end', justifyContent: 'center',
        }}>
          <div style={{
            background: '#f2f2f7', borderRadius: '20px 20px 0 0',
            width: '100%', maxWidth: 560, maxHeight: '92vh', overflowY: 'auto', ...FF,
          }}>
            <div style={{
              display: 'flex', alignItems: 'center', justifyContent: 'space-between',
              padding: '16px 20px', borderBottom: '0.5px solid #d1d1d6',
              position: 'sticky', top: 0, background: '#f2f2f7', zIndex: 1,
            }}>
              <button onClick={() => setActive(null)} style={{ background: 'none', border: 'none', cursor: 'pointer', color: '#8e8e93', padding: 0 }}>
                <X size={22} />
              </button>
              <p style={{ fontSize: 16, fontWeight: 700, color: '#1c1c1e', margin: 0 }}>Terima Barang</p>
              <button
                onClick={saveReceipt}
                disabled={saving}
                style={{
                  background: 'none', border: 'none', cursor: saving ? 'not-allowed' : 'pointer',
                  fontSize: 15, fontWeight: 600, padding: 0, ...FF,
                  color: saved ? '#34c759' : '#007aff',
                  display: 'flex', alignItems: 'center', gap: 4,
                }}
              >
                {saved ? <><Check size={15} /> Tersimpan</> : saving ? '...' : 'Simpan'}
              </button>
            </div>

            <div style={{ padding: '20px 16px', display: 'flex', flexDirection: 'column', gap: 24 }}>

              {/* Info Vendor + SO */}
              <div style={{ background: 'white', borderRadius: 13, padding: '14px 16px', boxShadow: '0 1px 1px rgba(0,0,0,0.04), 0 0 0 0.5px rgba(0,0,0,0.07)', display: 'flex', alignItems: 'center', gap: 12 }}>
                <div style={{ width: 40, height: 40, borderRadius: 10, flexShrink: 0, background: '#fff8e1', display: 'flex', alignItems: 'center', justifyContent: 'center' }}>
                  <Package size={18} color="#ff9500" strokeWidth={1.9} />
                </div>
                <div style={{ flex: 1, minWidth: 0 }}>
                  <p style={{ fontSize: 15, fontWeight: 700, color: '#1c1c1e', margin: 0 }}>{active.clientName}</p>
                  <p style={{ fontSize: 12, color: '#8e8e93', margin: '2px 0 0' }}>{active.number} · {formatDate(active.date)}</p>
                </div>
              </div>

              {/* Foto timbangan */}
              <div>
                <p style={{ fontSize: 12, fontWeight: 600, color: '#6e6e73', textTransform: 'uppercase', letterSpacing: '0.06em', paddingLeft: 6, marginBottom: 8 }}>
                  Foto Timbangan
                </p>
                <div style={{ background: 'white', borderRadius: 13, padding: 16, boxShadow: '0 1px 1px rgba(0,0,0,0.04), 0 0 0 0.5px rgba(0,0,0,0.07)' }}>
                  <div
                    onClick={() => photoRef.current?.click()}
                    style={{
                      height: 180, borderRadius: 10, cursor: 'pointer', overflow: 'hidden', position: 'relative',
                      background: form.photoPreview ? 'transparent' : '#f2f2f7',
                      border: form.photoPreview ? 'none' : '1.5px dashed #c7c7cc',
                      display: 'flex', alignItems: 'center', justifyContent: 'center',
                    }}
                  >
                    {form.photoPreview
                      ? <img src={form.photoPreview} alt="terima" style={{ width: '100%', height: '100%', objectFit: 'cover' }} />
                      : <div style={{ textAlign: 'center' }}>
                          <Camera size={30} color="#c7c7cc" style={{ display: 'block', margin: '0 auto' }} />
                          <p style={{ fontSize: 13, color: '#c7c7cc', marginTop: 10, marginBottom: 0 }}>Foto timbangan saat diterima</p>
                        </div>
                    }
                    {form.photoPreview && (
                      <div style={{ position: 'absolute', bottom: 8, right: 8, background: 'rgba(0,0,0,0.55)', borderRadius: 7, padding: '5px 9px', display: 'flex', alignItems: 'center', gap: 4 }}>
                        <Camera size={12} color="white" />
                        <span style={{ fontSize: 12, color: 'white' }}>Ganti</span>
                      </div>
                    )}
                  </div>
                  <input ref={photoRef} type="file" accept="image/*" capture="environment" onChange={handlePhoto} style={{ display: 'none' }} />
                </div>
              </div>

              {/* Berat diterima per item */}
              <div>
                <p style={{ fontSize: 12, fontWeight: 600, color: '#6e6e73', textTransform: 'uppercase', letterSpacing: '0.06em', paddingLeft: 6, marginBottom: 8 }}>
                  Berat Diterima — per Barang
                </p>
                <div style={{ background: 'white', borderRadius: 13, overflow: 'hidden', boxShadow: '0 1px 1px rgba(0,0,0,0.04), 0 0 0 0.5px rgba(0,0,0,0.07)' }}>
                  {(active.items || []).length === 0 && (
                    <div style={{ padding: '18px 16px', textAlign: 'center', color: '#8e8e93', fontSize: 13 }}>SO ini belum ada barang.</div>
                  )}
                  {(active.items || []).map((it, i) => (
                    <div key={i} style={{ display: 'flex', alignItems: 'center', gap: 12, padding: '12px 16px', borderBottom: i === active.items.length - 1 ? 'none' : '0.5px solid #f0f0f0' }}>
                      <div style={{ flex: 1, minWidth: 0 }}>
                        <p style={{ fontSize: 14.5, fontWeight: 500, color: '#1c1c1e', margin: 0, overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap' }}>{it.name}</p>
                        <p style={{ fontSize: 11.5, color: '#8e8e93', margin: '2px 0 0' }}>pesan {it.qty ?? '–'} {it.unit || ''}</p>
                      </div>
                      <input
                        type="number" step="0.1" min="0"
                        value={form.received[i] ?? ''}
                        onChange={e => setForm(f => ({ ...f, received: { ...f.received, [i]: e.target.value } }))}
                        placeholder="0.0"
                        style={{ width: 86, border: '1px solid #e5e5ea', borderRadius: 8, padding: '8px 10px', textAlign: 'right', fontSize: 15, color: '#1c1c1e', background: 'white', fontFamily: 'inherit' }}
                      />
                      <span style={{ fontSize: 14, color: '#8e8e93', width: 22 }}>kg</span>
                    </div>
                  ))}
                  {(active.items || []).length > 0 && (
                    <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', padding: '12px 16px', borderTop: '0.5px solid #e5e5ea', background: '#fafafa' }}>
                      <p style={{ fontSize: 14, fontWeight: 600, color: '#1c1c1e', margin: 0 }}>Total Diterima</p>
                      <p style={{ fontSize: 15, fontWeight: 700, color: '#1b7a5a', margin: 0 }}>{activeTotal.toLocaleString('id-ID')} kg</p>
                    </div>
                  )}
                </div>
              </div>

              {/* Catatan */}
              <div>
                <p style={{ fontSize: 12, fontWeight: 600, color: '#6e6e73', textTransform: 'uppercase', letterSpacing: '0.06em', paddingLeft: 6, marginBottom: 8 }}>
                  Catatan
                </p>
                <div style={{ background: 'white', borderRadius: 13, padding: '12px 16px', boxShadow: '0 1px 1px rgba(0,0,0,0.04), 0 0 0 0.5px rgba(0,0,0,0.07)', display: 'flex', alignItems: 'flex-start', gap: 12 }}>
                  <div style={{ width: 30, height: 30, borderRadius: 8, background: '#34c759', display: 'flex', alignItems: 'center', justifyContent: 'center', flexShrink: 0, marginTop: 2 }}>
                    <FileText size={15} color="white" strokeWidth={1.9} />
                  </div>
                  <textarea
                    value={form.notes}
                    onChange={e => setForm(f => ({ ...f, notes: e.target.value }))}
                    placeholder="Kondisi barang, selisih, kendala, dll."
                    rows={2}
                    style={{ flex: 1, border: 'none', outline: 'none', fontSize: 15, color: '#3c3c43', background: 'transparent', fontFamily: 'inherit', resize: 'none', lineHeight: 1.5 }}
                  />
                </div>
              </div>
            </div>

            <div style={{ padding: '0 16px 16px' }}>
              <button
                onClick={saveReceipt}
                disabled={saving}
                style={{
                  width: '100%', padding: '15px',
                  background: saved ? '#28cd41' : '#34c759',
                  border: 'none', borderRadius: 13,
                  color: 'white', fontSize: 15, fontWeight: 600,
                  cursor: saving ? 'not-allowed' : 'pointer',
                  ...FF, display: 'flex', alignItems: 'center', justifyContent: 'center', gap: 8,
                  transition: 'background 0.2s',
                }}
              >
                {saved ? <><Check size={16} /> Tersimpan!</> : <><Check size={16} /> Simpan Terima Barang</>}
              </button>
            </div>
            <div style={{ height: 24 }} />
          </div>
        </div>
      )}

      {/* MODAL: Detail Riwayat (read-only) */}
      {detailReport && (
        <div style={{
          position: 'fixed', inset: 0, zIndex: 50,
          background: 'rgba(0,0,0,0.45)',
          display: 'flex', alignItems: 'flex-end', justifyContent: 'center',
        }}>
          <div style={{
            background: '#f2f2f7', borderRadius: '20px 20px 0 0',
            width: '100%', maxWidth: 560, maxHeight: '88vh', overflowY: 'auto', ...FF,
          }}>
            <div style={{
              display: 'flex', alignItems: 'center', justifyContent: 'space-between',
              padding: '16px 20px', borderBottom: '0.5px solid #d1d1d6',
              position: 'sticky', top: 0, background: '#f2f2f7', zIndex: 1,
            }}>
              <p style={{ fontSize: 16, fontWeight: 700, color: '#1c1c1e', margin: 0 }}>{detailReport.clientName}</p>
              <button onClick={() => setDetailReport(null)} style={{ background: 'none', border: 'none', cursor: 'pointer', color: '#8e8e93', padding: 0 }}>
                <X size={22} />
              </button>
            </div>

            <div style={{ padding: '20px 16px', display: 'flex', flexDirection: 'column', gap: 18 }}>
              <div style={{ height: 220, borderRadius: 13, background: '#e5e5ea', overflow: 'hidden', display: 'flex', alignItems: 'center', justifyContent: 'center' }}>
                {detailReport.photoReceivedUrl
                  ? <img src={detailReport.photoReceivedUrl} alt="terima" style={{ width: '100%', height: '100%', objectFit: 'cover' }} />
                  : <Camera size={28} color="#c7c7cc" />}
              </div>

              {Array.isArray(detailReport.items) && detailReport.items.length > 0 && (
                <div style={{ background: 'white', borderRadius: 13, overflow: 'hidden', boxShadow: '0 1px 1px rgba(0,0,0,0.04), 0 0 0 0.5px rgba(0,0,0,0.07)' }}>
                  {detailReport.items.map((it, i) => (
                    <div key={i} style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', padding: '11px 16px', borderBottom: i === detailReport.items.length - 1 ? 'none' : '0.5px solid #f0f0f0' }}>
                      <div>
                        <p style={{ fontSize: 14, fontWeight: 500, color: '#1c1c1e', margin: 0 }}>{it.name}</p>
                        <p style={{ fontSize: 11.5, color: '#8e8e93', margin: '2px 0 0' }}>pesan {it.qty ?? '–'} {it.unit || ''}</p>
                      </div>
                      <p style={{ fontSize: 14, fontWeight: 700, color: '#1b7a5a', margin: 0 }}>{it.received != null ? `${it.received} kg` : '–'}</p>
                    </div>
                  ))}
                </div>
              )}

              <div style={{ background: 'white', borderRadius: 13, padding: '16px 18px', boxShadow: '0 1px 1px rgba(0,0,0,0.04), 0 0 0 0.5px rgba(0,0,0,0.07)', display: 'flex', alignItems: 'center', justifyContent: 'space-between' }}>
                <p style={{ fontSize: 15, color: '#8e8e93', margin: 0 }}>Total Diterima</p>
                <p style={{ fontSize: 22, fontWeight: 700, color: '#1b7a5a', margin: 0 }}>{detailReport.weightReceived} kg</p>
              </div>
              <div style={{ background: 'white', borderRadius: 13, overflow: 'hidden', boxShadow: '0 1px 1px rgba(0,0,0,0.04), 0 0 0 0.5px rgba(0,0,0,0.07)' }}>
                <DetailRow label="Tanggal" value={formatDate(detailReport.deliveryDate)} />
                {detailReport.soRef && <DetailRow label="No. SO" value={detailReport.soRef} />}
                <DetailRow label="Dicatat oleh" value={detailReport.createdByName} last={!detailReport.notes} />
                {detailReport.notes && <DetailRow label="Catatan" value={detailReport.notes} last />}
              </div>
            </div>
            <div style={{ height: 32 }} />
          </div>
        </div>
      )}
    </div>
  )
}

function DetailRow({ label, value, last }) {
  return (
    <div style={{
      display: 'flex', alignItems: 'flex-start', justifyContent: 'space-between',
      padding: '12px 16px', borderBottom: last ? 'none' : '0.5px solid #f0f0f0',
    }}>
      <p style={{ fontSize: 15, color: '#8e8e93', margin: 0, flexShrink: 0 }}>{label}</p>
      <p style={{ fontSize: 15, color: '#1c1c1e', margin: 0, textAlign: 'right', maxWidth: '65%', lineHeight: 1.4 }}>{value || '–'}</p>
    </div>
  )
}
