import { useState, useEffect } from 'react'
import { Users, UserCheck, Shield, Briefcase, Plus, Edit2, Trash2, X, Phone, Search, Wallet } from 'lucide-react'
import { supabase } from '../lib/supabase'
import { useAuth } from '../contexts/AuthContext'

const ROLE_CFG = {
  admin:  { bg: '#eff6ff', text: '#2563eb', label: 'Admin'  },
  staff:  { bg: '#f0fdf4', text: '#16a34a', label: 'Staff'  },
  driver: { bg: '#fff8e1', text: '#d97706', label: 'Driver' },
  gudang: { bg: '#f5f3ff', text: '#7c3aed', label: 'Gudang' },
}

const EMPTY_FORM = { name: '', jabatan: '', role: 'staff', phone: '', active: true }

const DED_TYPES = [
  { key: 'kasbon',   label: 'Kasbon',      color: '#f59e0b' },
  { key: 'pinjaman', label: 'SP Pinjaman', color: '#6366f1' },
  { key: 'denda',    label: 'SP Denda',    color: '#ef4444' },
]
const typeLabel = k => (DED_TYPES.find(t => t.key === k) || { label: k }).label
const typeColor = k => (DED_TYPES.find(t => t.key === k) || { color: '#64748b' }).color
const TENOR_OPTIONS = [1, 2, 3, 4, 5, 6, 7, 8, 9, 10]   // SP Pinjaman bisa dicicil 1x–10x
const MONTHS_ID = ['Jan','Feb','Mar','Apr','Mei','Jun','Jul','Agu','Sep','Okt','Nov','Des']
// Periode gajian = bulan dari tanggal 15 terakhir (gajian tiap tanggal 15)
function payrollPeriod(d = new Date()) {
  const y = d.getFullYear(), m = d.getMonth()
  if (d.getDate() >= 15) return `${y}-${String(m + 1).padStart(2, '0')}`
  const pd = new Date(y, m - 1, 1)
  return `${pd.getFullYear()}-${String(pd.getMonth() + 1).padStart(2, '0')}`
}
function periodDiff(startYM, nowYM) {   // jumlah periode dari start s/d now (inklusif)
  if (!startYM || !nowYM) return 0
  const [sy, sm] = startYM.split('-').map(Number)
  const [ny, nm] = nowYM.split('-').map(Number)
  return (ny - sy) * 12 + (nm - sm) + 1
}
function fmtPeriod(ym) { if (!ym) return ''; const [y, m] = ym.split('-').map(Number); return `${MONTHS_ID[m - 1]} ${y}` }
// Info cicilan SP Pinjaman untuk periode gajian berjalan
function loanInfo(x, nowYM) {
  const amt = Number(x.amount) || 0
  const tenor = Math.min(10, Math.max(1, Number(x.tenor) || 1))
  const start = x.startPeriod || nowYM
  const raw = periodDiff(start, nowYM)
  const within = raw >= 1 && raw <= tenor
  const paid = Math.min(Math.max(raw, 0), tenor)   // cicilan yang sudah/ sedang dipotong
  const perMonth = amt / tenor
  return { amt, tenor, start, perMonth, within, paid, sisa: Math.max(0, tenor - paid), thisMonth: within ? perMonth : 0, lunas: paid >= tenor && !within }
}
// Potongan yang kena di periode gajian ini: pinjaman = cicilan bulan ini (0 kalau belum mulai / sudah lunas), lainnya penuh
function dedMonthly(x, nowYM) {
  if (x.type === 'pinjaman') return loanInfo(x, nowYM).thisMonth
  return Number(x.amount) || 0
}
function fmtRp(n) { return 'Rp ' + Math.round(Number(n) || 0).toLocaleString('id-ID') }

const inputStyle = {
  width: '100%', border: '1.5px solid #e2e8f0', borderRadius: 10,
  padding: '10px 12px', fontSize: 14, outline: 'none',
  background: 'white', color: '#0f172a', fontFamily: 'inherit',
  boxSizing: 'border-box',
}

const labelStyle = { fontSize: 12, fontWeight: 600, color: '#64748b', display: 'block', marginBottom: 6 }

export default function Employees() {
  const { isRole } = useAuth()
  const canEdit = isRole('admin') || isRole('owner')

  const [employees, setEmployees]               = useState([])
  const [search, setSearch]                     = useState('')
  const [loading, setLoading]                   = useState(true)
  const [showAddModal, setShowAddModal]         = useState(false)
  const [showEditModal, setShowEditModal]       = useState(false)
  const [showDeleteConfirm, setShowDeleteConfirm] = useState(null)
  const [form, setForm]                         = useState(EMPTY_FORM)
  const [editId, setEditId]                     = useState(null)
  const [saving, setSaving]                     = useState(false)
  const [formError, setFormError]               = useState('')

  const [dedByEmp, setDedByEmp]   = useState({})   // { emp_id: [{type, amount, note}] }
  const [gajiModal, setGajiModal] = useState(null) // karyawan yg diedit gajinya
  const [gajiVal, setGajiVal]     = useState('')
  const [dedRows, setDedRows]     = useState([])   // draft potongan
  const [savingGaji, setSavingGaji] = useState(false)
  const nowYM = payrollPeriod()   // periode gajian berjalan (tanggal 15)

  useEffect(() => { loadEmployees() }, [])

  async function loadEmployees() {
    setLoading(true)
    const { data } = await supabase
      .from('employees')
      .select('id, name, jabatan, phone, role, active, gaji, created_at')
      .order('name')
    setEmployees(data || [])
    const { data: ded } = await supabase.from('employee_deductions').select('id,employee_id,type,amount,note,tenor,start_period')
    const map = {}
    ;(ded || []).forEach(r => { (map[r.employee_id] = map[r.employee_id] || []).push({ type: r.type, amount: Number(r.amount) || 0, note: r.note || '', tenor: Number(r.tenor) || 1, startPeriod: r.start_period || '' }) })
    setDedByEmp(map)
    setLoading(false)
  }

  function potonganOf(id) { return (dedByEmp[id] || []).reduce((a, x) => a + dedMonthly(x, nowYM), 0) }

  function openGaji(emp) {
    setGajiVal(emp.gaji != null ? String(emp.gaji) : '')
    setDedRows((dedByEmp[emp.id] || []).map(x => ({ type: x.type, amount: x.amount != null ? String(x.amount) : '', note: x.note || '', tenor: Number(x.tenor) || 1, startPeriod: x.startPeriod || nowYM })))
    setGajiModal(emp)
  }
  function dedAdd(type) { setDedRows(r => [...r, { type: type || 'kasbon', amount: '', note: '', tenor: 1, startPeriod: nowYM }]) }
  function dedSet(i, f, v) { setDedRows(r => r.map((x, k) => k === i ? { ...x, [f]: v } : x)) }
  function dedDel(i) { setDedRows(r => r.filter((_, k) => k !== i)) }
  const dedPotongan = dedRows.reduce((a, x) => a + dedMonthly(x, nowYM), 0)   // total potongan periode gajian ini (cicilan pinjaman = jatah bulan ini)
  const dedBersih = (Number(gajiVal) || 0) - dedPotongan

  async function saveGaji() {
    if (!gajiModal) return
    setSavingGaji(true)
    try {
      const gaji = Number(gajiVal) || 0
      const cleaned = dedRows.map(x => ({
        type: x.type,
        amount: Number(x.amount) || 0,
        note: (x.note || '').trim(),
        tenor: x.type === 'pinjaman' ? Math.min(10, Math.max(1, Number(x.tenor) || 1)) : 1,
        startPeriod: x.type === 'pinjaman' ? (x.startPeriod || nowYM) : null,
      })).filter(x => x.amount || x.note)
      await supabase.from('employees').update({ gaji }).eq('id', gajiModal.id)
      await supabase.from('employee_deductions').delete().eq('employee_id', gajiModal.id)
      if (cleaned.length) await supabase.from('employee_deductions').insert(cleaned.map(x => ({ employee_id: gajiModal.id, type: x.type, amount: x.amount, note: x.note || null, tenor: x.tenor, start_period: x.startPeriod })))
      setEmployees(es => es.map(e => e.id === gajiModal.id ? { ...e, gaji } : e))
      setDedByEmp(m => ({ ...m, [gajiModal.id]: cleaned }))
      setGajiModal(null)
    } finally { setSavingGaji(false) }
  }

  const filtered = employees.filter(e => {
    const q = search.toLowerCase()
    return (
      (e.name || '').toLowerCase().includes(q) ||
      (e.jabatan || '').toLowerCase().includes(q) ||
      (e.role || '').toLowerCase().includes(q) ||
      (e.phone || '').toLowerCase().includes(q)
    )
  })

  const totalAll   = employees.length
  const adminCount = employees.filter(e => e.role === 'admin').length
  const staffCount = employees.filter(e => e.role === 'staff').length
  const aktifCount = employees.filter(e => e.active).length

  const STATS = [
    { label: 'Total Karyawan', value: String(totalAll),   sub: 'terdaftar',      Icon: Users,     iconColor: '#2563eb', iconBg: '#eff6ff' },
    { label: 'Admin',          value: String(adminCount), sub: 'pengguna admin', Icon: Shield,    iconColor: '#7c3aed', iconBg: '#f5f3ff' },
    { label: 'Staff',          value: String(staffCount), sub: 'staff & driver', Icon: Briefcase, iconColor: '#d97706', iconBg: '#fff8e1' },
    { label: 'Aktif',          value: String(aktifCount), sub: 'karyawan aktif', Icon: UserCheck, iconColor: '#16a34a', iconBg: '#f0fdf4' },
  ]

  function openAdd() { setForm(EMPTY_FORM); setFormError(''); setShowAddModal(true) }

  function openEdit(emp) {
    setEditId(emp.id)
    setForm({ name: emp.name || '', jabatan: emp.jabatan || '', role: emp.role || 'staff', phone: emp.phone || '', active: emp.active ?? true })
    setFormError('')
    setShowEditModal(true)
  }

  async function handleAdd() {
    setFormError('')
    if (!form.name.trim()) { setFormError('Nama karyawan wajib diisi.'); return }
    setSaving(true)
    const { error } = await supabase.from('employees').insert({
      name: form.name.trim(), jabatan: form.jabatan.trim() || null,
      role: form.role, phone: form.phone.trim() || null, active: form.active,
    })
    setSaving(false)
    if (error) { setFormError(error.message); return }
    setShowAddModal(false)
    loadEmployees()
  }

  async function handleEdit() {
    setFormError('')
    if (!form.name.trim()) { setFormError('Nama karyawan wajib diisi.'); return }
    setSaving(true)
    const { error } = await supabase.from('employees').update({
      name: form.name.trim(), jabatan: form.jabatan.trim() || null,
      role: form.role, phone: form.phone.trim() || null, active: form.active,
    }).eq('id', editId)
    setSaving(false)
    if (error) { setFormError(error.message); return }
    setShowEditModal(false)
    setEditId(null)
    loadEmployees()
  }

  async function handleDelete(id) {
    await supabase.from('employees').delete().eq('id', id)
    setShowDeleteConfirm(null)
    loadEmployees()
  }

  function EmployeeModal({ title, onClose, onSave }) {
    return (
      <div style={{ position: 'fixed', inset: 0, zIndex: 50, background: 'rgba(0,0,0,0.4)', display: 'flex', alignItems: 'center', justifyContent: 'center', padding: 20 }}>
        <div style={{ background: 'white', borderRadius: 16, width: '100%', maxWidth: 440, boxShadow: '0 24px 60px rgba(0,0,0,0.18)', overflow: 'hidden' }}>
          <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', padding: '18px 20px 16px', borderBottom: '1px solid #f1f5f9' }}>
            <h3 style={{ fontSize: 16, fontWeight: 700, color: '#0f172a', margin: 0 }}>{title}</h3>
            <button onClick={onClose} style={{ background: 'none', border: 'none', cursor: 'pointer', color: '#94a3b8', padding: 4 }}><X size={18} /></button>
          </div>
          <div style={{ padding: '20px', display: 'flex', flexDirection: 'column', gap: 16 }}>
            {formError && (
              <div style={{ background: '#fef2f2', border: '1px solid #fecaca', borderRadius: 8, padding: '10px 14px' }}>
                <p style={{ fontSize: 13, color: '#dc2626', margin: 0 }}>{formError}</p>
              </div>
            )}
            <div>
              <label style={labelStyle}>Nama Lengkap *</label>
              <input type="text" placeholder="cth: Budi Santoso" value={form.name}
                onChange={e => setForm(f => ({ ...f, name: e.target.value }))} style={inputStyle} autoFocus />
            </div>
            <div>
              <label style={labelStyle}>Jabatan</label>
              <input type="text" placeholder="cth: Kepala Gudang" value={form.jabatan}
                onChange={e => setForm(f => ({ ...f, jabatan: e.target.value }))} style={inputStyle} />
            </div>
            <div>
              <label style={labelStyle}>Role</label>
              <select value={form.role} onChange={e => setForm(f => ({ ...f, role: e.target.value }))} style={inputStyle}>
                <option value="admin">Admin</option>
                <option value="staff">Staff</option>
                <option value="driver">Driver</option>
                <option value="gudang">Gudang</option>
              </select>
            </div>
            <div>
              <label style={labelStyle}>Nomor Telepon</label>
              <input type="tel" placeholder="cth: 08123456789" value={form.phone}
                onChange={e => setForm(f => ({ ...f, phone: e.target.value }))} style={inputStyle} />
            </div>
            <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', padding: '10px 12px', border: '1.5px solid #e2e8f0', borderRadius: 10 }}>
              <span style={{ fontSize: 14, color: '#0f172a' }}>Status Aktif</span>
              <div onClick={() => setForm(f => ({ ...f, active: !f.active }))}
                style={{ width: 44, height: 26, borderRadius: 26, background: form.active ? '#2563eb' : '#e2e8f0', cursor: 'pointer', position: 'relative', transition: 'background 0.2s ease', flexShrink: 0 }}>
                <div style={{ position: 'absolute', top: 3, left: form.active ? 21 : 3, width: 20, height: 20, borderRadius: '50%', background: 'white', boxShadow: '0 1px 4px rgba(0,0,0,0.22)', transition: 'left 0.2s ease' }} />
              </div>
            </div>
          </div>
          <div style={{ padding: '0 20px 20px', display: 'flex', gap: 10 }}>
            <button onClick={onClose} style={{ flex: 1, padding: '11px', borderRadius: 10, border: '1.5px solid #e2e8f0', background: 'white', fontSize: 14, fontWeight: 600, color: '#64748b', cursor: 'pointer', fontFamily: 'inherit' }}>Batal</button>
            <button onClick={onSave} disabled={saving}
              style={{ flex: 1, padding: '11px', borderRadius: 10, border: 'none', background: saving ? '#93c5fd' : '#2563eb', fontSize: 14, fontWeight: 600, color: 'white', cursor: saving ? 'not-allowed' : 'pointer', fontFamily: 'inherit' }}>
              {saving ? 'Menyimpan...' : 'Simpan'}
            </button>
          </div>
        </div>
      </div>
    )
  }

  return (
    <div style={{ display: 'flex', flexDirection: 'column', gap: 20, fontFamily: "-apple-system, BlinkMacSystemFont, 'SF Pro Text', system-ui, sans-serif" }}>

      <div style={{ display: 'grid', gridTemplateColumns: 'repeat(4,1fr)', gap: 14 }}>
        {STATS.map(({ label, value, sub, Icon, iconColor, iconBg }) => (
          <div key={label} style={{ background: 'white', borderRadius: 14, padding: '18px 20px', border: '1px solid #f1f5f9', boxShadow: '0 1px 3px rgba(15,23,42,0.06)' }}>
            <div style={{ display: 'flex', alignItems: 'flex-start', justifyContent: 'space-between', marginBottom: 12 }}>
              <p style={{ fontSize: 11.5, fontWeight: 500, color: '#64748b', margin: 0, lineHeight: 1.3 }}>{label}</p>
              <div style={{ width: 34, height: 34, borderRadius: 9, background: iconBg, display: 'flex', alignItems: 'center', justifyContent: 'center', flexShrink: 0 }}>
                <Icon size={16} color={iconColor} strokeWidth={2} />
              </div>
            </div>
            <p style={{ fontSize: 26, fontWeight: 800, color: '#0f172a', margin: '0 0 3px', lineHeight: 1, letterSpacing: '-0.02em' }}>{value}</p>
            <p style={{ fontSize: 11, color: '#94a3b8', margin: 0 }}>{sub}</p>
          </div>
        ))}
      </div>

      <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', gap: 12 }}>
        <div style={{ position: 'relative' }}>
          <Search size={14} style={{ position: 'absolute', left: 12, top: '50%', transform: 'translateY(-50%)', color: '#94a3b8' }} />
          <input value={search} onChange={e => setSearch(e.target.value)} placeholder="Cari karyawan..."
            style={{ border: '1.5px solid #e2e8f0', borderRadius: 10, padding: '8px 12px 8px 36px', fontSize: 13, outline: 'none', background: 'white', width: 240, color: '#0f172a', fontFamily: 'inherit' }} />
        </div>
        {canEdit && (
          <button onClick={openAdd} style={{ display: 'flex', alignItems: 'center', gap: 6, padding: '8px 16px', borderRadius: 10, border: 'none', background: '#2563eb', color: 'white', fontSize: 13, fontWeight: 600, cursor: 'pointer', fontFamily: 'inherit' }}>
            <Plus size={15} /> Tambah Karyawan
          </button>
        )}
      </div>

      <div style={{ background: 'white', borderRadius: 14, border: '1px solid #f1f5f9', boxShadow: '0 1px 3px rgba(15,23,42,0.06)', overflow: 'hidden' }}>
        <div style={{ overflowX: 'auto' }}>
          <table style={{ width: '100%', borderCollapse: 'collapse', fontSize: 13 }}>
            <thead>
              <tr style={{ background: '#f8fafc', borderBottom: '1px solid #f1f5f9' }}>
                {['Nama', 'Jabatan', 'Role', 'Telepon', 'Status', ...(canEdit ? ['Aksi'] : [])].map((h, i) => (
                  <th key={h} style={{ padding: '12px 16px', fontSize: 11, fontWeight: 600, color: '#94a3b8', textTransform: 'uppercase', letterSpacing: '0.06em', textAlign: i === (canEdit ? 5 : 4) ? 'center' : 'left' }}>{h}</th>
                ))}
              </tr>
            </thead>
            <tbody>
              {loading ? (
                <tr><td colSpan={canEdit ? 6 : 5} style={{ padding: '48px 16px', textAlign: 'center', color: '#94a3b8', fontSize: 13 }}>Memuat data...</td></tr>
              ) : filtered.length === 0 ? (
                <tr><td colSpan={canEdit ? 6 : 5} style={{ padding: '48px 16px', textAlign: 'center', color: '#94a3b8', fontSize: 13 }}>
                  {employees.length === 0 ? 'Belum ada karyawan. Klik "Tambah Karyawan" untuk menambahkan.' : 'Tidak ada karyawan yang cocok dengan pencarian.'}
                </td></tr>
              ) : filtered.map((emp, idx) => {
                const rc = ROLE_CFG[emp.role] || ROLE_CFG.staff
                return (
                  <tr key={emp.id} style={{ borderBottom: idx < filtered.length - 1 ? '1px solid #f8fafc' : 'none' }}
                    onMouseEnter={e => e.currentTarget.style.background = '#fafafa'}
                    onMouseLeave={e => e.currentTarget.style.background = 'transparent'}>
                    <td style={{ padding: '12px 16px' }}>
                      <div style={{ display: 'flex', alignItems: 'center', gap: 10 }}>
                        <div style={{ width: 34, height: 34, borderRadius: '50%', flexShrink: 0, background: `linear-gradient(135deg, ${rc.text}, ${rc.text}88)`, display: 'flex', alignItems: 'center', justifyContent: 'center', fontSize: 13, fontWeight: 700, color: 'white' }}>
                          {(emp.name || '?')[0].toUpperCase()}
                        </div>
                        <div>
                          <div style={{ fontWeight: 600, color: '#0f172a' }}>{emp.name}</div>
                          {(emp.gaji > 0 || potonganOf(emp.id) > 0) && (
                            <div style={{ fontSize: 11, color: '#94a3b8', marginTop: 1 }}>Gaji bersih: {fmtRp((emp.gaji || 0) - potonganOf(emp.id))}</div>
                          )}
                        </div>
                      </div>
                    </td>
                    <td style={{ padding: '12px 16px', color: '#64748b', fontSize: 13 }}>{emp.jabatan || <span style={{ color: '#cbd5e1' }}>–</span>}</td>
                    <td style={{ padding: '12px 16px' }}>
                      <span style={{ fontSize: 11.5, fontWeight: 600, padding: '3px 10px', borderRadius: 99, background: rc.bg, color: rc.text }}>{rc.label}</span>
                    </td>
                    <td style={{ padding: '12px 16px' }}>
                      {emp.phone ? (
                        <div style={{ display: 'flex', alignItems: 'center', gap: 5 }}>
                          <Phone size={12} color="#94a3b8" />
                          <span style={{ fontSize: 13, color: '#64748b' }}>{emp.phone}</span>
                        </div>
                      ) : <span style={{ color: '#cbd5e1' }}>–</span>}
                    </td>
                    <td style={{ padding: '12px 16px' }}>
                      <span style={{ fontSize: 11.5, fontWeight: 600, padding: '3px 10px', borderRadius: 99, background: emp.active ? '#f0fdf4' : '#f8fafc', color: emp.active ? '#16a34a' : '#94a3b8', border: `1px solid ${emp.active ? '#bbf7d0' : '#e2e8f0'}` }}>
                        {emp.active ? 'Aktif' : 'Nonaktif'}
                      </span>
                    </td>
                    {canEdit && (
                      <td style={{ padding: '12px 16px', textAlign: 'center' }}>
                        <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'center', gap: 2 }}>
                          <button onClick={() => openGaji(emp)} title="Gaji & Potongan"
                            style={{ background: 'none', border: 'none', cursor: 'pointer', color: '#16a34a', padding: 6, borderRadius: 6, lineHeight: 0 }}
                            onMouseEnter={e => e.currentTarget.style.background = '#f0fdf4'}
                            onMouseLeave={e => e.currentTarget.style.background = 'none'}>
                            <Wallet size={14} />
                          </button>
                          <button onClick={() => openEdit(emp)}
                            style={{ background: 'none', border: 'none', cursor: 'pointer', color: '#94a3b8', padding: 6, borderRadius: 6, lineHeight: 0 }}
                            onMouseEnter={e => e.currentTarget.style.background = '#f1f5f9'}
                            onMouseLeave={e => e.currentTarget.style.background = 'none'}>
                            <Edit2 size={14} />
                          </button>
                          <button onClick={() => setShowDeleteConfirm(emp.id)}
                            style={{ background: 'none', border: 'none', cursor: 'pointer', color: '#f87171', padding: 6, borderRadius: 6, lineHeight: 0 }}
                            onMouseEnter={e => e.currentTarget.style.background = '#fef2f2'}
                            onMouseLeave={e => e.currentTarget.style.background = 'none'}>
                            <Trash2 size={14} />
                          </button>
                        </div>
                      </td>
                    )}
                  </tr>
                )
              })}
            </tbody>
          </table>
        </div>
      </div>

      {showAddModal && <EmployeeModal title="Tambah Karyawan" onClose={() => { setShowAddModal(false); setFormError('') }} onSave={handleAdd} />}
      {showEditModal && <EmployeeModal title="Edit Karyawan" onClose={() => { setShowEditModal(false); setEditId(null); setFormError('') }} onSave={handleEdit} />}

      {gajiModal && (
        <div style={{ position: 'fixed', inset: 0, zIndex: 50, background: 'rgba(0,0,0,0.45)', display: 'flex', alignItems: 'flex-end', justifyContent: 'center', padding: 0 }}>
          <div style={{ background: '#f2f2f7', borderRadius: '18px 18px 0 0', width: '100%', maxWidth: 480, maxHeight: '92vh', overflowY: 'auto', fontFamily: 'inherit' }}>
            <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', padding: '16px 20px', borderBottom: '0.5px solid #d1d1d6', position: 'sticky', top: 0, background: '#f2f2f7', zIndex: 1 }}>
              <button onClick={() => setGajiModal(null)} style={{ background: 'none', border: 'none', cursor: 'pointer', color: '#94a3b8', padding: 0, display: 'flex' }}><X size={20} /></button>
              <div style={{ textAlign: 'center' }}>
                <p style={{ fontSize: 15, fontWeight: 700, color: '#0f172a', margin: 0 }}>{gajiModal.name}</p>
                <p style={{ fontSize: 11.5, color: '#94a3b8', margin: '1px 0 0' }}>Gaji &amp; Potongan</p>
              </div>
              <button onClick={saveGaji} disabled={savingGaji} style={{ background: 'none', border: 'none', cursor: savingGaji ? 'not-allowed' : 'pointer', color: '#2563eb', fontSize: 15, fontWeight: 700, fontFamily: 'inherit' }}>{savingGaji ? '...' : 'Simpan'}</button>
            </div>

            <div style={{ padding: '18px 16px', display: 'flex', flexDirection: 'column', gap: 16 }}>
              {/* Gaji Pokok */}
              <div style={{ background: 'white', borderRadius: 14, padding: '14px 16px', display: 'flex', alignItems: 'center', justifyContent: 'space-between', boxShadow: '0 1px 3px rgba(15,23,42,0.06)' }}>
                <span style={{ fontSize: 14, fontWeight: 600, color: '#0f172a' }}>Gaji Pokok</span>
                <div style={{ display: 'flex', alignItems: 'center', gap: 6 }}>
                  <span style={{ fontSize: 14, color: '#94a3b8' }}>Rp</span>
                  <input type="number" min="0" value={gajiVal} onChange={e => setGajiVal(e.target.value)} placeholder="0"
                    style={{ width: 150, border: '1.5px solid #e2e8f0', borderRadius: 10, padding: '8px 10px', fontSize: 15, fontWeight: 600, textAlign: 'right', outline: 'none', fontFamily: 'inherit', color: '#0f172a' }} />
                </div>
              </div>

              {/* Potongan */}
              <div>
                <p style={{ fontSize: 11.5, fontWeight: 600, color: '#64748b', textTransform: 'uppercase', letterSpacing: '0.05em', paddingLeft: 4, marginBottom: 8 }}>Potongan</p>
                <div style={{ background: 'white', borderRadius: 14, padding: '12px 14px', boxShadow: '0 1px 3px rgba(15,23,42,0.06)' }}>
                  {dedRows.length === 0 && <p style={{ fontSize: 13, color: '#cbd5e1', margin: '0 0 10px', textAlign: 'center' }}>Belum ada potongan</p>}
                  {dedRows.map((x, i) => {
                    const isLoan = x.type === 'pinjaman'
                    const info = isLoan ? loanInfo({ ...x, startPeriod: x.startPeriod || nowYM }, nowYM) : null
                    return (
                    <div key={i} style={{ border: '1px solid #f1f5f9', borderRadius: 11, padding: 10, marginBottom: 8, position: 'relative' }}>
                      <button onClick={() => dedDel(i)} style={{ position: 'absolute', top: 7, right: 7, background: 'none', border: 'none', color: '#ef4444', cursor: 'pointer', padding: 2, display: 'flex' }}><Trash2 size={14} /></button>
                      <div style={{ display: 'flex', gap: 8, marginBottom: 8, paddingRight: 22 }}>
                        <select value={x.type} onChange={e => dedSet(i, 'type', e.target.value)} style={{ border: '1px solid #e2e8f0', borderRadius: 8, padding: '7px 8px', fontSize: 13, fontFamily: 'inherit', color: typeColor(x.type), fontWeight: 600 }}>
                          {DED_TYPES.map(t => <option key={t.key} value={t.key}>{t.label}</option>)}
                        </select>
                        <input value={x.amount} onChange={e => dedSet(i, 'amount', e.target.value)} type="number" min="0" placeholder={isLoan ? 'Total pinjaman' : 'Nominal'}
                          style={{ flex: 1, border: '1px solid #e2e8f0', borderRadius: 8, padding: '7px 10px', fontSize: 13.5, textAlign: 'right', outline: 'none', fontFamily: 'inherit', color: '#0f172a' }} />
                      </div>
                      {isLoan && (
                        <>
                          <div style={{ display: 'flex', gap: 8, marginBottom: 8, alignItems: 'center' }}>
                            <div style={{ display: 'flex', alignItems: 'center', gap: 5 }}>
                              <span style={{ fontSize: 12, color: '#64748b', fontWeight: 600 }}>Cicilan</span>
                              <select value={x.tenor} onChange={e => dedSet(i, 'tenor', Number(e.target.value))} style={{ border: '1px solid #e2e8f0', borderRadius: 8, padding: '7px 8px', fontSize: 13, fontFamily: 'inherit', color: '#6366f1', fontWeight: 700 }}>
                                {TENOR_OPTIONS.map(t => <option key={t} value={t}>{t}x</option>)}
                              </select>
                            </div>
                            <div style={{ display: 'flex', alignItems: 'center', gap: 5, flex: 1 }}>
                              <span style={{ fontSize: 12, color: '#64748b', fontWeight: 600 }}>Mulai</span>
                              <input type="month" value={x.startPeriod || nowYM} onChange={e => dedSet(i, 'startPeriod', e.target.value)}
                                style={{ flex: 1, border: '1px solid #e2e8f0', borderRadius: 8, padding: '6px 8px', fontSize: 12.5, fontFamily: 'inherit', color: '#0f172a', minWidth: 0 }} />
                            </div>
                          </div>
                          {info && (Number(x.amount) > 0) && (
                            <div style={{ background: info.lunas ? '#f0fdf4' : '#eef2ff', borderRadius: 8, padding: '7px 10px', marginBottom: 8, fontSize: 11.5, color: info.lunas ? '#16a34a' : '#4f46e5', fontWeight: 600, lineHeight: 1.5 }}>
                              {info.lunas
                                ? `Lunas · ${info.tenor}x @ ${fmtRp(info.perMonth)}`
                                : `Potong ${fmtRp(info.perMonth)}/bln · cicilan ke-${info.paid} dari ${info.tenor} (${fmtPeriod(nowYM)}) · sisa ${info.sisa}x`}
                            </div>
                          )}
                        </>
                      )}
                      <input value={x.note} onChange={e => dedSet(i, 'note', e.target.value)} placeholder="Keterangan (opsional)"
                        style={{ width: '100%', border: '1px solid #e2e8f0', borderRadius: 8, padding: '7px 10px', fontSize: 13, outline: 'none', fontFamily: 'inherit', color: '#0f172a', boxSizing: 'border-box' }} />
                    </div>
                    )
                  })}
                  <div style={{ display: 'flex', gap: 6, flexWrap: 'wrap', marginTop: 2 }}>
                    {DED_TYPES.map(t => (
                      <button key={t.key} onClick={() => dedAdd(t.key)} style={{ display: 'flex', alignItems: 'center', gap: 4, background: t.color + '18', color: t.color, border: 'none', borderRadius: 9, padding: '8px 12px', fontSize: 12.5, fontWeight: 600, cursor: 'pointer', fontFamily: 'inherit' }}>
                        <Plus size={13} /> {t.label}
                      </button>
                    ))}
                  </div>
                </div>
              </div>

              {/* Ringkasan */}
              <div style={{ background: 'white', borderRadius: 14, padding: '14px 16px', boxShadow: '0 1px 3px rgba(15,23,42,0.06)' }}>
                {DED_TYPES.map(t => {
                  const sub = dedRows.filter(r => r.type === t.key).reduce((a, r) => a + dedMonthly(r, nowYM), 0)
                  if (!sub) return null
                  return (
                    <div key={t.key} style={{ display: 'flex', justifyContent: 'space-between', padding: '4px 0', fontSize: 13 }}>
                      <span style={{ color: '#94a3b8' }}>{t.label}{t.key === 'pinjaman' ? ' (cicilan bln ini)' : ''}</span>
                      <span style={{ color: t.color, fontWeight: 600 }}>− {fmtRp(sub)}</span>
                    </div>
                  )
                })}
                <div style={{ display: 'flex', justifyContent: 'space-between', padding: '6px 0', fontSize: 13.5, borderTop: dedPotongan ? '0.5px solid #f1f5f9' : 'none', marginTop: dedPotongan ? 6 : 0 }}>
                  <span style={{ color: '#94a3b8' }}>Total Potongan</span>
                  <span style={{ color: '#ef4444', fontWeight: 700 }}>− {fmtRp(dedPotongan)}</span>
                </div>
                <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'baseline', paddingTop: 10, marginTop: 8, borderTop: '2px solid #0f172a' }}>
                  <span style={{ fontSize: 15, fontWeight: 700, color: '#0f172a' }}>Total Akumulasi</span>
                  <span style={{ fontSize: 20, fontWeight: 800, color: dedBersih >= 0 ? '#16a34a' : '#ef4444' }}>{fmtRp(dedBersih)}</span>
                </div>
              </div>

              <button onClick={saveGaji} disabled={savingGaji} style={{ width: '100%', padding: 13, background: savingGaji ? '#93c5fd' : '#16a34a', color: '#fff', border: 'none', borderRadius: 12, fontSize: 15, fontWeight: 700, cursor: savingGaji ? 'not-allowed' : 'pointer', fontFamily: 'inherit' }}>
                {savingGaji ? 'Menyimpan…' : 'Simpan Gaji'}
              </button>
            </div>
            <div style={{ height: 16 }} />
          </div>
        </div>
      )}

      {showDeleteConfirm && (
        <div style={{ position: 'fixed', inset: 0, zIndex: 50, background: 'rgba(0,0,0,0.45)', display: 'flex', alignItems: 'center', justifyContent: 'center', padding: 20 }}>
          <div style={{ background: 'white', borderRadius: 14, overflow: 'hidden', width: '100%', maxWidth: 300, textAlign: 'center', boxShadow: '0 20px 60px rgba(0,0,0,0.2)' }}>
            <div style={{ padding: '24px 20px 16px' }}>
              <div style={{ width: 48, height: 48, borderRadius: '50%', background: '#fef2f2', display: 'flex', alignItems: 'center', justifyContent: 'center', margin: '0 auto 14px' }}>
                <Trash2 size={20} color="#dc2626" />
              </div>
              <p style={{ fontSize: 17, fontWeight: 600, color: '#0f172a', margin: '0 0 8px' }}>Hapus Karyawan?</p>
              <p style={{ fontSize: 13.5, color: '#64748b', margin: 0, lineHeight: 1.5 }}>Data karyawan ini akan dihapus permanen dan tidak bisa dikembalikan.</p>
            </div>
            <div style={{ borderTop: '1px solid #f1f5f9' }}>
              <button onClick={() => handleDelete(showDeleteConfirm)} style={{ display: 'block', width: '100%', padding: '13px', background: 'none', border: 'none', cursor: 'pointer', fontSize: 15, fontWeight: 600, color: '#dc2626', borderBottom: '1px solid #f1f5f9', fontFamily: 'inherit' }}>Hapus</button>
              <button onClick={() => setShowDeleteConfirm(null)} style={{ display: 'block', width: '100%', padding: '13px', background: 'none', border: 'none', cursor: 'pointer', fontSize: 15, color: '#2563eb', fontFamily: 'inherit' }}>Batal</button>
            </div>
          </div>
        </div>
      )}
    </div>
  )
}
