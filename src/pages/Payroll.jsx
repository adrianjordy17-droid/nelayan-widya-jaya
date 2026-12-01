import { useState, useEffect, useMemo } from 'react'
import { supabase } from '../lib/supabase'
import { useAuth } from '../contexts/AuthContext'
import { ChevronLeft, ChevronRight, Calendar, Lock, Plus, X, Trash2, Users } from 'lucide-react'

const MONTH_NAMES = ['Januari','Februari','Maret','April','Mei','Juni','Juli','Agustus','September','Oktober','November','Desember']
function currentYM() { const n = new Date(); return `${n.getFullYear()}-${String(n.getMonth()+1).padStart(2,'0')}` }
function shiftMonth(ym, delta) { const [y,m]=ym.split('-').map(Number); const d=new Date(y,m-1+delta,1); return `${d.getFullYear()}-${String(d.getMonth()+1).padStart(2,'0')}` }
function fmtMonth(ym) { const [y,m]=ym.split('-').map(Number); return `${MONTH_NAMES[m-1]} ${y}` }
function fmtRp(n) { if (n == null) return 'Rp 0'; return 'Rp ' + Math.round(n).toLocaleString('id-ID') }
function fmtRpShort(n) { const a=Math.abs(n||0); if(a>=1e9) return `${n<0?'-':''}Rp ${(a/1e9).toFixed(1)}M`; if(a>=1e6) return `${n<0?'-':''}Rp ${(a/1e6).toFixed(1)}jt`; if(a>=1e3) return `${n<0?'-':''}Rp ${(a/1e3).toFixed(0)}rb`; return `${n<0?'-':''}Rp ${Math.round(a).toLocaleString('id-ID')}` }

const DED_TYPES = [
  { key: 'kasbon',   label: 'Kasbon',      color: '#FF9500' },
  { key: 'pinjaman', label: 'SP Pinjaman', color: '#5856D6' },
  { key: 'denda',    label: 'SP Denda',    color: '#FF3B30' },
]
const typeLabel = k => (DED_TYPES.find(t => t.key === k) || { label: k }).label
const typeColor = k => (DED_TYPES.find(t => t.key === k) || { color: '#8e8e93' }).color

const card = { background:'#fff', borderRadius:16, padding:'16px 18px', boxShadow:'0 1px 3px rgba(0,0,0,0.07), 0 1px 2px rgba(0,0,0,0.04)' }

export default function Payroll() {
  const { isRole } = useAuth()
  const canView = isRole('owner') || isRole('admin')

  const [month, setMonth] = useState(currentYM)
  const [employees, setEmployees] = useState([])
  const [salary, setSalary] = useState({})       // { emp_id: gaji }
  const [entries, setEntries] = useState({})      // { emp_id: [{type, amount, note}] }
  const [loading, setLoading] = useState(true)

  const [edit, setEdit] = useState(null)          // { id, name, jabatan }
  const [dGaji, setDGaji] = useState('')
  const [dRows, setDRows] = useState([])          // draft potongan [{type, amount, note}]
  const [saving, setSaving] = useState(false)

  useEffect(() => { if (canView) load() }, [month, canView])

  async function load() {
    setLoading(true)
    const { data: emps } = await supabase.from('employees').select('id,name,jabatan,role,active').eq('active', true).order('name')
    setEmployees(emps || [])
    const { data: sal } = await supabase.from('payroll_salary').select('employee_id,gaji').eq('month', month)
    const smap = {}; (sal || []).forEach(r => { smap[r.employee_id] = Number(r.gaji) || 0 })
    setSalary(smap)
    const { data: ent } = await supabase.from('payroll_entries').select('employee_id,type,amount,note').eq('month', month)
    const emap = {}; (ent || []).forEach(r => { (emap[r.employee_id] = emap[r.employee_id] || []).push({ type: r.type, amount: Number(r.amount) || 0, note: r.note || '' }) })
    setEntries(emap)
    setLoading(false)
  }

  function potonganOf(id) { return (entries[id] || []).reduce((a, x) => a + (Number(x.amount) || 0), 0) }
  function bersihOf(id) { return (Number(salary[id]) || 0) - potonganOf(id) }

  const tot = useMemo(() => {
    let gaji = 0, potongan = 0
    employees.forEach(e => { gaji += Number(salary[e.id]) || 0; potongan += potonganOf(e.id) })
    return { gaji, potongan, bersih: gaji - potongan }
  }, [employees, salary, entries])

  function openEmp(e) {
    setDGaji(salary[e.id] != null ? String(salary[e.id]) : '')
    setDRows((entries[e.id] || []).map(x => ({ type: x.type, amount: x.amount != null ? String(x.amount) : '', note: x.note || '' })))
    setEdit({ id: e.id, name: e.name, jabatan: e.jabatan || '' })
  }
  function dAdd(type) { setDRows(r => [...r, { type: type || 'kasbon', amount: '', note: '' }]) }
  function dSet(i, field, val) { setDRows(r => r.map((x, k) => k === i ? { ...x, [field]: val } : x)) }
  function dDel(i) { setDRows(r => r.filter((_, k) => k !== i)) }
  const dPotongan = dRows.reduce((a, x) => a + (Number(x.amount) || 0), 0)
  const dGajiNum = Number(dGaji) || 0
  const dBersih = dGajiNum - dPotongan

  async function saveEmp() {
    if (!edit) return
    setSaving(true)
    try {
      const gaji = Number(dGaji) || 0
      const cleaned = dRows.map(x => ({ type: x.type, amount: Number(x.amount) || 0, note: (x.note || '').trim() })).filter(x => x.amount || x.note)
      await supabase.from('payroll_salary').upsert({ employee_id: edit.id, month, gaji }, { onConflict: 'employee_id,month' })
      await supabase.from('payroll_entries').delete().eq('employee_id', edit.id).eq('month', month)
      if (cleaned.length) await supabase.from('payroll_entries').insert(cleaned.map(x => ({ employee_id: edit.id, month, type: x.type, amount: x.amount, note: x.note || null })))
      setSalary(s => ({ ...s, [edit.id]: gaji }))
      setEntries(en => ({ ...en, [edit.id]: cleaned }))
      setEdit(null)
    } finally { setSaving(false) }
  }

  if (!canView) {
    return (
      <div style={{ maxWidth: 420, margin: '60px auto', textAlign: 'center', color: '#8e8e93' }}>
        <Lock size={34} color="#c7c7cc" style={{ margin: '0 auto 12px', display: 'block' }} />
        <p style={{ fontSize: 16, fontWeight: 700, color: '#1c1c1e', margin: 0 }}>Akses Terbatas</p>
        <p style={{ fontSize: 13, marginTop: 6 }}>Gaji karyawan hanya untuk admin &amp; owner.</p>
      </div>
    )
  }

  const summary = [
    { label: 'Total Gaji', value: fmtRpShort(tot.gaji), color: '#007AFF' },
    { label: 'Total Potongan', value: fmtRpShort(tot.potongan), color: '#FF3B30' },
    { label: 'Total Dibayar', value: fmtRpShort(tot.bersih), color: '#34C759' },
  ]

  return (
    <div style={{ maxWidth: 760, margin: '0 auto', fontFamily: '-apple-system, BlinkMacSystemFont, system-ui, sans-serif' }}>

      <div style={{ marginBottom: 16 }}>
        <h1 style={{ fontSize: 22, fontWeight: 700, color: '#1c1c1e', margin: 0 }}>Gaji Karyawan</h1>
        <p style={{ fontSize: 13, color: '#8e8e93', margin: '4px 0 0' }}>Gaji pokok + potongan (kasbon, pinjaman, denda) → total akumulasi per karyawan.</p>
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

      <div style={{ display: 'grid', gridTemplateColumns: 'repeat(3, 1fr)', gap: 10, marginBottom: 12 }}>
        {summary.map(s => (
          <div key={s.label} style={{ ...card, padding: '12px 14px' }}>
            <div style={{ fontSize: 11, color: '#8e8e93', fontWeight: 500 }}>{s.label}</div>
            <div style={{ fontSize: 16, fontWeight: 700, color: s.color, marginTop: 3, letterSpacing: -0.3 }}>{loading ? '–' : s.value}</div>
          </div>
        ))}
      </div>

      <div style={{ ...card, padding: 0, overflow: 'hidden', marginBottom: 20 }}>
        {loading ? (
          <div style={{ padding: '40px', textAlign: 'center', color: '#c7c7cc', fontSize: 13 }}>Memuat…</div>
        ) : employees.length === 0 ? (
          <div style={{ padding: '48px 24px', textAlign: 'center', color: '#c7c7cc', fontSize: 13 }}>
            <Users size={34} color="#c7c7cc" style={{ margin: '0 auto 10px', display: 'block' }} />
            Belum ada karyawan aktif. Tambah di menu Karyawan.
          </div>
        ) : employees.map((e, idx) => {
          const gaji = Number(salary[e.id]) || 0
          const pot = potonganOf(e.id)
          const bersih = gaji - pot
          const count = (entries[e.id] || []).length
          return (
            <div key={e.id} onClick={() => openEmp(e)} style={{ display: 'flex', alignItems: 'center', gap: 14, padding: '13px 16px', cursor: 'pointer', borderBottom: idx < employees.length - 1 ? '0.5px solid #f0f0f0' : 'none' }}>
              <div style={{ width: 42, height: 42, borderRadius: '50%', flexShrink: 0, background: 'linear-gradient(135deg,#007AFF,#5856D6)', display: 'flex', alignItems: 'center', justifyContent: 'center', color: 'white', fontSize: 14, fontWeight: 700 }}>{(e.name || 'K').slice(0, 2).toUpperCase()}</div>
              <div style={{ flex: 1, minWidth: 0 }}>
                <div style={{ fontSize: 14, fontWeight: 600, color: '#1c1c1e', overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap' }}>{e.name}</div>
                <div style={{ fontSize: 11.5, color: '#8e8e93', marginTop: 1 }}>
                  {e.jabatan || e.role || '–'} · gaji {fmtRpShort(gaji)}{pot > 0 ? ` · potongan ${fmtRpShort(pot)}${count ? ` (${count})` : ''}` : ''}
                </div>
              </div>
              <div style={{ textAlign: 'right', flexShrink: 0 }}>
                <div style={{ fontSize: 15, fontWeight: 700, color: bersih >= 0 ? '#34C759' : '#FF3B30' }}>{fmtRp(bersih)}</div>
                <div style={{ fontSize: 10.5, color: '#aeaeb2' }}>akumulasi</div>
              </div>
            </div>
          )
        })}
      </div>

      {/* ── MODAL: Detail gaji karyawan ── */}
      {edit && (
        <div style={{ position: 'fixed', inset: 0, zIndex: 60, background: 'rgba(0,0,0,0.45)', display: 'flex', alignItems: 'flex-end', justifyContent: 'center' }}>
          <div style={{ background: '#f2f2f7', borderRadius: '20px 20px 0 0', width: '100%', maxWidth: 520, maxHeight: '92vh', overflowY: 'auto', fontFamily: 'inherit' }}>
            <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', padding: '16px 20px', borderBottom: '0.5px solid #d1d1d6', position: 'sticky', top: 0, background: '#f2f2f7', zIndex: 1 }}>
              <button onClick={() => setEdit(null)} style={{ background: 'none', border: 'none', cursor: 'pointer', color: '#8e8e93', padding: 0, display: 'flex' }}><X size={22} /></button>
              <div style={{ textAlign: 'center' }}>
                <p style={{ fontSize: 15, fontWeight: 700, color: '#1c1c1e', margin: 0 }}>{edit.name}</p>
                <p style={{ fontSize: 11.5, color: '#8e8e93', margin: '1px 0 0' }}>{edit.jabatan} · {fmtMonth(month)}</p>
              </div>
              <button onClick={saveEmp} disabled={saving} style={{ background: 'none', border: 'none', cursor: saving ? 'not-allowed' : 'pointer', color: '#007aff', fontSize: 15, fontWeight: 700, fontFamily: 'inherit' }}>{saving ? '...' : 'Simpan'}</button>
            </div>

            <div style={{ padding: '18px 16px', display: 'flex', flexDirection: 'column', gap: 18 }}>

              {/* Gaji Pokok */}
              <div style={{ ...card, display: 'flex', alignItems: 'center', justifyContent: 'space-between' }}>
                <span style={{ fontSize: 14, fontWeight: 600, color: '#1c1c1e' }}>Gaji Pokok</span>
                <div style={{ display: 'flex', alignItems: 'center', gap: 6 }}>
                  <span style={{ fontSize: 14, color: '#8e8e93' }}>Rp</span>
                  <input type="number" min="0" value={dGaji} onChange={e => setDGaji(e.target.value)} placeholder="0"
                    style={{ width: 150, border: '1px solid #e5e5ea', borderRadius: 9, padding: '8px 10px', fontSize: 15, fontWeight: 600, textAlign: 'right', outline: 'none', fontFamily: 'inherit', color: '#1c1c1e' }} />
                </div>
              </div>

              {/* Potongan */}
              <div>
                <p style={{ fontSize: 12, fontWeight: 600, color: '#6e6e73', textTransform: 'uppercase', letterSpacing: '0.06em', paddingLeft: 6, marginBottom: 8 }}>Potongan</p>
                <div style={{ ...card, padding: '12px 14px' }}>
                  {dRows.length === 0 && <p style={{ fontSize: 13, color: '#c7c7cc', margin: '0 0 10px', textAlign: 'center' }}>Belum ada potongan</p>}
                  {dRows.map((x, i) => (
                    <div key={i} style={{ border: '1px solid #f0f0f0', borderRadius: 11, padding: 10, marginBottom: 8, position: 'relative' }}>
                      <button onClick={() => dDel(i)} style={{ position: 'absolute', top: 7, right: 7, background: 'none', border: 'none', color: '#FF3B30', cursor: 'pointer', padding: 2, display: 'flex' }}><Trash2 size={14} /></button>
                      <div style={{ display: 'flex', gap: 8, marginBottom: 8, paddingRight: 22 }}>
                        <select value={x.type} onChange={e => dSet(i, 'type', e.target.value)} style={{ border: '1px solid #e5e5ea', borderRadius: 8, padding: '7px 8px', fontSize: 13, fontFamily: 'inherit', color: typeColor(x.type), fontWeight: 600 }}>
                          {DED_TYPES.map(t => <option key={t.key} value={t.key}>{t.label}</option>)}
                        </select>
                        <input value={x.amount} onChange={e => dSet(i, 'amount', e.target.value)} type="number" min="0" placeholder="Nominal"
                          style={{ flex: 1, border: '1px solid #e5e5ea', borderRadius: 8, padding: '7px 10px', fontSize: 13.5, textAlign: 'right', outline: 'none', fontFamily: 'inherit', color: '#1c1c1e' }} />
                      </div>
                      <input value={x.note} onChange={e => dSet(i, 'note', e.target.value)} placeholder="Keterangan (opsional)"
                        style={{ width: '100%', border: '1px solid #e5e5ea', borderRadius: 8, padding: '7px 10px', fontSize: 13, outline: 'none', fontFamily: 'inherit', color: '#1c1c1e', boxSizing: 'border-box' }} />
                    </div>
                  ))}
                  <div style={{ display: 'flex', gap: 6, flexWrap: 'wrap', marginTop: 2 }}>
                    {DED_TYPES.map(t => (
                      <button key={t.key} onClick={() => dAdd(t.key)} style={{ display: 'flex', alignItems: 'center', gap: 4, background: t.color + '18', color: t.color, border: 'none', borderRadius: 9, padding: '8px 12px', fontSize: 12.5, fontWeight: 600, cursor: 'pointer', fontFamily: 'inherit' }}>
                        <Plus size={13} /> {t.label}
                      </button>
                    ))}
                  </div>
                </div>
              </div>

              {/* Ringkasan */}
              <div style={{ ...card }}>
                {DED_TYPES.map(t => {
                  const sub = dRows.filter(r => r.type === t.key).reduce((a, r) => a + (Number(r.amount) || 0), 0)
                  if (!sub) return null
                  return (
                    <div key={t.key} style={{ display: 'flex', justifyContent: 'space-between', padding: '4px 0', fontSize: 13 }}>
                      <span style={{ color: '#8e8e93' }}>{t.label}</span>
                      <span style={{ color: t.color, fontWeight: 600 }}>− {fmtRp(sub)}</span>
                    </div>
                  )
                })}
                <div style={{ display: 'flex', justifyContent: 'space-between', padding: '6px 0', fontSize: 13.5, borderTop: dPotongan ? '0.5px solid #f0f0f0' : 'none', marginTop: dPotongan ? 6 : 0 }}>
                  <span style={{ color: '#8e8e93' }}>Total Potongan</span>
                  <span style={{ color: '#FF3B30', fontWeight: 700 }}>− {fmtRp(dPotongan)}</span>
                </div>
                <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'baseline', paddingTop: 10, marginTop: 8, borderTop: '2px solid #1c1c1e' }}>
                  <span style={{ fontSize: 15, fontWeight: 700, color: '#1c1c1e' }}>Total Akumulasi</span>
                  <span style={{ fontSize: 20, fontWeight: 800, color: dBersih >= 0 ? '#34C759' : '#FF3B30' }}>{fmtRp(dBersih)}</span>
                </div>
              </div>

              <button onClick={saveEmp} disabled={saving} style={{ width: '100%', padding: 14, background: saving ? '#c7c7cc' : '#34C759', color: '#fff', border: 'none', borderRadius: 13, fontSize: 15, fontWeight: 700, cursor: saving ? 'not-allowed' : 'pointer', fontFamily: 'inherit' }}>
                {saving ? 'Menyimpan…' : 'Simpan Gaji'}
              </button>
            </div>
            <div style={{ height: 20 }} />
          </div>
        </div>
      )}
    </div>
  )
}
