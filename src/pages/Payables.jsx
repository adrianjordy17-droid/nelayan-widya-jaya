import { useState, useEffect, useMemo, useCallback } from 'react'
import { supabase } from '../lib/supabase'
import { Plus, X, Check, Trash2, Building2, FileText, AlertTriangle, ChevronRight, Edit2 } from 'lucide-react'

const FF = { fontFamily: "-apple-system, BlinkMacSystemFont, 'SF Pro Text', system-ui, sans-serif" }
const MONTH_NAMES = ['Januari','Februari','Maret','April','Mei','Juni','Juli','Agustus','September','Oktober','November','Desember']
function todayStr() { const n = new Date(); return `${n.getFullYear()}-${String(n.getMonth()+1).padStart(2,'0')}-${String(n.getDate()).padStart(2,'0')}` }
function fmtRp(n) { if (n == null) return 'Rp 0'; return 'Rp ' + Math.round(n).toLocaleString('id-ID') }
function fmtDate(d) { if (!d) return '–'; const dt = new Date(d + 'T00:00:00'); return `${dt.getDate()} ${MONTH_NAMES[dt.getMonth()]} ${dt.getFullYear()}` }
function daysUntil(d) { if (!d) return null; const a = new Date(d + 'T00:00:00'); const b = new Date(todayStr() + 'T00:00:00'); return Math.round((a - b) / 86400000) }

// Status tiap nota
function billStatus(b) {
  if (b.paid_at) return { label: 'Lunas', bg: '#f0fdf4', col: '#1b7a5a', overdue: false }
  const d = daysUntil(b.due_date)
  if (d == null) return { label: 'Belum ada jatuh tempo', bg: '#f2f2f7', col: '#8e8e93', overdue: false }
  if (d < 0)  return { label: `Telat ${-d} hari`, bg: '#fff0f0', col: '#ff3b30', overdue: true }
  if (d === 0) return { label: 'Jatuh tempo hari ini', bg: '#fff0f0', col: '#ff3b30', overdue: true }
  if (d <= 3) return { label: `H-${d} · ${fmtDate(b.due_date)}`, bg: '#fff8ef', col: '#b45309', overdue: false }
  return { label: `Jatuh tempo ${fmtDate(b.due_date)}`, bg: '#f2f2f7', col: '#8e8e93', overdue: false }
}

const card = { background: '#fff', borderRadius: 16, boxShadow: '0 1px 3px rgba(0,0,0,0.07), 0 1px 2px rgba(0,0,0,0.04)' }
const drawerOverlay = { position: 'fixed', inset: 0, zIndex: 50, background: 'rgba(0,0,0,0.45)', display: 'flex', alignItems: 'stretch', justifyContent: 'flex-end' }
const drawerPanel = { background: '#f2f2f7', width: '100%', maxWidth: 440, height: '100vh', overflowY: 'auto', boxShadow: '-8px 0 32px rgba(0,0,0,0.18)', animation: 'nwjSlideInRight 0.25s ease', ...FF }

// PENTING: komponen ini HARUS di luar Payables. Kalau didefinisikan di dalam,
// tiap ketik 1 huruf input-nya remount & fokus hilang.
const inputStyle = { width: '100%', border: '1px solid #e5e5ea', borderRadius: 10, padding: '11px 12px', fontSize: 15, ...FF, color: '#1c1c1e', background: '#fff', outline: 'none' }
function Field({ label, children }) {
  return (
    <div style={{ marginBottom: 14 }}>
      <label style={{ fontSize: 12, fontWeight: 600, color: '#6e6e73', textTransform: 'uppercase', letterSpacing: '0.05em', display: 'block', marginBottom: 6, paddingLeft: 2 }}>{label}</label>
      {children}
    </div>
  )
}
function fmtMonthKey(key) {
  if (!key || key === 'tanpa') return 'Tanpa jatuh tempo'
  const [y, m] = key.split('-').map(Number)
  return `${MONTH_NAMES[m - 1]} ${y}`
}
function addDays(dateStr, n) {
  const base = dateStr ? new Date(dateStr + 'T00:00:00') : new Date()
  base.setDate(base.getDate() + (parseInt(n) || 0))
  return `${base.getFullYear()}-${String(base.getMonth() + 1).padStart(2, '0')}-${String(base.getDate()).padStart(2, '0')}`
}
// Kelompokkan nota per bulan (pakai tgl nota, fallback jatuh tempo), bulan terbaru di atas,
// di dalam tiap bulan urut per tanggal (terbaru dulu).
function groupBillsByMonth(list) {
  const m = {}
  list.forEach(b => {
    const d = b.bill_date || b.due_date
    const key = d ? d.slice(0, 7) : 'tanpa'
    ;(m[key] = m[key] || []).push(b)
  })
  return Object.entries(m)
    .sort((a, b) => (a[0] === 'tanpa' ? 1 : b[0] === 'tanpa' ? -1 : b[0].localeCompare(a[0])))
    .map(([key, items]) => ({
      key,
      total: items.reduce((s, b) => s + (Number(b.amount) || 0), 0),
      items: items.slice().sort((a, b) => ((b.bill_date || b.due_date || '').localeCompare(a.bill_date || a.due_date || ''))),
    }))
}
function lineTotal(it) { return (parseFloat(it.qty) || 0) * (parseFloat(it.price) || 0) }
function itemsSum(items) { return (items || []).reduce((s, it) => s + lineTotal(it), 0) }
const EMPTY_ITEM = { name: '', qty: '', price: '' }

export default function Payables() {
  const [suppliers, setSuppliers] = useState([])
  const [bills, setBills] = useState([])
  const [loading, setLoading] = useState(true)

  const [supModal, setSupModal] = useState(false)
  const [supForm, setSupForm] = useState({ name: '', phone: '', note: '' })
  const [billModal, setBillModal] = useState(null) // supplier obj
  const [editBill, setEditBill] = useState(null)   // bill yang lagi diedit (null = tambah baru)
  const [billForm, setBillForm] = useState({ notaNumber: '', items: [{ ...EMPTY_ITEM }], amount: '', billDate: todayStr(), dueDate: '', tempoDays: '', note: '' })
  const [openBill, setOpenBill] = useState({}) // expand rincian item nota
  const [showMonthly, setShowMonthly] = useState({}) // expand rekap bulanan per supplier
  const [saving, setSaving] = useState(false)
  const [confirmDel, setConfirmDel] = useState(null) // { type, id, name }
  const [showPaid, setShowPaid] = useState({}) // per-supplier: tampilkan riwayat lunas
  const [payRpt, setPayRpt] = useState(false)       // buka/tutup laporan pembayaran
  const [payRptMonth, setPayRptMonth] = useState({}) // expand per-bulan di laporan

  const load = useCallback(async () => {
    setLoading(true)
    const [{ data: sup }, { data: bl }] = await Promise.all([
      supabase.from('suppliers').select('*').order('name'),
      supabase.from('supplier_bills').select('*').order('due_date', { ascending: true }),
    ])
    setSuppliers(sup || [])
    setBills(bl || [])
    setLoading(false)
  }, [])

  useEffect(() => { load() }, [load])
  useEffect(() => {
    const ch = supabase.channel('payables-sync')
      .on('postgres_changes', { event: '*', schema: 'public', table: 'suppliers' }, () => load())
      .on('postgres_changes', { event: '*', schema: 'public', table: 'supplier_bills' }, () => load())
      .subscribe()
    return () => { supabase.removeChannel(ch) }
  }, [load])

  const billsBySup = useMemo(() => {
    const m = {}
    bills.forEach(b => { (m[b.supplier_id] = m[b.supplier_id] || []).push(b) })
    return m
  }, [bills])

  const supUnpaid = (sid) => (billsBySup[sid] || []).filter(b => !b.paid_at).reduce((s, b) => s + (Number(b.amount) || 0), 0)
  const grandUnpaid = bills.filter(b => !b.paid_at).reduce((s, b) => s + (Number(b.amount) || 0), 0)
  const overdueCount = bills.filter(b => !b.paid_at && b.due_date && daysUntil(b.due_date) <= 0).length

  // Total utang belum lunas per bulan (berdasarkan jatuh tempo)
  const byMonth = useMemo(() => {
    const m = {}
    bills.filter(b => !b.paid_at).forEach(b => {
      const d = b.due_date || b.bill_date
      const key = d ? d.slice(0, 7) : 'tanpa'
      m[key] = (m[key] || 0) + (Number(b.amount) || 0)
    })
    return Object.entries(m).sort((a, b) => (a[0] === 'tanpa' ? 1 : b[0] === 'tanpa' ? -1 : a[0].localeCompare(b[0])))
  }, [bills])

  // Laporan utang yang SUDAH dibayar: per bulan → per tanggal/hari (berdasarkan tgl dibayar)
  const paidReport = useMemo(() => {
    const paid = bills.filter(b => b.paid_at)
    const months = {}
    paid.forEach(b => {
      const key = (b.paid_at || '').slice(0, 7)
      if (!months[key]) months[key] = { total: 0, days: {} }
      const amt = Number(b.amount) || 0
      months[key].total += amt
      const day = b.paid_at
      if (!months[key].days[day]) months[key].days[day] = { total: 0, items: [] }
      months[key].days[day].total += amt
      months[key].days[day].items.push(b)
    })
    const monthList = Object.entries(months)
      .sort((a, b) => b[0].localeCompare(a[0]))
      .map(([key, v]) => ({
        key, total: v.total,
        days: Object.entries(v.days)
          .sort((a, b) => b[0].localeCompare(a[0]))
          .map(([day, dv]) => ({ day, total: dv.total, items: dv.items })),
      }))
    return { monthList, grandPaid: paid.reduce((s, b) => s + (Number(b.amount) || 0), 0), count: paid.length }
  }, [bills])

  async function addSupplier() {
    if (!supForm.name.trim()) { alert('Isi nama PT / supplier'); return }
    setSaving(true)
    const { data, error } = await supabase.from('suppliers')
      .insert({ name: supForm.name.trim(), phone: supForm.phone.trim() || null, note: supForm.note.trim() || null })
      .select().single()
    setSaving(false)
    if (error) { alert('Gagal menyimpan: ' + error.message); return }
    setSuppliers(p => [...p, data].sort((a, b) => (a.name || '').localeCompare(b.name || '')))
    setSupModal(false); setSupForm({ name: '', phone: '', note: '' })
  }

  function closeBill() {
    setBillModal(null); setEditBill(null)
    setBillForm({ notaNumber: '', items: [{ ...EMPTY_ITEM }], amount: '', billDate: todayStr(), dueDate: '', tempoDays: '', note: '' })
  }

  function openEditBill(sup, b) {
    const its = Array.isArray(b.items) && b.items.length
      ? b.items.map(x => ({ name: x.name || '', qty: String(x.qty ?? ''), price: String(x.price ?? '') }))
      : [{ ...EMPTY_ITEM }]
    setBillForm({
      notaNumber: b.nota_number || '',
      items: its,
      amount: (Array.isArray(b.items) && b.items.length) ? '' : String(b.amount ?? ''),
      billDate: b.bill_date || todayStr(),
      dueDate: b.due_date || '',
      tempoDays: '',
      note: b.note || '',
    })
    setEditBill(b); setBillModal(sup)
  }

  async function saveBill() {
    const sup = billModal
    if (!sup) return
    const validItems = (billForm.items || [])
      .filter(it => (it.name || '').trim() !== '' || parseFloat(it.qty) || parseFloat(it.price))
      .map(it => ({ name: (it.name || '').trim(), qty: parseFloat(it.qty) || 0, price: parseFloat(it.price) || 0 }))
    const total = validItems.length ? validItems.reduce((s, it) => s + it.qty * it.price, 0) : parseFloat(billForm.amount)
    if (isNaN(total) || total <= 0) { alert('Isi daftar produk atau total tagihan'); return }
    setSaving(true)
    const row = {
      supplier_id: sup.id, supplier_name: sup.name,
      nota_number: billForm.notaNumber.trim() || null,
      amount: total,
      items: validItems.length ? validItems : null,
      bill_date: billForm.billDate || null,
      due_date: billForm.dueDate || null,
      note: billForm.note.trim() || null,
    }
    if (editBill) {
      const { data, error } = await supabase.from('supplier_bills').update(row).eq('id', editBill.id).select().single()
      setSaving(false)
      if (error) { alert('Gagal menyimpan: ' + error.message); return }
      setBills(p => p.map(x => x.id === editBill.id ? data : x))
    } else {
      const { data, error } = await supabase.from('supplier_bills').insert(row).select().single()
      setSaving(false)
      if (error) { alert('Gagal menyimpan: ' + error.message); return }
      setBills(p => [...p, data])
    }
    closeBill()
  }

  async function togglePaid(b) {
    const paid = b.paid_at ? null : todayStr()
    const { error } = await supabase.from('supplier_bills').update({ paid_at: paid }).eq('id', b.id)
    if (error) { alert('Gagal: ' + error.message); return }
    setBills(p => p.map(x => x.id === b.id ? { ...x, paid_at: paid } : x))
  }

  async function doDelete() {
    const d = confirmDel
    if (!d) return
    if (d.type === 'bill') {
      await supabase.from('supplier_bills').delete().eq('id', d.id)
      setBills(p => p.filter(x => x.id !== d.id))
    } else {
      await supabase.from('suppliers').delete().eq('id', d.id)
      setSuppliers(p => p.filter(x => x.id !== d.id))
      setBills(p => p.filter(x => x.supplier_id !== d.id))
    }
    setConfirmDel(null)
  }

  return (
    <div style={{ maxWidth: 760, margin: '0 auto', ...FF }}>

      <div style={{ display: 'flex', alignItems: 'flex-start', justifyContent: 'space-between', gap: 12, marginBottom: 16 }}>
        <div>
          <h1 style={{ fontSize: 22, fontWeight: 700, color: '#1c1c1e', margin: 0 }}>Tagihan Supplier</h1>
          <p style={{ fontSize: 13, color: '#8e8e93', margin: '4px 0 0' }}>Utang nota ke PT yang supply barang ke kita. Catat nota &amp; jatuh tempo — yang lewat tempo masuk notifikasi.</p>
        </div>
        <button onClick={() => { setSupForm({ name: '', phone: '', note: '' }); setSupModal(true) }} style={{ flexShrink: 0, display: 'flex', alignItems: 'center', gap: 6, background: '#007aff', color: '#fff', border: 'none', borderRadius: 11, padding: '10px 14px', fontSize: 14, fontWeight: 600, cursor: 'pointer', ...FF }}>
          <Plus size={16} /> Supplier
        </button>
      </div>

      {/* Ringkasan */}
      <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fit, minmax(150px, 1fr))', gap: 10, marginBottom: 14 }}>
        <div style={{ ...card, padding: '14px 16px' }}>
          <div style={{ fontSize: 11, color: '#8e8e93', fontWeight: 500 }}>Total Utang</div>
          <div style={{ fontSize: 20, fontWeight: 800, color: '#ff3b30', marginTop: 3, letterSpacing: -0.5 }}>{loading ? '–' : fmtRp(grandUnpaid)}</div>
        </div>
        <div style={{ ...card, padding: '14px 16px' }}>
          <div style={{ fontSize: 11, color: '#8e8e93', fontWeight: 500 }}>Supplier</div>
          <div style={{ fontSize: 20, fontWeight: 800, color: '#007aff', marginTop: 3 }}>{loading ? '–' : `${suppliers.length}`}</div>
        </div>
        <div style={{ ...card, padding: '14px 16px' }}>
          <div style={{ fontSize: 11, color: '#8e8e93', fontWeight: 500 }}>Jatuh Tempo</div>
          <div style={{ fontSize: 20, fontWeight: 800, color: overdueCount > 0 ? '#ff3b30' : '#34c759', marginTop: 3 }}>{loading ? '–' : `${overdueCount} nota`}</div>
        </div>
      </div>

      {/* Total utang per bulan */}
      {!loading && byMonth.length > 0 && (
        <div style={{ ...card, padding: '14px 18px', marginBottom: 14 }}>
          <div style={{ fontSize: 13, fontWeight: 700, color: '#1c1c1e', marginBottom: 10 }}>Total Utang per Bulan (jatuh tempo)</div>
          {byMonth.map(([key, total], i) => (
            <div key={key} style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', padding: '8px 0', borderBottom: i < byMonth.length - 1 ? '1px solid #f6f6f6' : 'none' }}>
              <span style={{ fontSize: 13.5, color: '#3c3c43' }}>{fmtMonthKey(key)}</span>
              <span style={{ fontSize: 14, fontWeight: 700, color: '#ff3b30' }}>{fmtRp(total)}</span>
            </div>
          ))}
        </div>
      )}

      {/* Laporan pembayaran (utang yang sudah dibayar) per bulan → per tanggal */}
      {!loading && paidReport.count > 0 && (
        <div style={{ ...card, marginBottom: 14, overflow: 'hidden' }}>
          <div onClick={() => setPayRpt(v => !v)} style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', padding: '14px 18px', cursor: 'pointer' }}>
            <div style={{ display: 'flex', alignItems: 'center', gap: 8 }}>
              <ChevronRight size={16} color="#1b7a5a" style={{ transform: payRpt ? 'rotate(90deg)' : 'none', transition: 'transform 0.15s' }} />
              <div>
                <div style={{ fontSize: 13, fontWeight: 700, color: '#1c1c1e' }}>Laporan Pembayaran (Lunas)</div>
                <div style={{ fontSize: 11.5, color: '#8e8e93', marginTop: 1 }}>{paidReport.count} nota dibayar · per bulan &amp; per tanggal</div>
              </div>
            </div>
            <span style={{ fontSize: 15, fontWeight: 800, color: '#1b7a5a' }}>{fmtRp(paidReport.grandPaid)}</span>
          </div>

          {payRpt && paidReport.monthList.map(mo => (
            <div key={mo.key} style={{ borderTop: '0.5px solid #f0f0f0' }}>
              {/* Baris bulan */}
              <div onClick={() => setPayRptMonth(s => ({ ...s, [mo.key]: !s[mo.key] }))} style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', padding: '11px 18px', background: '#f0fdf7', cursor: 'pointer' }}>
                <div style={{ display: 'flex', alignItems: 'center', gap: 7 }}>
                  <ChevronRight size={14} color="#1b7a5a" style={{ transform: payRptMonth[mo.key] ? 'rotate(90deg)' : 'none', transition: 'transform 0.15s' }} />
                  <span style={{ fontSize: 13.5, fontWeight: 700, color: '#1c1c1e' }}>{fmtMonthKey(mo.key)}</span>
                </div>
                <span style={{ fontSize: 13.5, fontWeight: 700, color: '#1b7a5a' }}>{fmtRp(mo.total)}</span>
              </div>

              {/* Rincian per tanggal */}
              {payRptMonth[mo.key] && mo.days.map(dy => (
                <div key={dy.day} style={{ padding: '9px 18px 9px 40px', borderTop: '0.5px solid #f6f6f6' }}>
                  <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', marginBottom: 5 }}>
                    <span style={{ fontSize: 12.5, fontWeight: 700, color: '#3c3c43' }}>{fmtDate(dy.day)}</span>
                    <span style={{ fontSize: 12.5, fontWeight: 700, color: '#1b7a5a' }}>{fmtRp(dy.total)}</span>
                  </div>
                  {dy.items.map(b => (
                    <div key={b.id} style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', gap: 8, padding: '3px 0' }}>
                      <span style={{ fontSize: 12, color: '#6e6e73', overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap' }}>
                        {b.supplier_name || '—'}{b.nota_number ? ` · Nota ${b.nota_number}` : ''}
                      </span>
                      <span style={{ fontSize: 12, fontWeight: 600, color: '#8e8e93', flexShrink: 0 }}>{fmtRp(b.amount)}</span>
                    </div>
                  ))}
                </div>
              ))}
            </div>
          ))}
        </div>
      )}

      {/* List supplier */}
      {loading ? (
        <div style={{ ...card, textAlign: 'center', color: '#c7c7cc', fontSize: 13, padding: '40px' }}>Memuat…</div>
      ) : suppliers.length === 0 ? (
        <div style={{ ...card, textAlign: 'center', padding: '48px 24px' }}>
          <Building2 size={34} color="#c7c7cc" style={{ margin: '0 auto 12px', display: 'block' }} />
          <p style={{ color: '#8e8e93', fontSize: 15, margin: 0 }}>Belum ada supplier</p>
          <p style={{ color: '#c7c7cc', fontSize: 13, marginTop: 4 }}>Tap tombol <b>Supplier</b> di atas untuk menambah PT pertama</p>
        </div>
      ) : (
        <div style={{ display: 'flex', flexDirection: 'column', gap: 14 }}>
          {suppliers.map(sup => {
            const all = billsBySup[sup.id] || []
            const unpaidList = all.filter(b => !b.paid_at)
            const unpaidGroups = groupBillsByMonth(unpaidList)
            const paidList = all.filter(b => b.paid_at)
            const paidGroups = groupBillsByMonth(paidList)
            const unpaid = supUnpaid(sup.id)
            const paidTotal = paidList.reduce((s, b) => s + (Number(b.amount) || 0), 0)
            // Rekap per bulan (berdasarkan tanggal nota)
            const monthMap = {}
            all.forEach(b => {
              const d = b.bill_date || b.due_date
              const key = d ? d.slice(0, 7) : 'tanpa'
              if (!monthMap[key]) monthMap[key] = { total: 0, unpaid: 0 }
              const amt = Number(b.amount) || 0
              monthMap[key].total += amt
              if (!b.paid_at) monthMap[key].unpaid += amt
            })
            const monthList = Object.entries(monthMap).sort((a, b) => (a[0] === 'tanpa' ? 1 : b[0] === 'tanpa' ? -1 : b[0].localeCompare(a[0])))
            const billRow = (b, i, arr, done) => {
              const st = billStatus(b)
              const its = Array.isArray(b.items) ? b.items : []
              const expanded = openBill[b.id]
              return (
                <div key={b.id} style={{ borderBottom: i < arr.length - 1 ? '0.5px solid #f6f6f6' : 'none', background: done ? '#fbfcfb' : 'transparent' }}>
                  <div style={{ display: 'flex', alignItems: 'center', gap: 10, padding: '11px 16px' }}>
                    <div style={{ width: 30, height: 30, borderRadius: 8, background: st.overdue ? '#fff0f0' : done ? '#f0fdf4' : '#f2f2f7', display: 'flex', alignItems: 'center', justifyContent: 'center', flexShrink: 0 }}>
                      {done ? <Check size={14} color="#1b7a5a" /> : st.overdue ? <AlertTriangle size={14} color="#ff3b30" /> : <FileText size={14} color="#8e8e93" />}
                    </div>
                    <div onClick={its.length ? () => setOpenBill(s => ({ ...s, [b.id]: !s[b.id] })) : undefined} style={{ flex: 1, minWidth: 0, cursor: its.length ? 'pointer' : 'default' }}>
                      <div style={{ fontSize: 14, fontWeight: 600, color: '#1c1c1e', overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap', display: 'flex', alignItems: 'center', gap: 5 }}>
                        {its.length > 0 && <ChevronRight size={13} color="#8e8e93" style={{ transform: expanded ? 'rotate(90deg)' : 'none', transition: 'transform 0.15s', flexShrink: 0 }} />}
                        {b.nota_number ? `Nota ${b.nota_number}` : 'Nota —'}{b.note ? ` · ${b.note}` : ''}
                      </div>
                      <div style={{ marginTop: 3, display: 'flex', alignItems: 'center', gap: 6, flexWrap: 'wrap' }}>
                        {b.bill_date && <span style={{ fontSize: 10.5, color: '#aeaeb2', fontWeight: 500 }}>🗓 {fmtDate(b.bill_date)}</span>}
                        <span style={{ fontSize: 10.5, fontWeight: 600, padding: '2px 7px', borderRadius: 6, background: st.bg, color: st.col }}>{done ? `Lunas ${fmtDate(b.paid_at)}` : st.label}</span>
                        {its.length > 0 && <span style={{ fontSize: 10.5, fontWeight: 600, padding: '2px 7px', borderRadius: 6, background: '#eef2ff', color: '#5856d6' }}>{its.length} jenis</span>}
                      </div>
                    </div>
                    <div style={{ display: 'flex', alignItems: 'center', gap: 6, flexShrink: 0 }}>
                      <span style={{ fontSize: 14, fontWeight: 700, color: b.paid_at ? '#8e8e93' : '#1c1c1e', textDecoration: b.paid_at ? 'line-through' : 'none' }}>{fmtRp(b.amount)}</span>
                      <button onClick={() => openEditBill(sup, b)} title="Edit nota" style={{ background: 'none', border: 'none', cursor: 'pointer', color: '#8e8e93', padding: 2, display: 'flex' }}><Edit2 size={14} /></button>
                      <button onClick={() => togglePaid(b)} title={b.paid_at ? 'Batalkan lunas' : 'Tandai lunas'} style={{ width: 26, height: 26, borderRadius: 7, border: 'none', cursor: 'pointer', display: 'flex', alignItems: 'center', justifyContent: 'center', background: b.paid_at ? '#34c759' : '#eef7ff', color: b.paid_at ? '#fff' : '#007aff' }}><Check size={14} /></button>
                      <button onClick={() => setConfirmDel({ type: 'bill', id: b.id, name: b.nota_number ? `Nota ${b.nota_number}` : 'nota ini' })} style={{ background: 'none', border: 'none', cursor: 'pointer', color: '#e5a0a0', padding: 2, display: 'flex' }}><Trash2 size={14} /></button>
                    </div>
                  </div>
                  {expanded && its.length > 0 && (
                    <div style={{ padding: '2px 16px 12px 56px', background: '#fafafa' }}>
                      {its.map((it, k) => (
                        <div key={k} style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', gap: 8, padding: '5px 0', borderBottom: k < its.length - 1 ? '0.5px solid #f0f0f0' : 'none' }}>
                          <span style={{ fontSize: 12.5, color: '#3c3c43', overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap' }}>{it.name || '—'} <span style={{ color: '#aeaeb2' }}>({it.qty} × {fmtRp(it.price)})</span></span>
                          <span style={{ fontSize: 12.5, fontWeight: 700, color: '#1c1c1e', flexShrink: 0 }}>{fmtRp((Number(it.qty) || 0) * (Number(it.price) || 0))}</span>
                        </div>
                      ))}
                    </div>
                  )}
                </div>
              )
            }
            const monthHead = (key, total, done) => (
              <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', padding: '7px 16px', background: '#fcfcfd', borderBottom: '0.5px solid #f0f0f0' }}>
                <span style={{ fontSize: 11, fontWeight: 700, color: '#8e8e93', textTransform: 'uppercase', letterSpacing: '0.04em' }}>{fmtMonthKey(key)}</span>
                <span style={{ fontSize: 11.5, fontWeight: 700, color: done ? '#1b7a5a' : '#6e6e73' }}>{fmtRp(total)}</span>
              </div>
            )
            return (
              <div key={sup.id} style={{ ...card, padding: 0, overflow: 'hidden' }}>
                {/* Header supplier */}
                <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', padding: '13px 16px', background: '#f8fafc', borderBottom: '1px solid #f0f0f0', gap: 10 }}>
                  <div style={{ display: 'flex', alignItems: 'center', gap: 10, minWidth: 0 }}>
                    <div style={{ width: 34, height: 34, borderRadius: 9, background: '#eef2ff', display: 'flex', alignItems: 'center', justifyContent: 'center', flexShrink: 0 }}>
                      <Building2 size={17} color="#5856d6" />
                    </div>
                    <div style={{ minWidth: 0 }}>
                      <div style={{ fontSize: 15, fontWeight: 700, color: '#1c1c1e', overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap' }}>{sup.name}</div>
                      <div style={{ fontSize: 11.5, color: '#8e8e93' }}>{sup.phone ? sup.phone + ' · ' : ''}{unpaidList.length} nota belum lunas</div>
                    </div>
                  </div>
                  <div style={{ display: 'flex', alignItems: 'center', gap: 6, flexShrink: 0 }}>
                    <span style={{ fontSize: 14, fontWeight: 800, color: unpaid > 0 ? '#ff3b30' : '#34c759' }}>{fmtRp(unpaid)}</span>
                    <button onClick={() => setConfirmDel({ type: 'supplier', id: sup.id, name: sup.name })} style={{ background: 'none', border: 'none', cursor: 'pointer', color: '#c7c7cc', padding: 4, display: 'flex' }}><Trash2 size={15} /></button>
                  </div>
                </div>

                {/* Nota belum lunas — dikelompokkan per bulan, urut per tanggal */}
                {unpaidList.length === 0 ? (
                  <div style={{ padding: '16px', textAlign: 'center', color: '#8e8e93', fontSize: 13 }}>{paidList.length > 0 ? 'Semua nota sudah lunas 🎉' : 'Belum ada nota'}</div>
                ) : unpaidGroups.map(g => (
                  <div key={g.key}>
                    {monthHead(g.key, g.total, false)}
                    {g.items.map((b, i) => billRow(b, i, g.items, false))}
                  </div>
                ))}

                {/* Riwayat lunas (dipisah, bisa dibuka-tutup) */}
                {paidList.length > 0 && (
                  <>
                    <div onClick={() => setShowPaid(s => ({ ...s, [sup.id]: !s[sup.id] }))} style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', padding: '10px 16px', borderTop: '0.5px solid #f0f0f0', background: '#fafafa', cursor: 'pointer' }}>
                      <div style={{ display: 'flex', alignItems: 'center', gap: 6 }}>
                        <ChevronRight size={14} color="#8e8e93" style={{ transform: showPaid[sup.id] ? 'rotate(90deg)' : 'none', transition: 'transform 0.15s' }} />
                        <span style={{ fontSize: 12.5, fontWeight: 600, color: '#6e6e73' }}>Riwayat Lunas ({paidList.length})</span>
                      </div>
                      <span style={{ fontSize: 12.5, fontWeight: 700, color: '#1b7a5a' }}>{fmtRp(paidTotal)}</span>
                    </div>
                    {showPaid[sup.id] && paidGroups.map(g => (
                      <div key={g.key}>
                        {monthHead(g.key, g.total, true)}
                        {g.items.map((b, i) => billRow(b, i, g.items, true))}
                      </div>
                    ))}
                  </>
                )}

                {/* Rekap total per bulan (supplier ini) */}
                {monthList.length > 0 && (
                  <>
                    <div onClick={() => setShowMonthly(s => ({ ...s, [sup.id]: !s[sup.id] }))} style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', padding: '10px 16px', borderTop: '0.5px solid #f0f0f0', background: '#f6f8fc', cursor: 'pointer' }}>
                      <div style={{ display: 'flex', alignItems: 'center', gap: 6 }}>
                        <ChevronRight size={14} color="#5856d6" style={{ transform: showMonthly[sup.id] ? 'rotate(90deg)' : 'none', transition: 'transform 0.15s' }} />
                        <span style={{ fontSize: 12.5, fontWeight: 600, color: '#5856d6' }}>Total per Bulan ({monthList.length})</span>
                      </div>
                    </div>
                    {showMonthly[sup.id] && monthList.map(([key, v]) => (
                      <div key={key} style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', padding: '9px 16px 9px 38px', borderBottom: '0.5px solid #f6f6f6', background: '#fbfcff' }}>
                        <span style={{ fontSize: 13, color: '#3c3c43' }}>{fmtMonthKey(key)}</span>
                        <div style={{ textAlign: 'right' }}>
                          <div style={{ fontSize: 13.5, fontWeight: 700, color: '#1c1c1e' }}>{fmtRp(v.total)}</div>
                          {v.unpaid > 0 && <div style={{ fontSize: 10.5, color: '#ff3b30', fontWeight: 600 }}>belum lunas {fmtRp(v.unpaid)}</div>}
                        </div>
                      </div>
                    ))}
                  </>
                )}

                {/* Tambah nota */}
                <div onClick={() => { setEditBill(null); setBillForm({ notaNumber: '', items: [{ ...EMPTY_ITEM }], amount: '', billDate: todayStr(), dueDate: '', tempoDays: '', note: '' }); setBillModal(sup) }} style={{ padding: '11px 16px', borderTop: '0.5px solid #f0f0f0', background: '#fafafa', cursor: 'pointer', display: 'flex', alignItems: 'center', gap: 7 }}>
                  <Plus size={15} color="#007aff" />
                  <span style={{ fontSize: 13.5, color: '#007aff', fontWeight: 600 }}>Tambah Nota / Tagihan</span>
                </div>
              </div>
            )
          })}
        </div>
      )}

      {/* DRAWER: Tambah Supplier */}
      {supModal && (
        <div onClick={() => setSupModal(false)} style={drawerOverlay}>
          <div onClick={e => e.stopPropagation()} style={drawerPanel}>
            <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', padding: '16px 20px', borderBottom: '0.5px solid #d1d1d6', position: 'sticky', top: 0, background: '#f2f2f7', zIndex: 1 }}>
              <button onClick={() => setSupModal(false)} style={{ background: 'none', border: 'none', cursor: 'pointer', color: '#8e8e93', padding: 0, display: 'flex' }}><X size={22} /></button>
              <p style={{ fontSize: 16, fontWeight: 700, color: '#1c1c1e', margin: 0 }}>Supplier Baru</p>
              <button onClick={addSupplier} disabled={saving} style={{ background: 'none', border: 'none', cursor: saving ? 'default' : 'pointer', color: '#007aff', fontSize: 15, fontWeight: 700, ...FF }}>{saving ? '...' : 'Simpan'}</button>
            </div>
            <div style={{ padding: 18 }}>
              <Field label="Nama PT / Supplier"><input value={supForm.name} onChange={e => setSupForm(f => ({ ...f, name: e.target.value }))} placeholder="mis. PT ASP" style={inputStyle} /></Field>
              <Field label="No. Telepon (opsional)"><input value={supForm.phone} onChange={e => setSupForm(f => ({ ...f, phone: e.target.value }))} placeholder="0812..." style={inputStyle} /></Field>
              <Field label="Catatan (opsional)"><textarea value={supForm.note} onChange={e => setSupForm(f => ({ ...f, note: e.target.value }))} rows={2} placeholder="mis. supplier udang vannamei" style={{ ...inputStyle, resize: 'none', lineHeight: 1.5 }} /></Field>
              <button onClick={addSupplier} disabled={saving} style={{ width: '100%', marginTop: 4, padding: 14, background: '#007aff', color: '#fff', border: 'none', borderRadius: 13, fontSize: 15, fontWeight: 700, cursor: saving ? 'default' : 'pointer', ...FF }}>Simpan Supplier</button>
            </div>
          </div>
        </div>
      )}

      {/* DRAWER: Tambah Nota */}
      {billModal && (
        <div onClick={closeBill} style={drawerOverlay}>
          <div onClick={e => e.stopPropagation()} style={drawerPanel}>
            <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', padding: '16px 20px', borderBottom: '0.5px solid #d1d1d6', position: 'sticky', top: 0, background: '#f2f2f7', zIndex: 1 }}>
              <button onClick={closeBill} style={{ background: 'none', border: 'none', cursor: 'pointer', color: '#8e8e93', padding: 0, display: 'flex' }}><X size={22} /></button>
              <p style={{ fontSize: 16, fontWeight: 700, color: '#1c1c1e', margin: 0 }}>{editBill ? 'Edit Nota' : 'Nota Baru'}</p>
              <button onClick={saveBill} disabled={saving} style={{ background: 'none', border: 'none', cursor: saving ? 'default' : 'pointer', color: '#007aff', fontSize: 15, fontWeight: 700, ...FF }}>{saving ? '...' : 'Simpan'}</button>
            </div>
            <div style={{ padding: 18 }}>
              <div style={{ ...card, padding: '12px 14px', marginBottom: 16, display: 'flex', alignItems: 'center', gap: 10 }}>
                <div style={{ width: 30, height: 30, borderRadius: 8, background: '#eef2ff', display: 'flex', alignItems: 'center', justifyContent: 'center', flexShrink: 0 }}><Building2 size={15} color="#5856d6" /></div>
                <div style={{ fontSize: 14.5, fontWeight: 700, color: '#1c1c1e' }}>{billModal.name}</div>
              </div>
              <Field label="No. Nota"><input value={billForm.notaNumber} onChange={e => setBillForm(f => ({ ...f, notaNumber: e.target.value }))} placeholder="mis. INV-00123" style={inputStyle} /></Field>

              {/* Daftar produk: nama, qty, harga → subtotal per jenis */}
              <div style={{ marginBottom: 14 }}>
                <label style={{ fontSize: 12, fontWeight: 600, color: '#6e6e73', textTransform: 'uppercase', letterSpacing: '0.05em', display: 'block', marginBottom: 6, paddingLeft: 2 }}>Daftar Produk</label>
                <div style={{ ...card, padding: 10, display: 'flex', flexDirection: 'column', gap: 8 }}>
                  {billForm.items.map((it, idx) => {
                    const sub = lineTotal(it)
                    return (
                      <div key={idx} style={{ display: 'flex', flexDirection: 'column', gap: 6, paddingBottom: 8, borderBottom: idx < billForm.items.length - 1 ? '0.5px solid #f0f0f0' : 'none' }}>
                        <div style={{ display: 'flex', alignItems: 'center', gap: 6 }}>
                          <input value={it.name} onChange={e => setBillForm(f => ({ ...f, items: f.items.map((x, i) => i === idx ? { ...x, name: e.target.value } : x) }))} placeholder="Nama produk" style={{ ...inputStyle, flex: 1, padding: '9px 10px' }} />
                          {billForm.items.length > 1 && (
                            <button onClick={() => setBillForm(f => ({ ...f, items: f.items.filter((_, i) => i !== idx) }))} style={{ background: 'none', border: 'none', cursor: 'pointer', color: '#e5a0a0', padding: 4, display: 'flex' }}><X size={16} /></button>
                          )}
                        </div>
                        <div style={{ display: 'flex', alignItems: 'center', gap: 6 }}>
                          <input type="number" min="0" step="0.1" value={it.qty} onChange={e => setBillForm(f => ({ ...f, items: f.items.map((x, i) => i === idx ? { ...x, qty: e.target.value } : x) }))} placeholder="Qty" style={{ ...inputStyle, width: 70, padding: '9px 8px', textAlign: 'center' }} />
                          <span style={{ fontSize: 13, color: '#8e8e93' }}>×</span>
                          <input type="number" min="0" step="1000" value={it.price} onChange={e => setBillForm(f => ({ ...f, items: f.items.map((x, i) => i === idx ? { ...x, price: e.target.value } : x) }))} placeholder="Harga" style={{ ...inputStyle, flex: 1, padding: '9px 10px', textAlign: 'right' }} />
                          <span style={{ fontSize: 12.5, fontWeight: 700, color: '#1c1c1e', minWidth: 72, textAlign: 'right' }}>{fmtRp(sub)}</span>
                        </div>
                      </div>
                    )
                  })}
                  <button onClick={() => setBillForm(f => ({ ...f, items: [...f.items, { ...EMPTY_ITEM }] }))} style={{ display: 'flex', alignItems: 'center', justifyContent: 'center', gap: 6, background: '#eef7ff', border: 'none', borderRadius: 9, padding: '9px', color: '#007aff', fontSize: 13.5, fontWeight: 600, cursor: 'pointer', ...FF }}>
                    <Plus size={15} /> Tambah Produk
                  </button>
                </div>
                <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', marginTop: 8, padding: '0 4px' }}>
                  <span style={{ fontSize: 13.5, fontWeight: 700, color: '#1c1c1e' }}>Total Nota</span>
                  <span style={{ fontSize: 16, fontWeight: 800, color: '#007aff' }}>{fmtRp(itemsSum(billForm.items))}</span>
                </div>
              </div>

              <Field label="Atau Total Manual (kalau tanpa rincian produk)"><input type="number" min="0" step="1000" value={billForm.amount} onChange={e => setBillForm(f => ({ ...f, amount: e.target.value }))} placeholder="0" style={inputStyle} disabled={itemsSum(billForm.items) > 0} /></Field>

              <Field label="Tanggal Nota"><input type="date" value={billForm.billDate} onChange={e => setBillForm(f => ({ ...f, billDate: e.target.value, dueDate: f.tempoDays ? addDays(e.target.value, f.tempoDays) : f.dueDate }))} style={inputStyle} /></Field>
              <Field label="Jatuh Tempo">
                <select value={billForm.tempoDays} onChange={e => { const d = e.target.value; setBillForm(f => ({ ...f, tempoDays: d, dueDate: d ? addDays(f.billDate, d) : f.dueDate })) }} style={{ ...inputStyle, appearance: 'auto' }}>
                  <option value="">Pilih tempo (hari)…</option>
                  {Array.from({ length: 30 }, (_, i) => i + 1).map(n => <option key={n} value={n}>{n} hari</option>)}
                </select>
                <input type="date" value={billForm.dueDate} onChange={e => setBillForm(f => ({ ...f, dueDate: e.target.value, tempoDays: '' }))} style={{ ...inputStyle, marginTop: 8 }} />
                {billForm.dueDate && (
                  <p style={{ fontSize: 11.5, color: '#8e8e93', margin: '6px 2px 0' }}>
                    Jatuh tempo: <b style={{ color: '#1c1c1e' }}>{fmtDate(billForm.dueDate)}</b>{billForm.tempoDays ? ` (${billForm.tempoDays} hari dari tanggal nota)` : ''}
                  </p>
                )}
              </Field>
              <Field label="Catatan (opsional)"><textarea value={billForm.note} onChange={e => setBillForm(f => ({ ...f, note: e.target.value }))} rows={2} placeholder="mis. udang 50kg + ongkir" style={{ ...inputStyle, resize: 'none', lineHeight: 1.5 }} /></Field>
              <button onClick={saveBill} disabled={saving} style={{ width: '100%', marginTop: 4, padding: 14, background: '#007aff', color: '#fff', border: 'none', borderRadius: 13, fontSize: 15, fontWeight: 700, cursor: saving ? 'default' : 'pointer', ...FF }}>{editBill ? 'Simpan Perubahan' : 'Simpan Nota'}</button>
            </div>
          </div>
        </div>
      )}

      {/* Konfirmasi hapus */}
      {confirmDel && (
        <div style={{ position: 'fixed', inset: 0, zIndex: 60, background: 'rgba(0,0,0,0.45)', display: 'flex', alignItems: 'center', justifyContent: 'center', padding: 20 }}>
          <div style={{ background: 'white', borderRadius: 16, width: '100%', maxWidth: 300, textAlign: 'center', boxShadow: '0 20px 60px rgba(0,0,0,0.2)', overflow: 'hidden', ...FF }}>
            <div style={{ padding: '24px 20px 16px' }}>
              <p style={{ fontSize: 17, fontWeight: 700, color: '#1c1c1e', margin: '0 0 6px' }}>Hapus {confirmDel.type === 'supplier' ? 'Supplier?' : 'Nota?'}</p>
              <p style={{ fontSize: 13.5, color: '#8e8e93', margin: 0, lineHeight: 1.5 }}>
                {confirmDel.type === 'supplier' ? `${confirmDel.name} dan semua notanya akan dihapus.` : `${confirmDel.name} akan dihapus.`}
              </p>
            </div>
            <div style={{ borderTop: '0.5px solid #f0f0f0' }}>
              <button onClick={doDelete} style={{ display: 'block', width: '100%', padding: 13, background: 'none', border: 'none', cursor: 'pointer', fontSize: 16, fontWeight: 600, color: '#ff3b30', borderBottom: '0.5px solid #f0f0f0', ...FF }}>Hapus</button>
              <button onClick={() => setConfirmDel(null)} style={{ display: 'block', width: '100%', padding: 13, background: 'none', border: 'none', cursor: 'pointer', fontSize: 16, color: '#007aff', ...FF }}>Batal</button>
            </div>
          </div>
        </div>
      )}
    </div>
  )
}
