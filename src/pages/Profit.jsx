import { useState, useEffect, useMemo } from 'react'
import { supabase } from '../lib/supabase'
import { useAuth } from '../contexts/AuthContext'
import { ChevronLeft, ChevronRight, Calendar, Lock, Plus } from 'lucide-react'

const MONTH_NAMES = ['Januari','Februari','Maret','April','Mei','Juni','Juli','Agustus','September','Oktober','November','Desember']
function currentYM() { const n = new Date(); return `${n.getFullYear()}-${String(n.getMonth()+1).padStart(2,'0')}` }
function shiftMonth(ym, delta) { const [y,m]=ym.split('-').map(Number); const d=new Date(y,m-1+delta,1); return `${d.getFullYear()}-${String(d.getMonth()+1).padStart(2,'0')}` }
function fmtMonth(ym) { const [y,m]=ym.split('-').map(Number); return `${MONTH_NAMES[m-1]} ${y}` }
function fmtRp(n) { if (n == null) return 'Rp 0'; return 'Rp ' + Math.round(n).toLocaleString('id-ID') }
function fmtRpShort(n) { const a=Math.abs(n||0); if(a>=1e9) return `${n<0?'-':''}Rp ${(a/1e9).toFixed(1)}M`; if(a>=1e6) return `${n<0?'-':''}Rp ${(a/1e6).toFixed(1)}jt`; if(a>=1e3) return `${n<0?'-':''}Rp ${(a/1e3).toFixed(0)}rb`; return `${n<0?'-':''}Rp ${Math.round(a).toLocaleString('id-ID')}` }
function fmtTgl(d) { if(!d) return ''; return new Date(d+'T00:00:00').toLocaleDateString('id-ID', { weekday:'short', day:'numeric', month:'short' }) }
function itemsTotal(items){ if(!Array.isArray(items)) return 0; return items.reduce((s,it)=>s+((Number(it.qty)||0)*(Number(it.price)||0)),0) }
function docTotal(d){ return d.total || itemsTotal(d.items) }

const card = { background:'#fff', borderRadius:16, padding:'16px 18px', boxShadow:'0 1px 3px rgba(0,0,0,0.07), 0 1px 2px rgba(0,0,0,0.04)' }
const numInput = { width:'100%', border:'1px solid #e5e5ea', borderRadius:8, padding:'7px 9px', fontSize:13, textAlign:'right', outline:'none', fontFamily:'inherit', color:'#1c1c1e', background:'#fff' }

export default function Profit() {
  const { isRole } = useAuth()
  const isOwner = isRole('owner')

  const [month, setMonth] = useState(currentYM)
  const [soByDate, setSoByDate] = useState({})     // { 'YYYY-MM-DD': { omset, count } }
  const [finance, setFinance] = useState({})        // { 'YYYY-MM-DD': { modal, pengeluaran } } (string saat diedit)
  const [loading, setLoading] = useState(true)
  const [addDate, setAddDate] = useState('')

  const monthStart = month + '-01'
  const monthEnd = shiftMonth(month, 1) + '-01'

  useEffect(() => { if (isOwner) load() }, [month, isOwner])

  async function load() {
    setLoading(true)
    // Omset per tanggal dari SO (kecuali batal)
    const { data: sos } = await supabase
      .from('documents')
      .select('date,status,total,items')
      .eq('type', 'SO')
      .gte('date', monthStart).lt('date', monthEnd)
    const agg = {}
    ;(sos || []).forEach(d => {
      if (d.status === 'cancelled') return
      const dt = (d.date || '').slice(0, 10)
      if (!dt) return
      if (!agg[dt]) agg[dt] = { omset: 0, count: 0 }
      agg[dt].omset += docTotal(d); agg[dt].count += 1
    })
    setSoByDate(agg)

    // Modal & pengeluaran per tanggal
    const { data: fin } = await supabase
      .from('daily_finance')
      .select('date,modal,pengeluaran')
      .gte('date', monthStart).lt('date', monthEnd)
    const fmap = {}
    ;(fin || []).forEach(r => { fmap[(r.date || '').slice(0,10)] = { modal: r.modal != null ? String(r.modal) : '', pengeluaran: r.pengeluaran != null ? String(r.pengeluaran) : '' } })
    setFinance(fmap)
    setLoading(false)
  }

  const dates = useMemo(() => {
    const set = new Set([...Object.keys(soByDate), ...Object.keys(finance)])
    return [...set].sort((a, b) => b.localeCompare(a))
  }, [soByDate, finance])

  function onEdit(date, field, val) {
    setFinance(f => ({ ...f, [date]: { modal: '', pengeluaran: '', ...f[date], [field]: val } }))
  }
  async function saveRow(date) {
    const r = finance[date] || {}
    const modal = r.modal !== '' && r.modal != null ? Number(r.modal) : 0
    const pengeluaran = r.pengeluaran !== '' && r.pengeluaran != null ? Number(r.pengeluaran) : 0
    await supabase.from('daily_finance').upsert({ date, modal, pengeluaran }, { onConflict: 'date' })
  }
  function addRow() {
    if (!addDate) return
    if (addDate.slice(0, 7) !== month) { alert('Pilih tanggal di bulan yang sedang dibuka.'); return }
    setFinance(f => ({ ...f, [addDate]: f[addDate] || { modal: '', pengeluaran: '' } }))
    setAddDate('')
  }

  const rows = dates.map(date => {
    const omset = soByDate[date]?.omset || 0
    const count = soByDate[date]?.count || 0
    const modal = Number(finance[date]?.modal) || 0
    const peng = Number(finance[date]?.pengeluaran) || 0
    const laba = omset - modal - peng
    const margin = omset ? laba / omset * 100 : 0
    return { date, omset, count, modal, peng, laba, margin }
  })

  const tot = rows.reduce((a, r) => ({
    omset: a.omset + r.omset, modal: a.modal + r.modal, peng: a.peng + r.peng, laba: a.laba + r.laba,
  }), { omset: 0, modal: 0, peng: 0, laba: 0 })
  const totMargin = tot.omset ? tot.laba / tot.omset * 100 : 0

  if (!isOwner) {
    return (
      <div style={{ maxWidth: 420, margin: '60px auto', textAlign: 'center', color: '#8e8e93' }}>
        <Lock size={34} color="#c7c7cc" style={{ margin: '0 auto 12px', display: 'block' }} />
        <p style={{ fontSize: 16, fontWeight: 700, color: '#1c1c1e', margin: 0 }}>Khusus Owner</p>
        <p style={{ fontSize: 13, marginTop: 6 }}>Laporan laba & margin hanya bisa dilihat oleh owner.</p>
      </div>
    )
  }

  const summary = [
    { label: 'Omset', value: fmtRpShort(tot.omset), color: '#007AFF' },
    { label: 'Modal', value: fmtRpShort(tot.modal), color: '#FF9500' },
    { label: 'Pengeluaran', value: fmtRpShort(tot.peng), color: '#FF3B30' },
    { label: 'Laba Bersih', value: fmtRpShort(tot.laba), color: tot.laba >= 0 ? '#34C759' : '#FF3B30' },
  ]

  return (
    <div style={{ maxWidth: 760, margin: '0 auto', fontFamily: '-apple-system, BlinkMacSystemFont, system-ui, sans-serif' }}>

      <div style={{ marginBottom: 16 }}>
        <h1 style={{ fontSize: 22, fontWeight: 700, color: '#1c1c1e', margin: 0 }}>Laporan Laba &amp; Margin</h1>
        <p style={{ fontSize: 13, color: '#8e8e93', margin: '4px 0 0' }}>Omset per tanggal + input modal &amp; pengeluaran → laba otomatis. Khusus owner.</p>
      </div>

      {/* Month Navigator */}
      <div style={{ ...card, marginBottom: 12, display: 'flex', alignItems: 'center', justifyContent: 'space-between', padding: '11px 16px' }}>
        <button onClick={() => setMonth(m => shiftMonth(m, -1))} style={{ background: 'none', border: 'none', cursor: 'pointer', color: '#8e8e93', padding: 4, display: 'flex' }}><ChevronLeft size={18} /></button>
        <div style={{ display: 'flex', alignItems: 'center', gap: 8 }}>
          <Calendar size={14} color="#007aff" />
          <span style={{ fontSize: 15, fontWeight: 700, color: '#1c1c1e' }}>{fmtMonth(month)}</span>
          {month === currentYM() && <span style={{ fontSize: 10, background: '#007aff', color: 'white', borderRadius: 20, padding: '2px 8px', fontWeight: 700 }}>Bulan Ini</span>}
        </div>
        <button onClick={() => setMonth(m => shiftMonth(m, 1))} disabled={month === currentYM()} style={{ background: 'none', border: 'none', cursor: month === currentYM() ? 'default' : 'pointer', color: month === currentYM() ? '#c7c7cc' : '#8e8e93', padding: 4, display: 'flex' }}><ChevronRight size={18} /></button>
      </div>

      {/* Summary */}
      <div style={{ display: 'grid', gridTemplateColumns: 'repeat(4, 1fr)', gap: 10, marginBottom: 6 }}>
        {summary.map(s => (
          <div key={s.label} style={{ ...card, padding: '12px 14px' }}>
            <div style={{ fontSize: 11, color: '#8e8e93', fontWeight: 500 }}>{s.label}</div>
            <div style={{ fontSize: 16, fontWeight: 700, color: s.color, marginTop: 3, letterSpacing: -0.3 }}>{loading ? '–' : s.value}</div>
          </div>
        ))}
      </div>
      <div style={{ ...card, marginBottom: 12, display: 'flex', alignItems: 'center', justifyContent: 'space-between' }}>
        <span style={{ fontSize: 13, color: '#8e8e93', fontWeight: 500 }}>Margin Profit (bulan ini)</span>
        <span style={{ fontSize: 20, fontWeight: 800, color: totMargin >= 0 ? '#34C759' : '#FF3B30' }}>{loading ? '–' : `${totMargin.toFixed(1)}%`}</span>
      </div>

      {/* Tambah tanggal (untuk hari tanpa SO, mis. pengeluaran saja) */}
      <div style={{ ...card, marginBottom: 12, display: 'flex', alignItems: 'center', gap: 10, padding: '10px 16px' }}>
        <span style={{ fontSize: 12.5, color: '#8e8e93', fontWeight: 500 }}>Tambah tanggal</span>
        <input type="date" value={addDate} min={monthStart} max={shiftMonth(month,1)+'-01'} onChange={e => setAddDate(e.target.value)} style={{ flex: 1, border: '1px solid #e5e5ea', borderRadius: 8, padding: '6px 9px', fontSize: 13, color: '#1c1c1e', fontFamily: 'inherit' }} />
        <button onClick={addRow} style={{ display: 'flex', alignItems: 'center', gap: 5, background: '#007AFF', color: '#fff', border: 'none', borderRadius: 9, padding: '7px 12px', fontSize: 13, fontWeight: 600, cursor: 'pointer' }}><Plus size={14} /> Tambah</button>
      </div>

      {/* Tabel per tanggal */}
      <div style={{ ...card, padding: 0, overflow: 'hidden', marginBottom: 20 }}>
        <div style={{ overflowX: 'auto' }}>
          <table style={{ width: '100%', borderCollapse: 'collapse', minWidth: 640 }}>
            <thead>
              <tr style={{ background: '#f8fafc', borderBottom: '1px solid #f0f0f0' }}>
                {['Tanggal', 'Omset', 'Modal', 'Pengeluaran', 'Laba', 'Margin'].map((h, i) => (
                  <th key={h} style={{ padding: '11px 14px', fontSize: 10.5, fontWeight: 600, color: '#8e8e93', textTransform: 'uppercase', letterSpacing: '0.05em', textAlign: i === 0 ? 'left' : 'right', whiteSpace: 'nowrap' }}>{h}</th>
                ))}
              </tr>
            </thead>
            <tbody>
              {loading ? (
                <tr><td colSpan={6} style={{ padding: '30px', textAlign: 'center', color: '#c7c7cc', fontSize: 13 }}>Memuat…</td></tr>
              ) : rows.length === 0 ? (
                <tr><td colSpan={6} style={{ padding: '40px 20px', textAlign: 'center', color: '#c7c7cc', fontSize: 13 }}>Belum ada omset / data di {fmtMonth(month)}.</td></tr>
              ) : rows.map((r, idx) => (
                <tr key={r.date} style={{ borderBottom: idx < rows.length - 1 ? '1px solid #f6f6f6' : 'none' }}>
                  <td style={{ padding: '10px 14px', whiteSpace: 'nowrap' }}>
                    <div style={{ fontSize: 13, fontWeight: 600, color: '#1c1c1e' }}>{fmtTgl(r.date)}</div>
                    {r.count > 0 && <div style={{ fontSize: 11, color: '#aeaeb2' }}>{r.count} SO</div>}
                  </td>
                  <td style={{ padding: '10px 14px', textAlign: 'right', fontSize: 13, fontWeight: 600, color: '#1c1c1e', whiteSpace: 'nowrap' }}>{fmtRp(r.omset)}</td>
                  <td style={{ padding: '8px 10px', width: 120 }}>
                    <input type="number" min="0" placeholder="0" value={finance[r.date]?.modal ?? ''}
                      onChange={e => onEdit(r.date, 'modal', e.target.value)} onBlur={() => saveRow(r.date)} style={numInput} />
                  </td>
                  <td style={{ padding: '8px 10px', width: 120 }}>
                    <input type="number" min="0" placeholder="0" value={finance[r.date]?.pengeluaran ?? ''}
                      onChange={e => onEdit(r.date, 'pengeluaran', e.target.value)} onBlur={() => saveRow(r.date)} style={numInput} />
                  </td>
                  <td style={{ padding: '10px 14px', textAlign: 'right', fontSize: 13, fontWeight: 700, color: r.laba >= 0 ? '#34C759' : '#FF3B30', whiteSpace: 'nowrap' }}>{fmtRp(r.laba)}</td>
                  <td style={{ padding: '10px 14px', textAlign: 'right', fontSize: 12.5, fontWeight: 600, color: r.margin >= 0 ? '#34C759' : '#FF3B30', whiteSpace: 'nowrap' }}>{r.omset ? `${r.margin.toFixed(0)}%` : '–'}</td>
                </tr>
              ))}
            </tbody>
            {!loading && rows.length > 0 && (
              <tfoot>
                <tr style={{ borderTop: '2px solid #1c1c1e', background: '#fafafa' }}>
                  <td style={{ padding: '12px 14px', fontSize: 13, fontWeight: 700, color: '#1c1c1e' }}>Total</td>
                  <td style={{ padding: '12px 14px', textAlign: 'right', fontSize: 13, fontWeight: 700, color: '#1c1c1e', whiteSpace: 'nowrap' }}>{fmtRp(tot.omset)}</td>
                  <td style={{ padding: '12px 14px', textAlign: 'right', fontSize: 13, fontWeight: 700, color: '#FF9500', whiteSpace: 'nowrap' }}>{fmtRp(tot.modal)}</td>
                  <td style={{ padding: '12px 14px', textAlign: 'right', fontSize: 13, fontWeight: 700, color: '#FF3B30', whiteSpace: 'nowrap' }}>{fmtRp(tot.peng)}</td>
                  <td style={{ padding: '12px 14px', textAlign: 'right', fontSize: 13, fontWeight: 800, color: tot.laba >= 0 ? '#34C759' : '#FF3B30', whiteSpace: 'nowrap' }}>{fmtRp(tot.laba)}</td>
                  <td style={{ padding: '12px 14px', textAlign: 'right', fontSize: 12.5, fontWeight: 700, color: totMargin >= 0 ? '#34C759' : '#FF3B30', whiteSpace: 'nowrap' }}>{totMargin.toFixed(0)}%</td>
                </tr>
              </tfoot>
            )}
          </table>
        </div>
      </div>

      <p style={{ fontSize: 11.5, color: '#aeaeb2', textAlign: 'center', marginBottom: 30 }}>
        Laba = Omset − Modal − Pengeluaran. Angka modal &amp; pengeluaran otomatis tersimpan saat kamu pindah dari kolomnya.
      </p>
    </div>
  )
}

