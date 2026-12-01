import { useState, useEffect, useRef } from 'react'
import { Camera, Check, X, Truck, Calendar, Package, Store, FileText, ChevronLeft, ChevronRight, CheckCircle2 } from 'lucide-react'
import { useAuth } from '../contexts/AuthContext'
import { supabase } from '../lib/supabase'

const FF = { fontFamily: "-apple-system, BlinkMacSystemFont, 'SF Pro Text', system-ui, sans-serif" }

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
function itemsSummary(items) {
  if (!Array.isArray(items) || items.length === 0) return '–'
  return items.map(it => `${it.qty ?? ''} ${it.unit || ''} ${it.name || ''}`.trim()).join(', ')
}

function dbToDo(r) {
  return {
    id: r.id, number: r.number, date: r.date, status: r.status,
    clientName: r.client_name, clientAddress: r.client_address || '',
    items: r.items || [], refNumber: r.ref_number || '',
    driverName: r.driver_name || '',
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
    doId: r.do_id || null,
    doRef: r.do_ref || '',
  }
}

export default function Deliveries() {
  const { user, profile } = useAuth()
  const [dos, setDos] = useState([])
  const [reports, setReports] = useState([])
  const [selectedDate, setSelectedDate] = useState(() => new Date().toISOString().slice(0, 10))
  const [active, setActive] = useState(null)   // DO sedang diisi
  const [form, setForm] = useState({ weightReceived: '', photoFile: null, photoPreview: null, notes: '' })
  const [saving, setSaving] = useState(false)
  const [saved, setSaved] = useState(false)
  const photoRef = useRef(null)

  useEffect(() => {
    supabase.from('documents').select('*').eq('type', 'DO').order('created_at', { ascending: false })
      .then(({ data }) => { if (data) setDos(data.map(dbToDo)) })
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

  // DO hari terpilih
  const dayDOs = dos.filter(d => (d.date || '') === selectedDate)
  // Laporan terima per DO
  const reportByDo = {}
  reports.forEach(r => { if (r.doId) reportByDo[r.doId] = r })

  function handlePhoto(e) {
    const file = e.target.files?.[0]
    if (!file) return
    setForm(f => ({ ...f, photoFile: file, photoPreview: URL.createObjectURL(file) }))
    e.target.value = ''
  }

  function openDO(doc) {
    const existing = reportByDo[doc.id]
    setForm({
      weightReceived: existing?.weightReceived != null ? String(existing.weightReceived) : '',
      photoFile: null,
      photoPreview: existing?.photoReceivedUrl || null,
      notes: existing?.notes || '',
    })
    setSaved(false)
    setActive(doc)
  }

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
      const existing = reportByDo[active.id]
      const id = existing?.id || crypto.randomUUID()

      let photoUrl = existing?.photoReceivedUrl || null
      if (form.photoFile) photoUrl = await uploadPhoto(form.photoFile, `${id}/received.jpg`)

      const weightReceived = form.weightReceived !== '' ? parseFloat(form.weightReceived) : null

      const row = {
        id,
        client_name: active.clientName,
        delivery_date: selectedDate,
        weight_received: weightReceived,
        photo_received_url: photoUrl,
        notes: form.notes.trim() || null,
        created_by: user?.id,
        created_by_name: profile?.name || '',
        do_id: active.id,
        do_ref: active.number || null,
      }

      if (existing) {
        await supabase.from('delivery_reports').update({
          weight_received: weightReceived,
          photo_received_url: photoUrl,
          notes: row.notes,
        }).eq('id', id)
      } else {
        await supabase.from('delivery_reports').insert(row)
      }

      // Tandai DO sebagai terkirim/diterima
      await supabase.from('documents').update({ status: 'delivered' }).eq('id', active.id)

      const mapped = mapReport(row)
      setReports(prev => {
        const others = prev.filter(r => r.id !== id)
        return [mapped, ...others]
      })
      setDos(prev => prev.map(d => d.id === active.id ? { ...d, status: 'delivered' } : d))

      setSaved(true)
      setTimeout(() => { setSaved(false); setActive(null) }, 900)
    } finally {
      setSaving(false)
    }
  }

  const doneCount = dayDOs.filter(d => reportByDo[d.id]?.weightReceived != null).length

  return (
    <div style={{ maxWidth: 600, ...FF, display: 'flex', flexDirection: 'column', gap: 20 }}>

      {/* Header */}
      <div>
        <h2 style={{ fontSize: 22, fontWeight: 700, color: '#1c1c1e', margin: 0 }}>Laporan Terima Barang</h2>
        <p style={{ fontSize: 13, color: '#8e8e93', margin: '4px 0 0' }}>
          Order yang dikirim hari itu muncul otomatis. Klik vendor untuk isi berat diterima & foto timbangan.
        </p>
      </div>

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
      {dayDOs.length > 0 && (
        <div style={{ display: 'flex', alignItems: 'center', gap: 10, padding: '12px 16px', background: 'white', borderRadius: 13, boxShadow: '0 1px 1px rgba(0,0,0,0.04), 0 0 0 0.5px rgba(0,0,0,0.07)' }}>
          <div style={{ width: 38, height: 38, borderRadius: 10, flexShrink: 0, background: doneCount === dayDOs.length ? '#f0fdf4' : '#eff6ff', display: 'flex', alignItems: 'center', justifyContent: 'center' }}>
            <CheckCircle2 size={18} color={doneCount === dayDOs.length ? '#34c759' : '#007aff'} />
          </div>
          <div style={{ flex: 1 }}>
            <p style={{ fontSize: 14, fontWeight: 700, color: '#1c1c1e', margin: 0 }}>{doneCount}/{dayDOs.length} vendor sudah diterima</p>
            <p style={{ fontSize: 12, color: '#8e8e93', margin: '2px 0 0' }}>
              {doneCount === dayDOs.length ? 'Semua order hari ini selesai' : `${dayDOs.length - doneCount} vendor belum diisi`}
            </p>
          </div>
        </div>
      )}

      {/* List DO hari itu */}
      {dayDOs.length === 0 ? (
        <div style={{
          background: 'white', borderRadius: 13,
          boxShadow: '0 1px 1px rgba(0,0,0,0.04), 0 0 0 0.5px rgba(0,0,0,0.07)',
          padding: '48px 24px', textAlign: 'center',
        }}>
          <Truck size={36} color="#c7c7cc" style={{ margin: '0 auto 12px', display: 'block' }} />
          <p style={{ color: '#8e8e93', fontSize: 15, margin: 0 }}>Belum ada order (DO) di tanggal ini</p>
          <p style={{ color: '#c7c7cc', fontSize: 13, marginTop: 4 }}>DO muncul otomatis begitu Sales Order dikonfirmasi</p>
        </div>
      ) : (
        <div style={{
          background: 'white', borderRadius: 13, overflow: 'hidden',
          boxShadow: '0 1px 1px rgba(0,0,0,0.04), 0 0 0 0.5px rgba(0,0,0,0.07)',
        }}>
          {dayDOs.map((d, idx) => {
            const rep = reportByDo[d.id]
            const received = rep?.weightReceived != null
            return (
              <div
                key={d.id}
                onClick={() => openDO(d)}
                style={{
                  display: 'flex', alignItems: 'center', gap: 14,
                  padding: '14px 16px', cursor: 'pointer',
                  borderBottom: idx === dayDOs.length - 1 ? 'none' : '0.5px solid #f0f0f0',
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

              {/* Info Vendor + DO */}
              <div style={{ background: 'white', borderRadius: 13, padding: '14px 16px', boxShadow: '0 1px 1px rgba(0,0,0,0.04), 0 0 0 0.5px rgba(0,0,0,0.07)' }}>
                <div style={{ display: 'flex', alignItems: 'center', gap: 12 }}>
                  <div style={{ width: 40, height: 40, borderRadius: 10, flexShrink: 0, background: '#fff8e1', display: 'flex', alignItems: 'center', justifyContent: 'center' }}>
                    <Package size={18} color="#ff9500" strokeWidth={1.9} />
                  </div>
                  <div style={{ flex: 1, minWidth: 0 }}>
                    <p style={{ fontSize: 15, fontWeight: 700, color: '#1c1c1e', margin: 0 }}>{active.clientName}</p>
                    <p style={{ fontSize: 12, color: '#8e8e93', margin: '2px 0 0' }}>{active.number} · {formatDate(active.date)}</p>
                  </div>
                </div>
                {active.items.length > 0 && (
                  <div style={{ marginTop: 12, paddingTop: 12, borderTop: '0.5px solid #f0f0f0', display: 'flex', flexDirection: 'column', gap: 6 }}>
                    {active.items.map((it, i) => (
                      <div key={i} style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center' }}>
                        <p style={{ fontSize: 13.5, color: '#3c3c43', margin: 0 }}>{it.name}</p>
                        <p style={{ fontSize: 13.5, fontWeight: 600, color: '#1c1c1e', margin: 0 }}>{it.qty} {it.unit}</p>
                      </div>
                    ))}
                  </div>
                )}
              </div>

              {/* Timbang Diterima */}
              <div>
                <p style={{ fontSize: 12, fontWeight: 600, color: '#6e6e73', textTransform: 'uppercase', letterSpacing: '0.06em', paddingLeft: 6, marginBottom: 8 }}>
                  Timbang Diterima
                </p>
                <div style={{ background: 'white', borderRadius: 13, padding: 16, display: 'flex', flexDirection: 'column', gap: 14, boxShadow: '0 1px 1px rgba(0,0,0,0.04), 0 0 0 0.5px rgba(0,0,0,0.07)' }}>
                  <div
                    onClick={() => photoRef.current?.click()}
                    style={{
                      height: 190, borderRadius: 10, cursor: 'pointer', overflow: 'hidden', position: 'relative',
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
                  <div style={{ display: 'flex', alignItems: 'center', gap: 12, borderTop: '0.5px solid #f0f0f0', paddingTop: 14 }}>
                    <p style={{ fontSize: 15, color: '#1c1c1e', margin: 0, fontWeight: 400 }}>Berat Diterima</p>
                    <input
                      type="number" step="0.1" min="0"
                      value={form.weightReceived}
                      onChange={e => setForm(f => ({ ...f, weightReceived: e.target.value }))}
                      placeholder="0.0"
                      autoFocus
                      style={{ flex: 1, border: 'none', outline: 'none', textAlign: 'right', fontSize: 15, color: '#3c3c43', background: 'transparent', fontFamily: 'inherit' }}
                    />
                    <span style={{ fontSize: 15, color: '#8e8e93' }}>kg</span>
                  </div>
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
    </div>
  )
}
