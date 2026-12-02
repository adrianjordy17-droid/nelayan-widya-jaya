import { useState, useEffect, useMemo } from 'react'
import { supabase } from '../lib/supabase'
import { useAuth } from '../contexts/AuthContext'
import { ChevronLeft, ChevronRight, Calendar, Lock, Plus, X, Trash2 } from 'lucide-react'

const MONTH_NAMES = ['Januari','Februari','Maret','April','Mei','Juni','Juli','Agustus','September','Oktober','November','Desember']
function currentYM() { const n = new Date(); return `${n.getFullYear()}-${String(n.getMonth()+1).padStart(2,'0')}` }
function shiftMonth(ym, delta) { const [y,m]=ym.split('-').map(Number); const d=new Date(y,m-1+delta,1); return `${d.getFullYear()}-${String(d.getMonth()+1).padStart(2,'0')}` }
function fmtMonth(ym) { const [y,m]=ym.split('-').map(Number); return `${MONTH_NAMES[m-1]} ${y}` }
function fmtRp(n) { if (n == null) return 'Rp 0'; return 'Rp ' + Math.round(n).toLocaleString('id-ID') }
function fmtRpShort(n) { const a=Math.abs(n||0); if(a>=1e9) return `${n<0?'-':''}Rp ${(a/1e9).toFixed(1)}M`; if(a>=1e6) return `${n<0?'-':''}Rp ${(a/1e6).toFixed(1)}jt`; if(a>=1e3) return `${n<0?'-':''}Rp ${(a/1e3).toFixed(0)}rb`; return `${n<0?'-':''}Rp ${Math.round(a).toLocaleString('id-ID')}` }
function fmtTgl(d) { if(!d) return ''; return new Date(d+'T00:00:00').toLocaleDateString('id-ID', { day:'numeric', month:'short' }) }
function itemsTotal(items){ if(!Array.isArray(items)) return 0; return items.reduce((s,it)=>s+((Number(it.qty)||0)*(Number(it.price)||0)),0) }
function docTotal(d){ return d.total || itemsTotal(d.items) }
function sumAmt(arr){ return Array.isArray(arr) ? arr.reduce((a,x)=>a+(Number(x.amount)||0),0) : 0 }
function pengOf(f){ if (f && Array.isArray(f.expenses) && f.expenses.length) return sumAmt(f.expenses); return Number(f?.pengeluaran) || 0 }
function returOf(f){ if (f && Array.isArray(f.returItems) && f.returItems.length) return sumAmt(f.returItems); return Number(f?.retur) || 0 }

const card = { background:'#fff', borderRadius:16, padding:'16px 18px', boxShadow:'0 1px 3px rgba(0,0,0,0.07), 0 1px 2px rgba(0,0,0,0.04)' }
const numInput = { width:'100%', border:'1px solid #e5e5ea', borderRadius:8, padding:'7px 9px', fontSize:13, textAlign:'right', outline:'none', fontFamily:'inherit', color:'#1c1c1e', background:'#fff' }

function CostCell({ total, count, color, onClick }) {
  return (
    <div>
      <button onClick={onClick} style={{ width:'100%', display:'flex', alignItems:'center', justifyContent:'space-between', gap:6, border:'1px solid #e5e5ea', borderRadius:8, padding:'7px 9px', background:'#fff', cursor:'pointer', fontFamily:'inherit' }}>
        <span style={{ display:'flex', alignItems:'center', justifyContent:'center', width:18, height:18, borderRadius:5, background: color+'18', color, flexShrink:0 }}><Plus size={13} /></span>
        <span style={{ fontSize:13, fontWeight:600, color: total>0 ? '#1c1c1e' : '#c7c7cc', marginLeft:'auto' }}>{total>0 ? fmtRp(total) : 'Tambah'}</span>
      </button>
      {count>0 && <div style={{ fontSize:10, color:'#aeaeb2', textAlign:'right', marginTop:2 }}>{count} item</div>}
    </div>
  )
}

export default function Profit() {
  const { isRole } = useAuth()
  const isOwner = isRole('owner')

  const [month, setMonth] = useState(currentYM)
  const [sos, setSos] = useState([])
  const [grBySo, setGrBySo] = useState({})           // { so_id: total omset diterima dari GR }
  const [finance, setFinance] = useState({})         // { so_id: { modal, pengeluaran, expenses[], retur, returItems[] } }
  const [loading, setLoading] = useState(true)
  const [expEdit, setExpEdit] = useState(null)       // { id, name } editor pengeluaran
  const [expDraft, setExpDraft] = useState([])
  const [retEdit, setRetEdit] = useState(null)       // { id, name, items } editor retur
  const [retDraft, setRetDraft] = useState([])

  const monthStart = month + '-01'
  const monthEnd = shiftMonth(month, 1) + '-01'

  useEffect(() => { if (isOwner) load() }, [month, isOwner])

  async function load() {
    setLoading(true)
    const { data } = await supabase
      .from('documents')
      .select('id,type,date,client_name,number,ref_number,status,total,items')
      .in('type', ['SO', 'DO', 'GR'])
      .gte('date', monthStart).lt('date', monthEnd)
      .order('date', { ascending: false })
    const all = (data || []).filter(d => d.status !== 'cancelled')
    const list = all
      .filter(d => d.type === 'SO')
      .map(d => ({ id: d.id, date: (d.date || '').slice(0, 10), clientName: (d.client_name || '').trim() || 'Tanpa Nama', number: d.number || '', omset: docTotal(d), items: Array.isArray(d.items) ? d.items : [] }))
    setSos(list)

    // ── Omset diterima: telusuri tiap GR balik ke SO asalnya (GR→DO→SO lewat ref_number) ──
    const byNumber = {}
    all.forEach(d => { if (d.number) byNumber[d.number] = d })
    const numToSoId = {}
    list.forEach(s => { if (s.number) numToSoId[s.number] = s.id })
    const rootSoNumber = (doc, depth = 0) => {
      if (!doc || depth > 6) return null
      if (doc.type === 'SO') return doc.number
      if (!doc.ref_number) return null
      return rootSoNumber(byNumber[doc.ref_number], depth + 1)
    }
    const grMap = {}
    all.filter(d => d.type === 'GR').forEach(gr => {
      const soNo = rootSoNumber(gr)
      const soId = soNo ? numToSoId[soNo] : null
      if (soId) grMap[soId] = (grMap[soId] || 0) + docTotal(gr)
    })
    setGrBySo(grMap)

    const ids = list.map(s => s.id)
    const fmap = {}
    if (ids.length) {
      const { data: fin } = await supabase.from('so_finance').select('so_id,modal,pengeluaran,expenses,retur,retur_items').in('so_id', ids)
      ;(fin || []).forEach(r => { fmap[r.so_id] = {
        modal: r.modal != null ? String(r.modal) : '',
        pengeluaran: Number(r.pengeluaran) || 0,
        expenses: Array.isArray(r.expenses) ? r.expenses : [],
        retur: Number(r.retur) || 0,
        returItems: Array.isArray(r.retur_items) ? r.retur_items : [],
      } })
    }
    setFinance(fmap)
    setLoading(false)
  }

  function onEditModal(id, val) {
    setFinance(f => ({ ...f, [id]: { pengeluaran: 0, expenses: [], retur: 0, returItems: [], ...f[id], modal: val } }))
  }
  async function upsertRow(id, override) {
    const r = { modal: '', pengeluaran: 0, expenses: [], retur: 0, returItems: [], ...(finance[id] || {}), ...(override || {}) }
    const modal = r.modal !== '' && r.modal != null ? Number(r.modal) : 0
    const expenses = Array.isArray(r.expenses) ? r.expenses : []
    const returItems = Array.isArray(r.returItems) ? r.returItems : []
    const pengeluaran = expenses.length ? sumAmt(expenses) : (Number(r.pengeluaran) || 0)
    const retur = returItems.length ? sumAmt(returItems) : (Number(r.retur) || 0)
    await supabase.from('so_finance').upsert({ so_id: id, modal, pengeluaran, expenses, retur, retur_items: returItems }, { onConflict: 'so_id' })
  }

  // ── Editor Pengeluaran ──
  function openExp(row) {
    const cur = finance[row.id]?.expenses
    const seed = (cur && cur.length) ? cur.map(x => ({ label: x.label || '', amount: x.amount != null ? String(x.amount) : '' }))
      : (Number(finance[row.id]?.pengeluaran) > 0 ? [{ label: 'Pengeluaran', amount: String(finance[row.id].pengeluaran) }] : [{ label: '', amount: '' }])
    setExpDraft(seed)
    setExpEdit({ id: row.id, name: row.clientName })
  }
  async function saveExp() {
    if (!expEdit) return
    const cleaned = expDraft.map(x => ({ label: (x.label || '').trim(), amount: Number(x.amount) || 0 })).filter(x => x.label || x.amount)
    setFinance(f => ({ ...f, [expEdit.id]: { modal: '', retur: 0, returItems: [], ...f[expEdit.id], expenses: cleaned, pengeluaran: sumAmt(cleaned) } }))
    await upsertRow(expEdit.id, { expenses: cleaned })
    setExpEdit(null)
  }

  // ── Editor Retur ──
  function openRetur(row) {
    const cur = finance[row.id]?.returItems
    const seed = (cur && cur.length)
      ? cur.map(x => ({ name: x.name || '', qty: x.qty != null ? String(x.qty) : '', amount: x.amount != null ? String(x.amount) : '', reason: x.reason || '' }))
      : [{ name: '', qty: '', amount: '', reason: '' }]
    setRetDraft(seed)
    setRetEdit({ id: row.id, name: row.clientName, items: row.items || [] })
  }
  async function saveRetur() {
    if (!retEdit) return
    const cleaned = retDraft
      .map(x => ({ name: (x.name || '').trim(), qty: Number(x.qty) || 0, amount: Number(x.amount) || 0, reason: (x.reason || '').trim() }))
      .filter(x => x.name || x.amount || x.reason)
    setFinance(f => ({ ...f, [retEdit.id]: { modal: '', pengeluaran: 0, expenses: [], ...f[retEdit.id], returItems: cleaned, retur: sumAmt(cleaned) } }))
    await upsertRow(retEdit.id, { returItems: cleaned })
    setRetEdit(null)
  }

  const rows = useMemo(() => sos.map(s => {
    const f = finance[s.id]
    const modal = Number(f?.modal) || 0
    const peng = pengOf(f)
    const retur = returOf(f)
    const omsetGR = grBySo[s.id] || 0
    const hasGR = omsetGR > 0
    const basis = hasGR ? omsetGR : s.omset   // pakai omset diterima (GR) kalau barang sudah di-GR, kalau belum pakai omset PO
    const laba = basis - retur - modal - peng
    const margin = basis ? laba / basis * 100 : 0
    return { ...s, modal, peng, retur, omsetGR, hasGR, basis, laba, margin, expCount: (f?.expenses || []).length, retCount: (f?.returItems || []).length }
  }), [sos, finance, grBySo])

  const tot = rows.reduce((a, r) => ({ omset: a.omset + r.omset, omsetGR: a.omsetGR + r.omsetGR, basis: a.basis + r.basis, retur: a.retur + r.retur, modal: a.modal + r.modal, peng: a.peng + r.peng, laba: a.laba + r.laba }), { omset: 0, omsetGR: 0, basis: 0, retur: 0, modal: 0, peng: 0, laba: 0 })
  const netOmset = tot.basis - tot.retur
  const totMargin = tot.basis ? tot.laba / tot.basis * 100 : 0

  const perVendor = useMemo(() => {
    const m = {}
    rows.forEach(r => { if (!m[r.clientName]) m[r.clientName] = { name: r.clientName, omset: 0, omsetGR: 0, retur: 0, laba: 0, count: 0 }; m[r.clientName].omset += r.omset; m[r.clientName].omsetGR += r.omsetGR; m[r.clientName].retur += r.retur; m[r.clientName].laba += r.laba; m[r.clientName].count += 1 })
    return Object.values(m).sort((a, b) => b.omset - a.omset)
  }, [rows])

  if (!isOwner) {
    return (
      <div style={{ maxWidth: 420, margin: '60px auto', textAlign: 'center', color: '#8e8e93' }}>
        <Lock size={34} color="#c7c7cc" style={{ margin: '0 auto 12px', display: 'block' }} />
        <p style={{ fontSize: 16, fontWeight: 700, color: '#1c1c1e', margin: 0 }}>Khusus Owner</p>
        <p style={{ fontSize: 13, marginTop: 6 }}>Laporan laba &amp; margin hanya bisa dilihat oleh owner.</p>
      </div>
    )
  }

  const summary = [
    { label: 'Omset PO', value: fmtRpShort(tot.omset), color: '#007AFF' },
    { label: 'Diterima (GR)', value: fmtRpShort(tot.omsetGR), color: '#0EA5E9' },
    { label: 'Retur', value: fmtRpShort(tot.retur), color: '#AF52DE' },
    { label: 'Modal', value: fmtRpShort(tot.modal), color: '#FF9500' },
    { label: 'Pengeluaran', value: fmtRpShort(tot.peng), color: '#FF3B30' },
    { label: 'Laba Bersih', value: fmtRpShort(tot.laba), color: tot.laba >= 0 ? '#34C759' : '#FF3B30' },
  ]

  return (
    <div style={{ maxWidth: 860, margin: '0 auto', fontFamily: '-apple-system, BlinkMacSystemFont, system-ui, sans-serif' }}>

      <div style={{ marginBottom: 16 }}>
        <h1 style={{ fontSize: 22, fontWeight: 700, color: '#1c1c1e', margin: 0 }}>Laporan Laba &amp; Margin</h1>
        <p style={{ fontSize: 13, color: '#8e8e93', margin: '4px 0 0' }}>Laba pakai omset <b>diterima (GR)</b> bila barang sudah di-GR, kalau belum pakai omset PO. Dikurangi retur, modal &amp; pengeluaran per vendor. Khusus owner.</p>
      </div>

      <div style={{ ...card, marginBottom: 12, display: 'flex', alignItems: 'center', justifyContent: 'space-between', padding: '11px 16px' }}>
        <button onClick={() => setMonth(m => shiftMonth(m, -1))} style={{ background: 'none', border: 'none', cursor: 'pointer', color: '#8e8e93', padding: 4, display: 'flex' }}><ChevronLeft size={18} /></button>
        <div style={{ display: 'flex', alignItems: 'center', gap: 8 }}>
          <Calendar size={14} color="#007aff" />
          <span style={{ fontSize: 15, fontWeight: 700, color: '#1c1c1e' }}>{fmtMonth(month)}</span>
          {month === currentYM() && <span style={{ fontSize: 10, background: '#007aff', color: 'white', borderRadius: 20, padding: '2px 8px', fontWeight: 700 }}>Bulan Ini</span>}
        </div>
        <button onClick={() => setMonth(m => shiftMonth(m, 1))} disabled={month === currentYM()} style={{ background: 'none', border: 'none', cursor: month === currentYM() ? 'default' : 'pointer', color: month === currentYM() ? '#c7c7cc' : '#8e8e93', padding: 4, display: 'flex' }}><ChevronRight size={18} /></button>
      </div>

      <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fit, minmax(140px, 1fr))', gap: 10, marginBottom: 6 }}>
        {summary.map(s => (
          <div key={s.label} style={{ ...card, padding: '12px 14px' }}>
            <div style={{ fontSize: 11, color: '#8e8e93', fontWeight: 500 }}>{s.label}</div>
            <div style={{ fontSize: 16, fontWeight: 700, color: s.color, marginTop: 3, letterSpacing: -0.3 }}>{loading ? '–' : s.value}</div>
          </div>
        ))}
      </div>
      <div style={{ ...card, marginBottom: 12, display: 'flex', alignItems: 'center', justifyContent: 'space-between' }}>
        <div>
          <div style={{ fontSize: 13, color: '#8e8e93', fontWeight: 500 }}>Margin Profit (bulan ini)</div>
          <div style={{ fontSize: 11, color: '#aeaeb2', marginTop: 1 }}>Omset bersih {loading ? '–' : fmtRpShort(netOmset)} (setelah retur)</div>
        </div>
        <span style={{ fontSize: 22, fontWeight: 800, color: totMargin >= 0 ? '#34C759' : '#FF3B30' }}>{loading ? '–' : `${totMargin.toFixed(1)}%`}</span>
      </div>

      <div style={{ ...card, padding: 0, overflow: 'hidden', marginBottom: 16 }}>
        <div style={{ overflowX: 'auto' }}>
          <table style={{ width: '100%', borderCollapse: 'collapse', minWidth: 960 }}>
            <thead>
              <tr style={{ background: '#f8fafc', borderBottom: '1px solid #f0f0f0' }}>
                {['Vendor', 'Omset PO', 'Diterima (GR)', 'Retur', 'Modal', 'Pengeluaran', 'Laba', 'Margin'].map((h, i) => (
                  <th key={h} style={{ padding: '11px 14px', fontSize: 10.5, fontWeight: 600, color: '#8e8e93', textTransform: 'uppercase', letterSpacing: '0.05em', textAlign: i === 0 ? 'left' : 'right', whiteSpace: 'nowrap' }}>{h}</th>
                ))}
              </tr>
            </thead>
            <tbody>
              {loading ? (
                <tr><td colSpan={8} style={{ padding: '30px', textAlign: 'center', color: '#c7c7cc', fontSize: 13 }}>Memuat…</td></tr>
              ) : rows.length === 0 ? (
                <tr><td colSpan={8} style={{ padding: '40px 20px', textAlign: 'center', color: '#c7c7cc', fontSize: 13 }}>Belum ada SO di {fmtMonth(month)}.</td></tr>
              ) : rows.map((r, idx) => (
                <tr key={r.id} style={{ borderBottom: idx < rows.length - 1 ? '1px solid #f6f6f6' : 'none' }}>
                  <td style={{ padding: '10px 14px', minWidth: 150 }}>
                    <div style={{ fontSize: 13, fontWeight: 600, color: '#1c1c1e', overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap', maxWidth: 200 }}>{r.clientName}</div>
                    <div style={{ fontSize: 11, color: '#aeaeb2' }}>{r.number ? r.number + ' · ' : ''}{fmtTgl(r.date)}</div>
                  </td>
                  <td style={{ padding: '10px 14px', textAlign: 'right', fontSize: 13, fontWeight: 600, color: '#1c1c1e', whiteSpace: 'nowrap' }}>{fmtRp(r.omset)}</td>
                  <td style={{ padding: '10px 14px', textAlign: 'right', whiteSpace: 'nowrap' }}>
                    {r.hasGR
                      ? <span style={{ fontSize: 13, fontWeight: 700, color: '#0EA5E9' }}>{fmtRp(r.omsetGR)}</span>
                      : <span style={{ fontSize: 11, color: '#c7c7cc' }}>belum GR</span>}
                  </td>
                  <td style={{ padding: '8px 10px', width: 132 }}>
                    <CostCell total={r.retur} count={r.retCount} color="#AF52DE" onClick={() => openRetur(r)} />
                  </td>
                  <td style={{ padding: '8px 10px', width: 112 }}>
                    <input type="number" min="0" placeholder="0" value={finance[r.id]?.modal ?? ''}
                      onChange={e => onEditModal(r.id, e.target.value)} onBlur={() => upsertRow(r.id)} style={numInput} />
                  </td>
                  <td style={{ padding: '8px 10px', width: 140 }}>
                    <CostCell total={r.peng} count={r.expCount} color="#FF3B30" onClick={() => openExp(r)} />
                  </td>
                  <td style={{ padding: '10px 14px', textAlign: 'right', fontSize: 13, fontWeight: 700, color: r.laba >= 0 ? '#34C759' : '#FF3B30', whiteSpace: 'nowrap' }}>{fmtRp(r.laba)}</td>
                  <td style={{ padding: '10px 14px', textAlign: 'right', fontSize: 12.5, fontWeight: 600, color: r.margin >= 0 ? '#34C759' : '#FF3B30', whiteSpace: 'nowrap' }}>{r.omset ? `${r.margin.toFixed(0)}%` : '–'}</td>
                </tr>
              ))}
            </tbody>
            {!loading && rows.length > 0 && (
              <tfoot>
                <tr style={{ borderTop: '2px solid #1c1c1e', background: '#fafafa' }}>
                  <td style={{ padding: '12px 14px', fontSize: 13, fontWeight: 700, color: '#1c1c1e' }}>Total ({rows.length} SO)</td>
                  <td style={{ padding: '12px 14px', textAlign: 'right', fontSize: 13, fontWeight: 700, color: '#1c1c1e', whiteSpace: 'nowrap' }}>{fmtRp(tot.omset)}</td>
                  <td style={{ padding: '12px 14px', textAlign: 'right', fontSize: 13, fontWeight: 700, color: '#0EA5E9', whiteSpace: 'nowrap' }}>{fmtRp(tot.omsetGR)}</td>
                  <td style={{ padding: '12px 14px', textAlign: 'right', fontSize: 13, fontWeight: 700, color: '#AF52DE', whiteSpace: 'nowrap' }}>{fmtRp(tot.retur)}</td>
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

      {!loading && perVendor.length > 0 && (
        <div style={{ ...card, marginBottom: 20 }}>
          <div style={{ fontSize: 14, fontWeight: 700, color: '#1c1c1e', marginBottom: 12 }}>Rekap Laba per Vendor</div>
          {perVendor.map((v, i) => {
            const mg = v.omset ? v.laba / v.omset * 100 : 0
            return (
              <div key={v.name} style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', padding: '9px 0', borderBottom: i < perVendor.length - 1 ? '1px solid #f6f6f6' : 'none' }}>
                <div style={{ minWidth: 0 }}>
                  <div style={{ fontSize: 13, fontWeight: 600, color: '#1c1c1e', overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap' }}>{v.name}</div>
                  <div style={{ fontSize: 11, color: '#aeaeb2' }}>{v.count} SO · PO {fmtRpShort(v.omset)}{v.omsetGR > 0 ? ` · diterima ${fmtRpShort(v.omsetGR)}` : ''}{v.retur > 0 ? ` · retur ${fmtRpShort(v.retur)}` : ''}</div>
                </div>
                <div style={{ textAlign: 'right', flexShrink: 0, marginLeft: 12 }}>
                  <div style={{ fontSize: 13, fontWeight: 700, color: v.laba >= 0 ? '#34C759' : '#FF3B30' }}>{fmtRp(v.laba)}</div>
                  <div style={{ fontSize: 11, color: '#aeaeb2' }}>margin {mg.toFixed(0)}%</div>
                </div>
              </div>
            )
          })}
        </div>
      )}

      <p style={{ fontSize: 11.5, color: '#aeaeb2', textAlign: 'center', marginBottom: 30 }}>
        Laba = Omset (diterima/GR bila ada, kalau belum pakai PO) − Retur − Modal − Pengeluaran per vendor. Klik kolom Retur / Pengeluaran (ikon +) untuk rincian.
      </p>

      {/* ── MODAL: Rincian Pengeluaran ── */}
      {expEdit && (
        <div style={{ position: 'fixed', inset: 0, zIndex: 60, background: 'rgba(0,0,0,0.45)', display: 'flex', alignItems: 'center', justifyContent: 'center', padding: 16 }}>
          <div style={{ background: '#fff', borderRadius: 18, width: '100%', maxWidth: 460, maxHeight: '88vh', overflowY: 'auto', boxShadow: '0 20px 60px rgba(0,0,0,0.2)' }}>
            <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', padding: '16px 20px', borderBottom: '1px solid #f0f0f0', position: 'sticky', top: 0, background: '#fff' }}>
              <button onClick={() => setExpEdit(null)} style={{ background: 'none', border: 'none', cursor: 'pointer', color: '#8e8e93', padding: 0, display: 'flex' }}><X size={22} /></button>
              <div style={{ textAlign: 'center' }}>
                <p style={{ fontSize: 15, fontWeight: 700, color: '#1c1c1e', margin: 0 }}>Rincian Pengeluaran</p>
                <p style={{ fontSize: 11.5, color: '#8e8e93', margin: '1px 0 0' }}>{expEdit.name}</p>
              </div>
              <button onClick={saveExp} style={{ background: 'none', border: 'none', cursor: 'pointer', color: '#007AFF', fontSize: 15, fontWeight: 700, fontFamily: 'inherit' }}>Simpan</button>
            </div>
            <div style={{ padding: 16 }}>
              {expDraft.map((x, i) => (
                <div key={i} style={{ display: 'flex', gap: 8, alignItems: 'center', marginBottom: 8 }}>
                  <input value={x.label} onChange={e => setExpDraft(d => d.map((y, k) => k === i ? { ...y, label: e.target.value } : y))} placeholder="Keterangan (mis. Bensin)"
                    style={{ flex: 2, border: '1px solid #e5e5ea', borderRadius: 9, padding: '9px 11px', fontSize: 13.5, outline: 'none', fontFamily: 'inherit', color: '#1c1c1e' }} />
                  <input value={x.amount} onChange={e => setExpDraft(d => d.map((y, k) => k === i ? { ...y, amount: e.target.value } : y))} type="number" min="0" placeholder="0"
                    style={{ width: 110, border: '1px solid #e5e5ea', borderRadius: 9, padding: '9px 11px', fontSize: 13.5, textAlign: 'right', outline: 'none', fontFamily: 'inherit', color: '#1c1c1e' }} />
                  <button onClick={() => setExpDraft(d => d.filter((_, k) => k !== i))} style={{ background: 'none', border: 'none', color: '#FF3B30', cursor: 'pointer', padding: 4, display: 'flex', flexShrink: 0 }}><Trash2 size={16} /></button>
                </div>
              ))}
              <button onClick={() => setExpDraft(d => [...d, { label: '', amount: '' }])} style={{ display: 'flex', alignItems: 'center', gap: 6, background: '#eff6ff', color: '#007AFF', border: 'none', borderRadius: 10, padding: '10px 14px', fontSize: 13.5, fontWeight: 600, cursor: 'pointer', fontFamily: 'inherit', width: '100%', justifyContent: 'center', marginTop: 4 }}>
                <Plus size={16} /> Tambah Pengeluaran
              </button>
              <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', marginTop: 16, paddingTop: 14, borderTop: '1px solid #f0f0f0' }}>
                <span style={{ fontSize: 14, fontWeight: 600, color: '#1c1c1e' }}>Total Pengeluaran</span>
                <span style={{ fontSize: 18, fontWeight: 800, color: '#FF3B30' }}>{fmtRp(sumAmt(expDraft.map(x => ({ amount: x.amount }))))}</span>
              </div>
              <button onClick={saveExp} style={{ width: '100%', marginTop: 16, padding: 14, background: '#34C759', color: '#fff', border: 'none', borderRadius: 13, fontSize: 15, fontWeight: 700, cursor: 'pointer', fontFamily: 'inherit' }}>Simpan Pengeluaran</button>
            </div>
          </div>
        </div>
      )}

      {/* ── MODAL: Rincian Retur ── */}
      {retEdit && (
        <div style={{ position: 'fixed', inset: 0, zIndex: 60, background: 'rgba(0,0,0,0.45)', display: 'flex', alignItems: 'center', justifyContent: 'center', padding: 16 }}>
          <div style={{ background: '#fff', borderRadius: 18, width: '100%', maxWidth: 480, maxHeight: '88vh', overflowY: 'auto', boxShadow: '0 20px 60px rgba(0,0,0,0.2)' }}>
            <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', padding: '16px 20px', borderBottom: '1px solid #f0f0f0', position: 'sticky', top: 0, background: '#fff' }}>
              <button onClick={() => setRetEdit(null)} style={{ background: 'none', border: 'none', cursor: 'pointer', color: '#8e8e93', padding: 0, display: 'flex' }}><X size={22} /></button>
              <div style={{ textAlign: 'center' }}>
                <p style={{ fontSize: 15, fontWeight: 700, color: '#1c1c1e', margin: 0 }}>Rincian Retur</p>
                <p style={{ fontSize: 11.5, color: '#8e8e93', margin: '1px 0 0' }}>{retEdit.name}</p>
              </div>
              <button onClick={saveRetur} style={{ background: 'none', border: 'none', cursor: 'pointer', color: '#007AFF', fontSize: 15, fontWeight: 700, fontFamily: 'inherit' }}>Simpan</button>
            </div>
            <div style={{ padding: 16 }}>
              {retDraft.map((x, i) => (
                <div key={i} style={{ border: '1px solid #f0f0f0', borderRadius: 12, padding: 12, marginBottom: 10, position: 'relative' }}>
                  <button onClick={() => setRetDraft(d => d.filter((_, k) => k !== i))} style={{ position: 'absolute', top: 8, right: 8, background: 'none', border: 'none', color: '#FF3B30', cursor: 'pointer', padding: 2, display: 'flex' }}><Trash2 size={15} /></button>
                  <div style={{ display: 'flex', gap: 8, marginBottom: 8, paddingRight: 24 }}>
                    <input list={`items-${retEdit.id}`} value={x.name} onChange={e => setRetDraft(d => d.map((y, k) => k === i ? { ...y, name: e.target.value } : y))} placeholder="Nama barang"
                      style={{ flex: 2, border: '1px solid #e5e5ea', borderRadius: 9, padding: '8px 10px', fontSize: 13.5, outline: 'none', fontFamily: 'inherit', color: '#1c1c1e' }} />
                    <input value={x.qty} onChange={e => setRetDraft(d => d.map((y, k) => k === i ? { ...y, qty: e.target.value } : y))} type="number" min="0" placeholder="Qty"
                      style={{ width: 70, border: '1px solid #e5e5ea', borderRadius: 9, padding: '8px 10px', fontSize: 13.5, textAlign: 'right', outline: 'none', fontFamily: 'inherit', color: '#1c1c1e' }} />
                  </div>
                  <div style={{ display: 'flex', gap: 8 }}>
                    <input value={x.amount} onChange={e => setRetDraft(d => d.map((y, k) => k === i ? { ...y, amount: e.target.value } : y))} type="number" min="0" placeholder="Nilai retur (Rp)"
                      style={{ width: 150, border: '1px solid #e5e5ea', borderRadius: 9, padding: '8px 10px', fontSize: 13.5, textAlign: 'right', outline: 'none', fontFamily: 'inherit', color: '#1c1c1e' }} />
                    <input value={x.reason} onChange={e => setRetDraft(d => d.map((y, k) => k === i ? { ...y, reason: e.target.value } : y))} placeholder="Alasan (mis. rusak)"
                      style={{ flex: 1, border: '1px solid #e5e5ea', borderRadius: 9, padding: '8px 10px', fontSize: 13.5, outline: 'none', fontFamily: 'inherit', color: '#1c1c1e' }} />
                  </div>
                </div>
              ))}
              <datalist id={`items-${retEdit.id}`}>
                {(retEdit.items || []).map((it, i) => <option key={i} value={it.name} />)}
              </datalist>
              <button onClick={() => setRetDraft(d => [...d, { name: '', qty: '', amount: '', reason: '' }])} style={{ display: 'flex', alignItems: 'center', gap: 6, background: '#f6edfd', color: '#AF52DE', border: 'none', borderRadius: 10, padding: '10px 14px', fontSize: 13.5, fontWeight: 600, cursor: 'pointer', fontFamily: 'inherit', width: '100%', justifyContent: 'center', marginTop: 2 }}>
                <Plus size={16} /> Tambah Barang Retur
              </button>
              <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', marginTop: 16, paddingTop: 14, borderTop: '1px solid #f0f0f0' }}>
                <span style={{ fontSize: 14, fontWeight: 600, color: '#1c1c1e' }}>Total Retur</span>
                <span style={{ fontSize: 18, fontWeight: 800, color: '#AF52DE' }}>{fmtRp(sumAmt(retDraft.map(x => ({ amount: x.amount }))))}</span>
              </div>
              <button onClick={saveRetur} style={{ width: '100%', marginTop: 16, padding: 14, background: '#34C759', color: '#fff', border: 'none', borderRadius: 13, fontSize: 15, fontWeight: 700, cursor: 'pointer', fontFamily: 'inherit' }}>Simpan Retur</button>
            </div>
          </div>
        </div>
      )}
    </div>
  )
}
