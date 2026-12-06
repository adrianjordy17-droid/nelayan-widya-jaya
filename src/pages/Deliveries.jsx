import { useState, useEffect, useRef } from 'react'
import { Camera, Check, X, Truck, Calendar, Package, Store, FileText, ChevronLeft, ChevronRight, CheckCircle2, Wallet } from 'lucide-react'
import { useAuth } from '../contexts/AuthContext'
import { supabase } from '../lib/supabase'

const FF = { fontFamily: "-apple-system, BlinkMacSystemFont, 'SF Pro Text', system-ui, sans-serif" }
const MONTH_NAMES = ['Januari','Februari','Maret','April','Mei','Juni','Juli','Agustus','September','Oktober','November','Desember']

function formatDate(str) { if (!str) return ''; return new Date(str + 'T00:00:00').toLocaleDateString('id-ID', { day:'numeric', month:'short', year:'numeric' }) }
function shiftDay(d, delta) { const dt=new Date(d+'T12:00:00'); dt.setDate(dt.getDate()+delta); return dt.toISOString().slice(0,10) }
function fmtDay(d) { if(!d) return ''; return new Date(d+'T12:00:00').toLocaleDateString('id-ID', { weekday:'short', day:'numeric', month:'short', year:'numeric' }) }
function fmtMonth(ym) { if(!ym) return 'Tanpa tanggal'; const [y,m]=ym.split('-').map(Number); return `${MONTH_NAMES[m-1]} ${y}` }
function itemsSummary(items) { if(!Array.isArray(items)||items.length===0) return '–'; return items.map(it=>`${it.qty ?? ''} ${it.unit||''} ${it.name||''}`.trim()).join(', ') }
function sumField(arr, field) { return Array.isArray(arr) ? arr.reduce((a,x)=>a+(Number(x[field])||0),0) : 0 }
function diffChip(diff) {
  const neg = diff < -0.0001
  const pos = diff > 0.0001
  const bg = neg ? '#fff0f0' : pos ? '#f0fff4' : '#f2f2f7'
  const col = neg ? '#ff3b30' : pos ? '#34c759' : '#8e8e93'
  const label = neg ? `susut ${Math.abs(diff).toFixed(1)}` : pos ? `lebih ${diff.toFixed(1)}` : '0'
  return { bg, col, label }
}

function dbToSo(r) {
  return { id:r.id, number:r.number, date:r.date, status:r.status, clientName:(r.client_name||'').trim()||'Tanpa Nama', items:r.items||[] }
}
function mapReport(r) {
  return {
    id: r.id,
    clientName: r.client_name,
    deliveryDate: r.delivery_date,
    weightSent: r.weight_sent,
    weightReceived: r.weight_received,
    photoReceivedUrl: r.photo_received_url,
    notes: r.notes,
    createdByName: r.created_by_name,
    soId: r.do_id || null,
    soRef: r.do_ref || '',
    items: Array.isArray(r.items) ? r.items : null,
    isComplete: r.is_complete == null ? null : r.is_complete === true,
    partials: Array.isArray(r.partials) ? r.partials : [],
    courierName: r.courier_name || '',
    admFee: r.adm_fee != null ? Number(r.adm_fee) : 0,
  }
}
// Laporan dianggap "lengkap/selesai": flag is_complete true, atau data lama (tanpa flag) yang sudah ada berat diterima.
function isReportComplete(r) { return !!r && (r.isComplete === true || (r.isComplete == null && r.weightReceived != null)) }

export default function Deliveries() {
  const { user, profile } = useAuth()
  const [sos, setSos] = useState([])
  const [reports, setReports] = useState([])
  const [view, setView] = useState('today')
  const [selectedDate, setSelectedDate] = useState(() => new Date().toISOString().slice(0, 10))
  const [active, setActive] = useState(null)
  const [detailReport, setDetailReport] = useState(null)
  const [form, setForm] = useState({ sent: {}, received: {}, photoFile: null, photoPreview: null, notes: '', step: 'keluar', courier: '', admFee: '' })
  const [saving, setSaving] = useState(false)
  const [saved, setSaved] = useState(false)
  const photoRef = useRef(null)

  useEffect(() => {
    supabase.from('documents').select('*').eq('type', 'SO').order('created_at', { ascending: false })
      .then(({ data }) => { if (data) setSos(data.map(dbToSo)) })
    supabase.from('delivery_reports').select('*').order('created_at', { ascending: false })
      .then(({ data }) => { if (data) setReports(data.map(mapReport)) })
  }, [])

  useEffect(() => {
    const t = setInterval(() => { const now = new Date().toISOString().slice(0, 10); if (now !== selectedDate) setSelectedDate(now) }, 60_000)
    return () => clearInterval(t)
  }, [selectedDate])

  const todayStr = new Date().toISOString().slice(0, 10)
  const isToday  = selectedDate === todayStr

  const daySOs = sos.filter(d => (d.date || '') === selectedDate && d.status !== 'cancelled')
  const reportBySo = {}
  reports.forEach(r => { if (r.soId) reportBySo[r.soId] = r })

  const receivedReports = reports
    .filter(r => r.weightReceived != null)
    .slice()
    .sort((a, b) => (b.deliveryDate || '').localeCompare(a.deliveryDate || ''))
  const byMonth = {}
  receivedReports.forEach(r => { const ym=(r.deliveryDate||'').slice(0,7); (byMonth[ym]=byMonth[ym]||[]).push(r) })
  const months = Object.keys(byMonth).sort().reverse()

  function handlePhoto(e) {
    const file = e.target.files?.[0]
    if (!file) return
    setForm(f => ({ ...f, photoFile: file, photoPreview: URL.createObjectURL(file) }))
    e.target.value = ''
  }

  function openSO(doc) {
    const existing = reportBySo[doc.id]
    const sentMap = {}, recMap = {}
    ;(doc.items || []).forEach((it, i) => {
      const prev = existing?.items?.find(x => x.name === it.name)
      sentMap[i] = prev && prev.sent != null ? String(prev.sent) : ''
      recMap[i] = prev && prev.received != null ? String(prev.received) : ''
    })
    // Step 1 "keluar" = input barang dibawa dari gudang; Step 2 "terima" = input barang diterima (setelah nota di tangan)
    const step = (existing && existing.weightSent != null) ? 'terima' : 'keluar'
    setForm({ sent: sentMap, received: recMap, photoFile: null, photoPreview: existing?.photoReceivedUrl || null, notes: existing?.notes || '', step, courier: existing?.courierName || '', admFee: existing?.admFee ? String(existing.admFee) : '' })
    setSaved(false)
    setActive(doc)
  }

  const activeItems = active ? (active.items || []) : []
  const totSent = activeItems.reduce((a, it, i) => { const v=parseFloat(form.sent[i]); return a+(isNaN(v)?0:v) }, 0)
  const totRecv = activeItems.reduce((a, it, i) => { const v=parseFloat(form.received[i]); return a+(isNaN(v)?0:v) }, 0)
  const totDiff = totRecv - totSent

  async function uploadPhoto(file, path) {
    try {
      await supabase.storage.from('delivery-photos').upload(path, file, { upsert: true })
      const { data } = supabase.storage.from('delivery-photos').getPublicUrl(path)
      return data?.publicUrl || null
    } catch { return null }
  }

  // finalize=true -> tandai lengkap (tidak partial lagi). Dari tahap terima.
  async function saveReceipt(finalize = false) {
    if (!active) return
    setSaving(true)
    try {
      const existing = reportBySo[active.id]
      const id = existing?.id || crypto.randomUUID()
      let photoUrl = existing?.photoReceivedUrl || null
      if (form.photoFile) photoUrl = await uploadPhoto(form.photoFile, `${id}/received.jpg`)

      const itemsArr = (active.items || []).map((it, i) => {
        const rs = form.sent[i], rr = form.received[i]
        const sent = rs !== '' && rs != null && !isNaN(parseFloat(rs)) ? parseFloat(rs) : null
        const received = rr !== '' && rr != null && !isNaN(parseFloat(rr)) ? parseFloat(rr) : null
        return { name: it.name || '', unit: it.unit || '', qty: it.qty ?? null, sent, received }
      })
      const anyRecv = itemsArr.some(x => x.received != null)
      const anySent = itemsArr.some(x => x.sent != null)
      const weightSent = anySent ? itemsArr.reduce((a, x) => a + (x.sent || 0), 0) : null
      const weightReceived = anyRecv ? itemsArr.reduce((a, x) => a + (x.received || 0), 0) : null

      if (form.step === 'keluar' && !anySent) { setSaving(false); alert('Isi dulu berat barang yang keluar dari gudang.'); return }
      if (form.step === 'terima' && !anyRecv) { setSaving(false); alert('Isi berat barang yang diterima (sesuai nota) dulu.'); return }

      const inTerima = form.step === 'terima'
      // is_complete: di tahap terima pakai tombol (finalize). Di tahap keluar, pertahankan status lama.
      const isComplete = inTerima ? finalize : (existing?.isComplete === true)
      // Catatan riwayat partial: tiap simpan di tahap terima dicatat 1 batch (snapshot berat diterima saat itu)
      const prevPartials = Array.isArray(existing?.partials) ? existing.partials : []
      const partials = inTerima
        ? [...prevPartials, {
            at: new Date().toISOString(),
            by: profile?.name || '',
            weight: weightReceived,
            final: finalize,
            items: itemsArr.filter(x => x.received != null).map(x => ({ name: x.name, received: x.received })),
          }]
        : prevPartials

      const row = {
        id,
        client_name: active.clientName,
        delivery_date: active.date || selectedDate,
        weight_sent: weightSent,
        weight_received: weightReceived,
        photo_received_url: photoUrl,
        notes: form.notes.trim() || null,
        created_by: user?.id,
        created_by_name: profile?.name || '',
        do_id: active.id,
        do_ref: active.number || null,
        items: itemsArr,
        is_complete: isComplete,
        partials,
        courier_name: form.courier.trim() || null,
        adm_fee: (form.admFee !== '' && !isNaN(parseFloat(form.admFee))) ? parseFloat(form.admFee) : null,
      }

      if (existing) {
        await supabase.from('delivery_reports').update({
          weight_sent: weightSent, weight_received: weightReceived,
          photo_received_url: photoUrl, notes: row.notes, items: itemsArr,
          is_complete: isComplete, partials,
          courier_name: row.courier_name, adm_fee: row.adm_fee,
        }).eq('id', id)
      } else {
        await supabase.from('delivery_reports').insert(row)
      }

      // Order jadi "Terkirim" di Dokumen HANYA saat sudah lengkap (bukan partial).
      // Tidak menurunkan status yang sudah lebih maju (GR/Invoice/dibayar).
      if (isComplete && anyRecv) {
        const done = ['delivered', 'received', 'paid', 'cancelled']
        if (active.status && !done.includes(active.status)) {
          await supabase.from('documents').update({ status: 'delivered' }).eq('id', active.id)
          setSos(prev => prev.map(s => s.id === active.id ? { ...s, status: 'delivered' } : s))
        }
        if (active.number) {
          await supabase.from('documents').update({ status: 'delivered' })
            .eq('type', 'DO').eq('ref_number', active.number)
            .not('status', 'in', '("delivered","received","paid","cancelled")')
        }
      }

      const mapped = mapReport(row)
      setReports(prev => { const others = prev.filter(r => r.id !== id); return [mapped, ...others] })
      setSaved(true)
      setTimeout(() => { setSaved(false); setActive(null) }, 900)
    } finally {
      setSaving(false)
    }
  }

  const doneCount = daySOs.filter(d => isReportComplete(reportBySo[d.id])).length

  const segBtn = (key, label) => (
    <button onClick={() => setView(key)} style={{
      flex: 1, padding: '9px 10px', border: 'none', cursor: 'pointer', ...FF,
      fontSize: 13.5, fontWeight: 600, borderRadius: 9,
      background: view === key ? 'white' : 'transparent',
      color: view === key ? '#007aff' : '#8e8e93',
      boxShadow: view === key ? '0 1px 2px rgba(0,0,0,0.12)' : 'none',
    }}>{label}</button>
  )

  return (
    <div style={{ maxWidth: 600, ...FF, display: 'flex', flexDirection: 'column', gap: 20 }}>

      <div>
        <h2 style={{ fontSize: 22, fontWeight: 700, color: '#1c1c1e', margin: 0 }}>Laporan Terima Barang</h2>
        <p style={{ fontSize: 13, color: '#8e8e93', margin: '4px 0 0' }}>
          Order (SO) hari itu muncul otomatis. Isi berat <b>gudang (kirim)</b> &amp; <b>diterima</b> per barang → susut/lebih ketahuan.
        </p>
      </div>

      <div style={{ display: 'flex', gap: 4, background: '#e9e9eb', borderRadius: 11, padding: 3 }}>
        {segBtn('today', 'Harian')}
        {segBtn('history', 'Riwayat')}
      </div>

      {/* ───────── HARIAN ───────── */}
      {view === 'today' && <>
        <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', background: 'white', borderRadius: 13, padding: '11px 16px', boxShadow: '0 1px 1px rgba(0,0,0,0.04), 0 0 0 0.5px rgba(0,0,0,0.07)' }}>
          <button onClick={() => setSelectedDate(d => shiftDay(d, -1))} style={{ background: 'none', border: 'none', cursor: 'pointer', color: '#8e8e93', padding: 4, display: 'flex' }}><ChevronLeft size={18} /></button>
          <div style={{ display: 'flex', alignItems: 'center', gap: 8 }}>
            <Calendar size={14} color="#007aff" />
            <span style={{ fontSize: 14, fontWeight: 600, color: '#1c1c1e' }}>{fmtDay(selectedDate)}</span>
            {isToday && <span style={{ fontSize: 10, background: '#007aff', color: 'white', borderRadius: 20, padding: '2px 8px', fontWeight: 700 }}>Hari Ini</span>}
          </div>
          <button onClick={() => setSelectedDate(d => shiftDay(d, 1))} disabled={isToday} style={{ background: 'none', border: 'none', cursor: isToday ? 'default' : 'pointer', color: isToday ? '#c7c7cc' : '#8e8e93', padding: 4, display: 'flex' }}><ChevronRight size={18} /></button>
        </div>

        {daySOs.length > 0 && (
          <div style={{ display: 'flex', alignItems: 'center', gap: 10, padding: '12px 16px', background: 'white', borderRadius: 13, boxShadow: '0 1px 1px rgba(0,0,0,0.04), 0 0 0 0.5px rgba(0,0,0,0.07)' }}>
            <div style={{ width: 38, height: 38, borderRadius: 10, flexShrink: 0, background: doneCount === daySOs.length ? '#f0fdf4' : '#eff6ff', display: 'flex', alignItems: 'center', justifyContent: 'center' }}>
              <CheckCircle2 size={18} color={doneCount === daySOs.length ? '#34c759' : '#007aff'} />
            </div>
            <div style={{ flex: 1 }}>
              <p style={{ fontSize: 14, fontWeight: 700, color: '#1c1c1e', margin: 0 }}>{doneCount}/{daySOs.length} vendor sudah diterima</p>
              <p style={{ fontSize: 12, color: '#8e8e93', margin: '2px 0 0' }}>{doneCount === daySOs.length ? 'Semua order hari ini selesai' : `${daySOs.length - doneCount} vendor belum diisi`}</p>
            </div>
          </div>
        )}

        {daySOs.length === 0 ? (
          <div style={{ background: 'white', borderRadius: 13, boxShadow: '0 1px 1px rgba(0,0,0,0.04), 0 0 0 0.5px rgba(0,0,0,0.07)', padding: '48px 24px', textAlign: 'center' }}>
            <Truck size={36} color="#c7c7cc" style={{ margin: '0 auto 12px', display: 'block' }} />
            <p style={{ color: '#8e8e93', fontSize: 15, margin: 0 }}>Belum ada order (SO) di tanggal ini</p>
            <p style={{ color: '#c7c7cc', fontSize: 13, marginTop: 4 }}>Order muncul otomatis begitu Sales Order dibuat</p>
          </div>
        ) : (
          <div style={{ background: 'white', borderRadius: 13, overflow: 'hidden', boxShadow: '0 1px 1px rgba(0,0,0,0.04), 0 0 0 0.5px rgba(0,0,0,0.07)' }}>
            {daySOs.map((d, idx) => {
              const rep = reportBySo[d.id]
              const complete = isReportComplete(rep)
              const partial = !complete && rep?.weightReceived != null      // sudah terima sebagian, belum lengkap
              const outOnly = !complete && !partial && rep?.weightSent != null   // barang keluar gudang, nunggu nota
              const diff = (complete && rep?.weightReceived != null && rep?.weightSent != null) ? rep.weightReceived - rep.weightSent : null
              const ch = diff != null ? diffChip(diff) : null
              return (
                <div key={d.id} onClick={() => openSO(d)} style={{ display: 'flex', alignItems: 'center', gap: 14, padding: '14px 16px', cursor: 'pointer', borderBottom: idx === daySOs.length - 1 ? 'none' : '0.5px solid #f0f0f0' }}>
                  <div style={{ width: 44, height: 44, borderRadius: 12, flexShrink: 0, background: complete ? 'linear-gradient(135deg, #34c759, #30d158)' : partial ? 'linear-gradient(135deg, #ff9500, #ffb340)' : outOnly ? 'linear-gradient(135deg, #007aff, #30b0ff)' : 'linear-gradient(135deg, #ff9500, #ff6b00)', display: 'flex', alignItems: 'center', justifyContent: 'center' }}>
                    {complete ? <Check size={20} color="white" strokeWidth={2.5} /> : <Store size={20} color="white" strokeWidth={1.8} />}
                  </div>
                  <div style={{ flex: 1, minWidth: 0 }}>
                    <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', marginBottom: 3 }}>
                      <p style={{ fontSize: 15, fontWeight: 600, color: '#1c1c1e', margin: 0, overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap' }}>{d.clientName}</p>
                      <p style={{ fontSize: 12, color: '#8e8e93', margin: 0, flexShrink: 0, marginLeft: 8 }}>{d.number}</p>
                    </div>
                    <p style={{ fontSize: 12.5, color: '#8e8e93', margin: 0, overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap' }}>{itemsSummary(d.items)}</p>
                    <div style={{ marginTop: 5, display: 'flex', gap: 6, alignItems: 'center', flexWrap: 'wrap' }}>
                      {complete ? (
                        <>
                          <span style={{ fontSize: 11.5, fontWeight: 600, padding: '2px 8px', borderRadius: 6, background: '#f0fdf4', color: '#1b7a5a' }}>
                            {rep.weightSent != null ? `${rep.weightSent} → ` : ''}{rep.weightReceived} kg
                          </span>
                          {ch && <span style={{ fontSize: 11, fontWeight: 600, padding: '2px 7px', borderRadius: 6, background: ch.bg, color: ch.col }}>{ch.label} kg</span>}
                        </>
                      ) : partial ? (
                        <span style={{ fontSize: 11.5, fontWeight: 600, padding: '2px 8px', borderRadius: 6, background: '#fff8e1', color: '#b45309' }}>
                          Partial · {rep.weightReceived} kg diterima{rep.partials?.length ? ` (${rep.partials.length}x)` : ''} · tap lanjutkan
                        </span>
                      ) : outOnly ? (
                        <span style={{ fontSize: 11.5, fontWeight: 600, padding: '2px 8px', borderRadius: 6, background: '#eff6ff', color: '#0366d6' }}>Barang keluar {rep.weightSent} kg · tunggu nota, tap isi terima</span>
                      ) : (
                        <span style={{ fontSize: 11.5, fontWeight: 600, padding: '2px 8px', borderRadius: 6, background: '#fff3e0', color: '#e65100' }}>Belum diisi · tap untuk isi</span>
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

      {/* ───────── RIWAYAT ───────── */}
      {view === 'history' && (
        receivedReports.length === 0 ? (
          <div style={{ background: 'white', borderRadius: 13, boxShadow: '0 1px 1px rgba(0,0,0,0.04), 0 0 0 0.5px rgba(0,0,0,0.07)', padding: '48px 24px', textAlign: 'center' }}>
            <Calendar size={36} color="#c7c7cc" style={{ margin: '0 auto 12px', display: 'block' }} />
            <p style={{ color: '#8e8e93', fontSize: 15, margin: 0 }}>Belum ada data terima barang</p>
            <p style={{ color: '#c7c7cc', fontSize: 13, marginTop: 4 }}>Data yang sudah diisi akan muncul &amp; terlacak di sini per bulan</p>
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
                  <div style={{ background: 'white', borderRadius: 13, overflow: 'hidden', boxShadow: '0 1px 1px rgba(0,0,0,0.04), 0 0 0 0.5px rgba(0,0,0,0.07)' }}>
                    {list.map((r, idx) => {
                      const diff = (r.weightReceived != null && r.weightSent != null) ? r.weightReceived - r.weightSent : null
                      const ch = diff != null ? diffChip(diff) : null
                      return (
                        <div key={r.id} onClick={() => setDetailReport(r)} style={{ display: 'flex', alignItems: 'center', gap: 14, padding: '13px 16px', cursor: 'pointer', borderBottom: idx === list.length - 1 ? 'none' : '0.5px solid #f0f0f0' }}>
                          <div style={{ width: 40, height: 40, borderRadius: 10, flexShrink: 0, overflow: 'hidden', background: r.photoReceivedUrl ? '#f0f0f0' : 'linear-gradient(135deg, #34c759, #30d158)', display: 'flex', alignItems: 'center', justifyContent: 'center' }}>
                            {r.photoReceivedUrl ? <img src={r.photoReceivedUrl} alt="" style={{ width: '100%', height: '100%', objectFit: 'cover' }} /> : <Check size={18} color="white" strokeWidth={2.5} />}
                          </div>
                          <div style={{ flex: 1, minWidth: 0 }}>
                            <p style={{ fontSize: 14.5, fontWeight: 600, color: '#1c1c1e', margin: 0, overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap' }}>{r.clientName}</p>
                            <p style={{ fontSize: 12, color: '#8e8e93', margin: '2px 0 0' }}>{formatDate(r.deliveryDate)}{r.soRef ? ` · ${r.soRef}` : ''}</p>
                          </div>
                          <div style={{ textAlign: 'right', flexShrink: 0 }}>
                            <div style={{ fontSize: 13.5, fontWeight: 700, color: '#1b7a5a' }}>{r.weightReceived} kg</div>
                            {ch && <div style={{ fontSize: 10.5, fontWeight: 600, color: ch.col }}>{ch.label} kg</div>}
                          </div>
                        </div>
                      )
                    })}
                  </div>
                </div>
              )
            })}
          </div>
        )
      )}

      {/* MODAL: Isi terima barang */}
      {active && (
        <div onClick={() => setActive(null)} style={{ position: 'fixed', inset: 0, zIndex: 50, background: 'rgba(0,0,0,0.45)', display: 'flex', alignItems: 'stretch', justifyContent: 'flex-end' }}>
          <div onClick={e => e.stopPropagation()} style={{ background: '#f2f2f7', width: '100%', maxWidth: 480, height: '100vh', overflowY: 'auto', boxShadow: '-8px 0 32px rgba(0,0,0,0.18)', animation: 'nwjSlideInRight 0.25s ease', ...FF }}>
            <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', padding: '16px 20px', borderBottom: '0.5px solid #d1d1d6', position: 'sticky', top: 0, background: '#f2f2f7', zIndex: 1 }}>
              <button onClick={() => setActive(null)} style={{ background: 'none', border: 'none', cursor: 'pointer', color: '#8e8e93', padding: 0 }}><X size={22} /></button>
              <p style={{ fontSize: 16, fontWeight: 700, color: '#1c1c1e', margin: 0 }}>Terima Barang</p>
              <button onClick={() => saveReceipt(false)} disabled={saving} style={{ background: 'none', border: 'none', cursor: saving ? 'not-allowed' : 'pointer', fontSize: 15, fontWeight: 600, padding: 0, ...FF, color: saved ? '#34c759' : '#007aff', display: 'flex', alignItems: 'center', gap: 4 }}>
                {saved ? <><Check size={15} /> Tersimpan</> : saving ? '...' : 'Simpan'}
              </button>
            </div>

            <div style={{ padding: '20px 16px', display: 'flex', flexDirection: 'column', gap: 24 }}>

              {/* Info Vendor */}
              <div style={{ background: 'white', borderRadius: 13, padding: '14px 16px', boxShadow: '0 1px 1px rgba(0,0,0,0.04), 0 0 0 0.5px rgba(0,0,0,0.07)', display: 'flex', alignItems: 'center', gap: 12 }}>
                <div style={{ width: 40, height: 40, borderRadius: 10, flexShrink: 0, background: '#fff8e1', display: 'flex', alignItems: 'center', justifyContent: 'center' }}>
                  <Package size={18} color="#ff9500" strokeWidth={1.9} />
                </div>
                <div style={{ flex: 1, minWidth: 0 }}>
                  <p style={{ fontSize: 15, fontWeight: 700, color: '#1c1c1e', margin: 0 }}>{active.clientName}</p>
                  <p style={{ fontSize: 12, color: '#8e8e93', margin: '2px 0 0' }}>{active.number} · {formatDate(active.date)}</p>
                </div>
              </div>

              {/* Foto */}
              <div>
                <p style={{ fontSize: 12, fontWeight: 600, color: '#6e6e73', textTransform: 'uppercase', letterSpacing: '0.06em', paddingLeft: 6, marginBottom: 8 }}>Foto Timbangan</p>
                <div style={{ background: 'white', borderRadius: 13, padding: 16, boxShadow: '0 1px 1px rgba(0,0,0,0.04), 0 0 0 0.5px rgba(0,0,0,0.07)' }}>
                  <div onClick={() => photoRef.current?.click()} style={{ height: 170, borderRadius: 10, cursor: 'pointer', overflow: 'hidden', position: 'relative', background: form.photoPreview ? 'transparent' : '#f2f2f7', border: form.photoPreview ? 'none' : '1.5px dashed #c7c7cc', display: 'flex', alignItems: 'center', justifyContent: 'center' }}>
                    {form.photoPreview
                      ? <img src={form.photoPreview} alt="terima" style={{ width: '100%', height: '100%', objectFit: 'cover' }} />
                      : <div style={{ textAlign: 'center' }}><Camera size={30} color="#c7c7cc" style={{ display: 'block', margin: '0 auto' }} /><p style={{ fontSize: 13, color: '#c7c7cc', marginTop: 10, marginBottom: 0 }}>Foto timbangan saat diterima</p></div>}
                    {form.photoPreview && <div style={{ position: 'absolute', bottom: 8, right: 8, background: 'rgba(0,0,0,0.55)', borderRadius: 7, padding: '5px 9px', display: 'flex', alignItems: 'center', gap: 4 }}><Camera size={12} color="white" /><span style={{ fontSize: 12, color: 'white' }}>Ganti</span></div>}
                  </div>
                  <input ref={photoRef} type="file" accept="image/*" capture="environment" onChange={handlePhoto} style={{ display: 'none' }} />
                </div>
              </div>

              {/* Timbang per item: 2 tahap — (1) barang keluar gudang, (2) barang diterima setelah nota */}
              <div>
                <div style={{ display: 'flex', gap: 6, background: '#e4e4e9', borderRadius: 11, padding: 3, marginBottom: 10 }}>
                  {[['keluar', '1 · Keluar Gudang'], ['terima', '2 · Terima (nota)']].map(([k, label]) => (
                    <button key={k} onClick={() => setForm(f => ({ ...f, step: k }))} style={{
                      flex: 1, padding: '9px 8px', border: 'none', cursor: 'pointer', ...FF, fontSize: 12.5, fontWeight: 600, borderRadius: 9,
                      background: form.step === k ? 'white' : 'transparent', color: form.step === k ? '#1c1c1e' : '#8e8e93',
                      boxShadow: form.step === k ? '0 1px 2px rgba(0,0,0,0.12)' : 'none',
                    }}>{label}</button>
                  ))}
                </div>
                <p style={{ fontSize: 11.5, color: '#8e8e93', paddingLeft: 6, marginTop: 0, marginBottom: 8 }}>
                  {form.step === 'keluar'
                    ? 'Isi berat barang yang dibawa keluar dari gudang dulu. Nanti balik ke sini untuk isi berat diterima pas nota sudah di tangan.'
                    : 'Kolom Terima = total diterima sejauh ini (sesuai nota). Kalau barang datang bertahap, isi sebagian lalu "Simpan Partial", nanti tinggal naikin angkanya. Klik "Selesai" kalau sudah lengkap.'}
                </p>
                <div style={{ background: 'white', borderRadius: 13, overflow: 'hidden', boxShadow: '0 1px 1px rgba(0,0,0,0.04), 0 0 0 0.5px rgba(0,0,0,0.07)' }}>
                  {activeItems.length === 0 && <div style={{ padding: '18px 16px', textAlign: 'center', color: '#8e8e93', fontSize: 13 }}>SO ini belum ada barang.</div>}
                  {activeItems.map((it, i) => {
                    const s = parseFloat(form.sent[i]); const r = parseFloat(form.received[i])
                    const diff = (!isNaN(s) && !isNaN(r)) ? r - s : null
                    const ch = diff != null ? diffChip(diff) : null
                    return (
                      <div key={i} style={{ padding: '12px 16px', borderBottom: i === activeItems.length - 1 ? 'none' : '0.5px solid #f0f0f0' }}>
                        <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'baseline', marginBottom: 8 }}>
                          <p style={{ fontSize: 14.5, fontWeight: 500, color: '#1c1c1e', margin: 0, overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap', maxWidth: '58%' }}>{it.name}</p>
                          <p style={{ fontSize: 11.5, color: '#8e8e93', margin: 0 }}>pesan {it.qty ?? '–'} {it.unit || ''}</p>
                        </div>
                        <div style={{ display: 'flex', gap: 8, alignItems: 'center' }}>
                          {form.step === 'keluar' ? (
                            <div style={{ flex: 1, display: 'flex', alignItems: 'center', gap: 6, background: '#f7f8fa', borderRadius: 9, padding: '6px 10px' }}>
                              <span style={{ fontSize: 11, color: '#8e8e93', fontWeight: 600 }}>Gudang</span>
                              <input type="number" step="0.1" min="0" value={form.sent[i] ?? ''} onChange={e => setForm(f => ({ ...f, sent: { ...f.sent, [i]: e.target.value } }))} placeholder="0.0" style={{ flex: 1, border: 'none', outline: 'none', textAlign: 'right', fontSize: 15, color: '#1c1c1e', background: 'transparent', fontFamily: 'inherit', minWidth: 0 }} />
                              <span style={{ fontSize: 12, color: '#8e8e93' }}>kg</span>
                            </div>
                          ) : (
                            <>
                              {/* Gudang: terkunci, nilainya dari tahap 1 */}
                              <div style={{ flexShrink: 0, display: 'flex', alignItems: 'center', gap: 5, background: '#f2f2f7', borderRadius: 9, padding: '7px 10px' }}>
                                <span style={{ fontSize: 11, color: '#8e8e93', fontWeight: 600 }}>Gudang</span>
                                <span style={{ fontSize: 14.5, fontWeight: 700, color: isNaN(s) ? '#c7c7cc' : '#1c1c1e' }}>{isNaN(s) ? '–' : s}</span>
                                <span style={{ fontSize: 11.5, color: '#8e8e93' }}>kg</span>
                              </div>
                              <div style={{ flex: 1, display: 'flex', alignItems: 'center', gap: 6, background: '#f0fdf4', borderRadius: 9, padding: '7px 12px', border: '1px solid #c9f0d6' }}>
                                <span style={{ fontSize: 11, color: '#1b7a5a', fontWeight: 600 }}>Terima</span>
                                <input type="number" step="0.1" min="0" value={form.received[i] ?? ''} onChange={e => setForm(f => ({ ...f, received: { ...f.received, [i]: e.target.value } }))} placeholder="0.0" style={{ flex: 1, border: 'none', outline: 'none', textAlign: 'right', fontSize: 16, fontWeight: 600, color: '#1c1c1e', background: 'transparent', fontFamily: 'inherit', minWidth: 0 }} />
                                <span style={{ fontSize: 12, color: '#8e8e93' }}>kg</span>
                              </div>
                            </>
                          )}
                        </div>
                        {form.step === 'terima' && (
                          <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', marginTop: 7, gap: 8 }}>
                            {(() => {
                              const ordered = it.qty
                              let label, bg, col
                              if (isNaN(r) || r <= 0) { label = 'Belum diterima'; bg = '#f2f2f7'; col = '#8e8e93' }
                              else if (ordered != null && r + 0.0001 < ordered) { label = `Partial · sisa ${+(ordered - r).toFixed(2)} ${it.unit || ''}`; bg = '#fff8e1'; col = '#b45309' }
                              else { label = 'Lengkap'; bg = '#f0fdf4'; col = '#1b7a5a' }
                              return <span style={{ fontSize: 11.5, fontWeight: 600, padding: '2px 8px', borderRadius: 6, background: bg, color: col }}>{label}</span>
                            })()}
                            {ch && <span style={{ fontSize: 11.5, fontWeight: 600, padding: '2px 8px', borderRadius: 6, background: ch.bg, color: ch.col }}>{ch.label} kg</span>}
                          </div>
                        )}
                      </div>
                    )
                  })}
                  {activeItems.length > 0 && (
                    <div style={{ padding: '12px 16px', borderTop: '0.5px solid #e5e5ea', background: '#fafafa', display: 'flex', alignItems: 'center', justifyContent: 'space-between' }}>
                      <p style={{ fontSize: 13.5, fontWeight: 600, color: '#1c1c1e', margin: 0 }}>
                        {form.step === 'keluar'
                          ? `Total gudang: ${totSent.toLocaleString('id-ID')} kg`
                          : `Total: ${totSent.toLocaleString('id-ID')} → ${totRecv.toLocaleString('id-ID')} kg`}
                      </p>
                      {form.step === 'terima' && (totSent > 0 || totRecv > 0) && (() => { const ch = diffChip(totDiff); return <span style={{ fontSize: 13, fontWeight: 700, color: ch.col }}>{ch.label} kg</span> })()}
                    </div>
                  )}
                </div>
              </div>

              {/* Pengiriman: karyawan pengirim + biaya adm (otomatis masuk Pengeluaran) */}
              <div>
                <p style={{ fontSize: 12, fontWeight: 600, color: '#6e6e73', textTransform: 'uppercase', letterSpacing: '0.06em', paddingLeft: 6, marginBottom: 8 }}>Pengiriman &amp; Adm</p>
                <div style={{ background: 'white', borderRadius: 13, boxShadow: '0 1px 1px rgba(0,0,0,0.04), 0 0 0 0.5px rgba(0,0,0,0.07)', overflow: 'hidden' }}>
                  <div style={{ display: 'flex', alignItems: 'center', gap: 12, padding: '12px 16px', borderBottom: '0.5px solid #f0f0f0' }}>
                    <div style={{ width: 30, height: 30, borderRadius: 8, background: '#007aff', display: 'flex', alignItems: 'center', justifyContent: 'center', flexShrink: 0 }}><Truck size={15} color="white" strokeWidth={1.9} /></div>
                    <input value={form.courier} onChange={e => setForm(f => ({ ...f, courier: e.target.value }))} placeholder="Nama karyawan yang kirim" style={{ flex: 1, border: 'none', outline: 'none', fontSize: 15, color: '#1c1c1e', background: 'transparent', fontFamily: 'inherit', minWidth: 0 }} />
                  </div>
                  <div style={{ display: 'flex', alignItems: 'center', gap: 12, padding: '12px 16px' }}>
                    <div style={{ width: 30, height: 30, borderRadius: 8, background: '#ff9500', display: 'flex', alignItems: 'center', justifyContent: 'center', flexShrink: 0 }}><Wallet size={15} color="white" strokeWidth={1.9} /></div>
                    <span style={{ fontSize: 14, color: '#8e8e93', fontWeight: 600 }}>Rp</span>
                    <input type="number" min="0" step="1000" value={form.admFee} onChange={e => setForm(f => ({ ...f, admFee: e.target.value }))} placeholder="Biaya adm pengiriman" style={{ flex: 1, border: 'none', outline: 'none', textAlign: 'right', fontSize: 15, fontWeight: 600, color: '#1c1c1e', background: 'transparent', fontFamily: 'inherit', minWidth: 0 }} />
                  </div>
                </div>
                <p style={{ fontSize: 11.5, color: '#8e8e93', paddingLeft: 6, margin: '8px 2px 0', lineHeight: 1.5 }}>
                  Biaya adm ini otomatis masuk ke halaman <b>Pengeluaran</b> (operasional kirim) — per vendor &amp; per tanggal.
                </p>
              </div>

              {/* Catatan */}
              <div>
                <p style={{ fontSize: 12, fontWeight: 600, color: '#6e6e73', textTransform: 'uppercase', letterSpacing: '0.06em', paddingLeft: 6, marginBottom: 8 }}>Catatan</p>
                <div style={{ background: 'white', borderRadius: 13, padding: '12px 16px', boxShadow: '0 1px 1px rgba(0,0,0,0.04), 0 0 0 0.5px rgba(0,0,0,0.07)', display: 'flex', alignItems: 'flex-start', gap: 12 }}>
                  <div style={{ width: 30, height: 30, borderRadius: 8, background: '#34c759', display: 'flex', alignItems: 'center', justifyContent: 'center', flexShrink: 0, marginTop: 2 }}><FileText size={15} color="white" strokeWidth={1.9} /></div>
                  <textarea value={form.notes} onChange={e => setForm(f => ({ ...f, notes: e.target.value }))} placeholder="Kondisi barang, penyebab susut, dll." rows={2} style={{ flex: 1, border: 'none', outline: 'none', fontSize: 15, color: '#3c3c43', background: 'transparent', fontFamily: 'inherit', resize: 'none', lineHeight: 1.5 }} />
                </div>
              </div>
            </div>

            <div style={{ padding: '0 16px 16px' }}>
              {form.step === 'keluar' ? (
                <>
                  <button onClick={() => saveReceipt(false)} disabled={saving} style={{ width: '100%', padding: '15px', background: saved ? '#28cd41' : '#007aff', border: 'none', borderRadius: 13, color: 'white', fontSize: 15, fontWeight: 600, cursor: saving ? 'not-allowed' : 'pointer', ...FF, display: 'flex', alignItems: 'center', justifyContent: 'center', gap: 8, transition: 'background 0.2s' }}>
                    {saved ? <><Check size={16} /> Tersimpan!</> : <><Store size={16} /> Simpan Barang Keluar Gudang</>}
                  </button>
                  <p style={{ fontSize: 11.5, color: '#8e8e93', textAlign: 'center', margin: '10px 4px 0', lineHeight: 1.5 }}>
                    Order belum jadi Terkirim sampai kamu isi tab <b>2 · Terima (nota)</b>.
                  </p>
                </>
              ) : (
                <>
                  <button onClick={() => saveReceipt(true)} disabled={saving} style={{ width: '100%', padding: '15px', background: saved ? '#28cd41' : '#34c759', border: 'none', borderRadius: 13, color: 'white', fontSize: 15, fontWeight: 600, cursor: saving ? 'not-allowed' : 'pointer', ...FF, display: 'flex', alignItems: 'center', justifyContent: 'center', gap: 8, transition: 'background 0.2s' }}>
                    {saved ? <><Check size={16} /> Tersimpan!</> : <><Check size={16} /> Selesai — Barang Lengkap</>}
                  </button>
                  <button onClick={() => saveReceipt(false)} disabled={saving} style={{ width: '100%', padding: '13px', marginTop: 10, background: '#fff8e1', border: '1px solid #ffe3a3', borderRadius: 13, color: '#b45309', fontSize: 14.5, fontWeight: 600, cursor: saving ? 'not-allowed' : 'pointer', ...FF, display: 'flex', alignItems: 'center', justifyContent: 'center', gap: 8 }}>
                    <Store size={15} /> Simpan Partial (masih ada sisa)
                  </button>
                  <p style={{ fontSize: 11.5, color: '#8e8e93', textAlign: 'center', margin: '10px 4px 0', lineHeight: 1.5 }}>
                    <b>Selesai</b> = barang lengkap → order jadi Terkirim &amp; bisa di-GR.<br/>
                    <b>Simpan Partial</b> = baru terima sebagian, bisa dilanjut lagi nanti (berapa kali pun).
                  </p>
                </>
              )}
            </div>
            <div style={{ height: 24 }} />
          </div>
        </div>
      )}

      {/* MODAL: Detail Riwayat */}
      {detailReport && (
        <div onClick={() => setDetailReport(null)} style={{ position: 'fixed', inset: 0, zIndex: 50, background: 'rgba(0,0,0,0.45)', display: 'flex', alignItems: 'stretch', justifyContent: 'flex-end' }}>
          <div onClick={e => e.stopPropagation()} style={{ background: '#f2f2f7', width: '100%', maxWidth: 480, height: '100vh', overflowY: 'auto', boxShadow: '-8px 0 32px rgba(0,0,0,0.18)', animation: 'nwjSlideInRight 0.25s ease', ...FF }}>
            <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', padding: '16px 20px', borderBottom: '0.5px solid #d1d1d6', position: 'sticky', top: 0, background: '#f2f2f7', zIndex: 1 }}>
              <p style={{ fontSize: 16, fontWeight: 700, color: '#1c1c1e', margin: 0 }}>{detailReport.clientName}</p>
              <button onClick={() => setDetailReport(null)} style={{ background: 'none', border: 'none', cursor: 'pointer', color: '#8e8e93', padding: 0 }}><X size={22} /></button>
            </div>

            <div style={{ padding: '20px 16px', display: 'flex', flexDirection: 'column', gap: 18 }}>
              <div style={{ height: 220, borderRadius: 13, background: '#e5e5ea', overflow: 'hidden', display: 'flex', alignItems: 'center', justifyContent: 'center' }}>
                {detailReport.photoReceivedUrl ? <img src={detailReport.photoReceivedUrl} alt="terima" style={{ width: '100%', height: '100%', objectFit: 'cover' }} /> : <Camera size={28} color="#c7c7cc" />}
              </div>

              {Array.isArray(detailReport.items) && detailReport.items.length > 0 && (
                <div style={{ background: 'white', borderRadius: 13, overflow: 'hidden', boxShadow: '0 1px 1px rgba(0,0,0,0.04), 0 0 0 0.5px rgba(0,0,0,0.07)' }}>
                  <div style={{ display: 'flex', padding: '9px 16px', background: '#fafafa', borderBottom: '0.5px solid #f0f0f0', fontSize: 10.5, fontWeight: 600, color: '#8e8e93', textTransform: 'uppercase', letterSpacing: '0.04em' }}>
                    <span style={{ flex: 1 }}>Barang</span><span style={{ width: 64, textAlign: 'right' }}>Gudang</span><span style={{ width: 64, textAlign: 'right' }}>Terima</span><span style={{ width: 74, textAlign: 'right' }}>Selisih</span>
                  </div>
                  {detailReport.items.map((it, i) => {
                    const diff = (it.received != null && it.sent != null) ? it.received - it.sent : null
                    const ch = diff != null ? diffChip(diff) : null
                    return (
                      <div key={i} style={{ display: 'flex', alignItems: 'center', padding: '10px 16px', borderBottom: i === detailReport.items.length - 1 ? 'none' : '0.5px solid #f0f0f0' }}>
                        <span style={{ flex: 1, fontSize: 13.5, color: '#1c1c1e', overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap' }}>{it.name}</span>
                        <span style={{ width: 64, textAlign: 'right', fontSize: 13, color: '#8e8e93' }}>{it.sent != null ? it.sent : '–'}</span>
                        <span style={{ width: 64, textAlign: 'right', fontSize: 13, fontWeight: 600, color: '#1c1c1e' }}>{it.received != null ? it.received : '–'}</span>
                        <span style={{ width: 74, textAlign: 'right', fontSize: 12, fontWeight: 600, color: ch ? ch.col : '#c7c7cc' }}>{ch ? ch.label : '–'}</span>
                      </div>
                    )
                  })}
                </div>
              )}

              <div style={{ display: 'grid', gridTemplateColumns: '1fr 1fr 1fr', gap: 10 }}>
                <div style={{ background: 'white', borderRadius: 13, padding: '12px 14px', textAlign: 'center', boxShadow: '0 1px 1px rgba(0,0,0,0.04), 0 0 0 0.5px rgba(0,0,0,0.07)' }}>
                  <div style={{ fontSize: 11, color: '#8e8e93' }}>Gudang</div>
                  <div style={{ fontSize: 17, fontWeight: 700, color: '#1c1c1e' }}>{detailReport.weightSent != null ? detailReport.weightSent : '–'}<span style={{ fontSize: 11, color: '#8e8e93' }}> kg</span></div>
                </div>
                <div style={{ background: 'white', borderRadius: 13, padding: '12px 14px', textAlign: 'center', boxShadow: '0 1px 1px rgba(0,0,0,0.04), 0 0 0 0.5px rgba(0,0,0,0.07)' }}>
                  <div style={{ fontSize: 11, color: '#8e8e93' }}>Diterima</div>
                  <div style={{ fontSize: 17, fontWeight: 700, color: '#1b7a5a' }}>{detailReport.weightReceived != null ? detailReport.weightReceived : '–'}<span style={{ fontSize: 11, color: '#8e8e93' }}> kg</span></div>
                </div>
                {(() => { const diff = (detailReport.weightReceived != null && detailReport.weightSent != null) ? detailReport.weightReceived - detailReport.weightSent : null; const ch = diff != null ? diffChip(diff) : null; return (
                  <div style={{ background: 'white', borderRadius: 13, padding: '12px 14px', textAlign: 'center', boxShadow: '0 1px 1px rgba(0,0,0,0.04), 0 0 0 0.5px rgba(0,0,0,0.07)' }}>
                    <div style={{ fontSize: 11, color: '#8e8e93' }}>Selisih</div>
                    <div style={{ fontSize: 17, fontWeight: 700, color: ch ? ch.col : '#c7c7cc' }}>{ch ? ch.label : '–'}<span style={{ fontSize: 11, color: '#8e8e93' }}> kg</span></div>
                  </div>
                ) })()}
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
    <div style={{ display: 'flex', alignItems: 'flex-start', justifyContent: 'space-between', padding: '12px 16px', borderBottom: last ? 'none' : '0.5px solid #f0f0f0' }}>
      <p style={{ fontSize: 15, color: '#8e8e93', margin: 0, flexShrink: 0 }}>{label}</p>
      <p style={{ fontSize: 15, color: '#1c1c1e', margin: 0, textAlign: 'right', maxWidth: '65%', lineHeight: 1.4 }}>{value || '–'}</p>
    </div>
  )
}
