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
function sumExpenses(arr){ return Array.isArray(arr) ? arr.reduce((a,x)=>a+(Number(x.amount)||0),0) : 0 }
function pengOf(f){ if (f && Array.isArray(f.expenses) && f.expenses.length) return sumExpenses(f.expenses); return Number(f?.pengeluaran) || 0 }

const card = { background:'#fff', borderRadius:16, padding:'16px 18px', boxShadow:'0 1px 3px rgba(0,0,0,0.07), 0 1px 2px rgba(0,0,0,0.04)' }
const numInput = { width:'100%', border:'1px solid #e5e5ea', borderRadius:8, padding:'7px 9px', fontSize:13, textAlign:'right', outline:'none', fontFamily:'inherit', color:'#1c1c1e', background:'#fff' }

export default function Profit() {
  const { isRole } = useAuth()
  const isOwner = isRole('owner')

  const [month, setMonth] = useState(currentYM)
  const [sos, setSos] = useState([])
  const [finance, setFinance] = useState({})         // { so_id: { modal(str), pengeluaran(num), expenses:[{label,amount}] } }
  const [loading, setLoading] = useState(true)
  const [expEdit, setExpEdit] = useState(null)       // { id, name } SO yg sedang diedit pengeluarannya
  const [draft, setDraft] = useState([])             // array {label, amount} untuk editor

  const monthStart = month + '-01'
  const monthEnd = shiftMonth(month, 1) + '-01'

  useEffect(() => { if (isOwner) load() }, [month, isOwner])

  async function load() {
    setLoading(true)
    const { data } = await supabase
      .from('documents')
      .select('id,date,client_name,number,status,total,items')
      .eq('type', 'SO')
      .gte('date', monthStart).lt('date', monthEnd)
      .order('date', { ascending: false })
    const list = (data || [])
      .filter(d => d.status !== 'cancelled')
      .map(d => ({ id: d.id, date: (d.date || '').slice(0, 10), clientName: (d.client_name || '').trim() || 'Tanpa Nama', number: d.number || '', omset: docTotal(d) }))
    setSos(list)

    const ids = list.map(s => s.id)
    const fmap = {}
    if (ids.length) {
      const { data: fin } = await supabase.from('so_finance').select('so_id,modal,pengeluaran,expenses').in('so_id', ids)
      ;(fin || []).forEach(r => { fmap[r.so_id] = { modal: r.modal != null ? String(r.modal) : '', pengeluaran: Number(r.pengeluaran) || 0, expenses: Array.isArray(r.expenses) ? r.expenses : [] } })
    }
    setFinance(fmap)
    setLoading(false)
  }

  function onEditModal(id, val) {
    setFinance(f => ({ ...f, [id]: { pengeluaran: 0, expenses: [], ...f[id], modal: val } }))
  }
  async function upsertRow(id, override) {
    const r = { modal: '', pengeluaran: 0, expenses: [], ...(finance[id] || {}), ...(override || {}) }
    const modal = r.modal !== '' && r.modal != null ? Number(r.modal) : 0
    const expenses = Array.isArray(r.expenses) ? r.expenses : []
    const pengeluaran = expenses.length ? sumExpenses(expenses) : (Number(r.pengeluaran) || 0)
    await supabase.from('so_finance').upsert({ so_id: id, modal, pengeluaran, expenses }, { onConflict: 'so_id' })
  }

  // ── Editor Pengeluaran ──
  function openExp(row) {
    const cur = finance[row.id]?.expenses
    const seed = (cur && cur.length) ? cur.map(x => ({ label: x.label || '', amount: x.amount != null ? String(x.amount) : '' }))
      : (Number(finance[row.id]?.pengeluaran) > 0 ? [{ label: 'Pengeluaran', amount: String(finance[row.id].pengeluaran) }] : [{ label: '', amount: '' }])
    setDraft(seed)
    setExpEdit({ id: row.id, name: row.clientName })
  }
  function draftSet(i, field, val) { setDraft(d => d.map((x, k) => k === i ? { ...x, [field]: val } : x)) }
  function draftAdd() { setDraft(d => [...d, { label: '', amount: '' }]) }
  function draftDel(i) { setDraft(d => d.filter((_, k) => k !== i)) }
  const draftTotal = sumExpenses(draft.map(x => ({ amount: x.amount })))
  async function saveExp() {
    if (!expEdit) return
    const cleaned = draft
      .map(x => ({ label: (x.label || '').trim(), amount: Number(x.amount) || 0 }))
      .filter(x => x.label || x.amount)
    setFinance(f => ({ ...f, [expEdit.id]: { modal: '', ...f[expEdit.id], expenses: cleaned, pengeluaran: sumExpenses(cleaned) } }))
    await upsertRow(expEdit.id, { expenses: cleaned })
    setExpEdit(null)
  }

  const rows = useMemo(() => sos.map(s => {
    const f = finance[s.id]
    const modal = Number(f?.modal) || 0
    const peng = pengOf(f)
    const laba = s.omset - modal - peng
    const margin = s.omset ? laba / s.omset * 100 : 0
    const expCount = Array.isArray(f?.expenses) ? f.expenses.length : 0
    return { ...s, modal, peng, laba, margin, expCount }
  }), [sos, finance])

  const tot = rows.reduce((a, r) => ({ omset: a.omset + r.omset, modal: a.modal + r.modal, peng: a.peng + r.peng, laba: a.laba + r.laba }), { omset: 0, modal: 0, peng: 0, laba: 0 })
  const totMargin = tot.omset ? tot.laba / tot.omset * 100 : 0

  const perVendor = useMemo(() => {
    const m = {}
    rows.forEach(r => { if (!m[r.clientName]) m[r.clientName] = { name: r.clientName, omset: 0, laba: 0, count: 0 }; m[r.clientName].omset += r.omset; m[r.clientName].laba += r.laba; m[r.clientName].count += 1 })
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
    { label: 'Omset', value: fmtRpShort(tot.omset), color: '#007AFF' },
    { label: 'Modal', value: fmtRpShort(tot.modal), color: '#FF9500' },
    { label: 'Pengeluaran', value: fmtRpShort(tot.peng), color: '#FF3B30' },
    { label: 'Laba Bersih', value: fmtRpShort(tot.laba), color: tot.laba >= 0 ? '#34C759' : '#FF3B30' },
  ]

  return (
    <div style={{ maxWidth: 820, margin: '0 auto', fontFamily: '-apple-system, BlinkMacSystemFont, system-ui, sans-serif' }}>

      <div style={{ marginBottom: 16 }}>
        <h1 style={{ fontSize: 22, fontWeight: 700, color: '#1c1c1e', margin: 0 }}>Laporan Laba &amp; Margin</h1>
        <p style={{ fontSize: 13, color: '#8e8e93', margin: '4px 0 0' }}>Omset per vendor (SO) + input modal &amp; rincian pengeluaran → laba &amp; margin per vendor. Khusus owner.</p>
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

      <div style={{ ...card, padding: 0, overflow: 'hidden', marginBottom: 16 }}>
        <div style={{ overflowX: 'auto' }}>
          <table style={{ width: '100%', borderCollapse: 'collapse', minWidth: 700 }}>
            <thead>
              <tr style={{ background: '#f8fafc', borderBottom: '1px solid #f0f0f0' }}>
                {['Vendor', 'Omset', 'Modal', 'Pengeluaran', 'Laba', 'Margin'].map((h, i) => (
                  <th key={h} style={{ padding: '11px 14px', fontSize: 10.5, fontWeight: 600, color: '#8e8e93', textTransform: 'uppercase', letterSpacing: '0.05em', textAlign: i === 0 ? 'left' : 'right', whiteSpace: 'nowrap' }}>{h}</th>
                ))}
              </tr>
            </thead>
            <tbody>
              {loading ? (
                <tr><td colSpan={6} style={{ padding: '30px', textAlign: 'center', color: '#c7c7cc', fontSize: 13 }}>Memuat…</td></tr>
              ) : rows.length === 0 ? (
                <tr><td colSpan={6} style={{ padding: '40px 20px', textAlign: 'center', color: '#c7c7cc', fontSize: 13 }}>Belum ada SO di {fmtMonth(month)}.</td></tr>
              ) : rows.map((r, idx) => (
                <tr key={r.id} style={{ borderBottom: idx < rows.length - 1 ? '1px solid #f6f6f6' : 'none' }}>
                  <td style={{ padding: '10px 14px', minWidth: 150 }}>
                    <div style={{ fontSize: 13, fontWeight: 600, color: '#1c1c1e', overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap', maxWidth: 200 }}>{r.clientName}</div>
                    <div style={{ fontSize: 11, color: '#aeaeb2' }}>{r.number ? r.number + ' · ' : ''}{fmtTgl(r.date)}</div>
                  </td>
                  <td style={{ padding: '10px 14px', textAlign: 'right', fontSize: 13, fontWeight: 600, color: '#1c1c1e', whiteSpace: 'nowrap' }}>{fmtRp(r.omset)}</td>
                  <td style={{ padding: '8px 10px', width: 116 }}>
                    <input type="number" min="0" placeholder="0" value={finance[r.id]?.modal ?? ''}
                      onChange={e => onEditModal(r.id, e.target.value)} onBlur={() => upsertRow(r.id)} style={numInput} />
                  </td>
                  <td style={{ padding: '8px 10px', width: 150 }}>
                    <button onClick={() => openExp(r)} style={{
                      width: '100%', display: 'flex', alignItems: 'center', justifyContent: 'space-between', gap: 6,
                      border: '1px solid #e5e5ea', borderRadius: 8, padding: '7px 9px', background: '#fff', cursor: 'pointer', fontFamily: 'inherit',
                    }}>
                      <span style={{ display: 'flex', alignItems: 'center', justifyContent: 'center', width: 18, height: 18, borderRadius: 5, background: '#eff6ff', color: '#007AFF', flexShrink: 0 }}><Plus size={13} /></span>
                      <span style={{ fontSize: 13, fontWeight: 600, color: r.peng > 0 ? '#1c1c1e' : '#c7c7cc', marginLeft: 'auto' }}>{r.peng > 0 ? fmtRp(r.peng) : 'Tambah'}</span>
                    </button>
                    {r.expCount > 0 && <div style={{ fontSize: 10, color: '#aeaeb2', textAlign: 'right', marginTop: 2 }}>{r.expCount} item</div>}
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
                  <div style={{ fontSize: 11, color: '#aeaeb2' }}>{v.count} SO · omset {fmtRpShort(v.omset)}</div>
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
        Laba = Omset − Modal − Pengeluaran per vendor. Klik kolom Pengeluaran (ikon +) untuk rincian (adm, karyawan, bensin, dll).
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
              {draft.map((x, i) => (
                <div key={i} style={{ display: 'flex', gap: 8, alignItems: 'center', marginBottom: 8 }}>
                  <input value={x.label} onChange={e => draftSet(i, 'label', e.target.value)} placeholder="Keterangan (mis. Bensin)"
                    style={{ flex: 2, border: '1px solid #e5e5ea', borderRadius: 9, padding: '9px 11px', fontSize: 13.5, outline: 'none', fontFamily: 'inherit', color: '#1c1c1e' }} />
                  <input value={x.amount} onChange={e => draftSet(i, 'amount', e.target.value)} type="number" min="0" placeholder="0"
                    style={{ width: 110, border: '1px solid #e5e5ea', borderRadius: 9, padding: '9px 11px', fontSize: 13.5, textAlign: 'right', outline: 'none', fontFamily: 'inherit', color: '#1c1c1e' }} />
                  <button onClick={() => draftDel(i)} style={{ background: 'none', border: 'none', color: '#FF3B30', cursor: 'pointer', padding: 4, display: 'flex', flexShrink: 0 }}><Trash2 size={16} /></button>
                </div>
              ))}

              <button onClick={draftAdd} style={{ display: 'flex', alignItems: 'center', gap: 6, background: '#eff6ff', color: '#007AFF', border: 'none', borderRadius: 10, padding: '10px 14px', fontSize: 13.5, fontWeight: 600, cursor: 'pointer', fontFamily: 'inherit', width: '100%', justifyContent: 'center', marginTop: 4 }}>
                <Plus size={16} /> Tambah Pengeluaran
              </button>

              <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', marginTop: 16, paddingTop: 14, borderTop: '1px solid #f0f0f0' }}>
                <span style={{ fontSize: 14, fontWeight: 600, color: '#1c1c1e' }}>Total Pengeluaran</span>
                <span style={{ fontSize: 18, fontWeight: 800, color: '#FF3B30' }}>{fmtRp(draftTotal)}</span>
              </div>

              <button onClick={saveExp} style={{ width: '100%', marginTop: 16, padding: 14, background: '#34C759', color: '#fff', border: 'none', borderRadius: 13, fontSize: 15, fontWeight: 700, cursor: 'pointer', fontFamily: 'inherit' }}>
                Simpan Pengeluaran
              </button>
            </div>
          </div>
        </div>
      )}
    </div>
  )
}
