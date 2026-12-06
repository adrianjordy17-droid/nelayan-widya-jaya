import { useState, useEffect, useMemo, useCallback } from 'react'
import { supabase } from '../lib/supabase'
import { ChevronLeft, ChevronRight, Calendar, Wallet, Truck } from 'lucide-react'

const MONTH_NAMES = ['Januari','Februari','Maret','April','Mei','Juni','Juli','Agustus','September','Oktober','November','Desember']
const DAY_NAMES = ['Minggu','Senin','Selasa','Rabu','Kamis','Jumat','Sabtu']
function currentYM() { const n = new Date(); return `${n.getFullYear()}-${String(n.getMonth()+1).padStart(2,'0')}` }
function shiftMonth(ym, delta) { const [y,m]=ym.split('-').map(Number); const d=new Date(y,m-1+delta,1); return `${d.getFullYear()}-${String(d.getMonth()+1).padStart(2,'0')}` }
function fmtMonth(ym) { const [y,m]=ym.split('-').map(Number); return `${MONTH_NAMES[m-1]} ${y}` }
function fmtRp(n) { if (n == null) return 'Rp 0'; return 'Rp ' + Math.round(n).toLocaleString('id-ID') }
function fmtDateFull(d) { if(!d) return ''; const dt=new Date(d+'T00:00:00'); return `${DAY_NAMES[dt.getDay()]}, ${dt.getDate()} ${MONTH_NAMES[dt.getMonth()]} ${dt.getFullYear()}` }

const card = { background:'#fff', borderRadius:16, padding:'16px 18px', boxShadow:'0 1px 3px rgba(0,0,0,0.07), 0 1px 2px rgba(0,0,0,0.04)' }

export default function Expenses() {
  const [month, setMonth] = useState(currentYM)
  const [rows, setRows] = useState([])
  const [loading, setLoading] = useState(true)

  const monthStart = month + '-01'
  const monthEnd = shiftMonth(month, 1) + '-01'

  const load = useCallback(async () => {
    setLoading(true)
    const { data } = await supabase
      .from('delivery_reports')
      .select('id, client_name, delivery_date, courier_name, adm_fee, do_ref')
      .not('adm_fee', 'is', null)
      .gte('delivery_date', monthStart).lt('delivery_date', monthEnd)
      .order('delivery_date', { ascending: false })
    setRows((data || [])
      .filter(d => Number(d.adm_fee) > 0)
      .map(d => ({
        id: d.id,
        clientName: (d.client_name || '').trim() || 'Tanpa Nama',
        date: (d.delivery_date || '').slice(0, 10),
        courier: (d.courier_name || '').trim(),
        amount: Number(d.adm_fee) || 0,
        ref: d.do_ref || '',
      })))
    setLoading(false)
  }, [monthStart, monthEnd])

  useEffect(() => { load() }, [load])

  // Auto-sinkron: begitu admin input biaya adm di Terima Barang, halaman ini ikut update
  useEffect(() => {
    const ch = supabase.channel('expenses-sync')
      .on('postgres_changes', { event: '*', schema: 'public', table: 'delivery_reports' }, () => load())
      .subscribe()
    return () => { supabase.removeChannel(ch) }
  }, [load])

  // Kelompokkan per tanggal (hari)
  const byDate = useMemo(() => {
    const m = {}
    rows.forEach(r => { (m[r.date] = m[r.date] || []).push(r) })
    return Object.keys(m).sort().reverse().map(date => ({
      date,
      items: m[date].sort((a, b) => b.amount - a.amount),
      total: m[date].reduce((s, r) => s + r.amount, 0),
    }))
  }, [rows])

  // Akumulasi per vendor
  const byVendor = useMemo(() => {
    const m = {}
    rows.forEach(r => { if (!m[r.clientName]) m[r.clientName] = { name: r.clientName, total: 0, count: 0 }; m[r.clientName].total += r.amount; m[r.clientName].count += 1 })
    return Object.values(m).sort((a, b) => b.total - a.total)
  }, [rows])

  const grandTotal = rows.reduce((s, r) => s + r.amount, 0)

  return (
    <div style={{ maxWidth: 760, margin: '0 auto', fontFamily: '-apple-system, BlinkMacSystemFont, system-ui, sans-serif' }}>

      <div style={{ marginBottom: 16 }}>
        <h1 style={{ fontSize: 22, fontWeight: 700, color: '#1c1c1e', margin: 0 }}>Pengeluaran Kirim</h1>
        <p style={{ fontSize: 13, color: '#8e8e93', margin: '4px 0 0' }}>Biaya adm / operasional pengiriman yang di-input saat Terima Barang — terakumulasi per tanggal &amp; per vendor.</p>
      </div>

      {/* Month nav */}
      <div style={{ ...card, marginBottom: 12, display: 'flex', alignItems: 'center', justifyContent: 'space-between', padding: '11px 16px' }}>
        <button onClick={() => setMonth(m => shiftMonth(m, -1))} style={{ background: 'none', border: 'none', cursor: 'pointer', color: '#8e8e93', padding: 4, display: 'flex' }}><ChevronLeft size={18} /></button>
        <div style={{ display: 'flex', alignItems: 'center', gap: 8 }}>
          <Calendar size={14} color="#ff9500" />
          <span style={{ fontSize: 15, fontWeight: 700, color: '#1c1c1e' }}>{fmtMonth(month)}</span>
          {month === currentYM() && <span style={{ fontSize: 10, background: '#ff9500', color: 'white', borderRadius: 20, padding: '2px 8px', fontWeight: 700 }}>Bulan Ini</span>}
        </div>
        <button onClick={() => setMonth(m => shiftMonth(m, 1))} disabled={month === currentYM()} style={{ background: 'none', border: 'none', cursor: month === currentYM() ? 'default' : 'pointer', color: month === currentYM() ? '#c7c7cc' : '#8e8e93', padding: 4, display: 'flex' }}><ChevronRight size={18} /></button>
      </div>

      {/* Ringkasan */}
      <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fit, minmax(150px, 1fr))', gap: 10, marginBottom: 14 }}>
        <div style={{ ...card, padding: '14px 16px' }}>
          <div style={{ fontSize: 11, color: '#8e8e93', fontWeight: 500 }}>Total Pengeluaran</div>
          <div style={{ fontSize: 20, fontWeight: 800, color: '#ff3b30', marginTop: 3, letterSpacing: -0.5 }}>{loading ? '–' : fmtRp(grandTotal)}</div>
        </div>
        <div style={{ ...card, padding: '14px 16px' }}>
          <div style={{ fontSize: 11, color: '#8e8e93', fontWeight: 500 }}>Jumlah Kiriman</div>
          <div style={{ fontSize: 20, fontWeight: 800, color: '#007aff', marginTop: 3 }}>{loading ? '–' : `${rows.length}x`}</div>
        </div>
        <div style={{ ...card, padding: '14px 16px' }}>
          <div style={{ fontSize: 11, color: '#8e8e93', fontWeight: 500 }}>Vendor</div>
          <div style={{ fontSize: 20, fontWeight: 800, color: '#af52de', marginTop: 3 }}>{loading ? '–' : `${byVendor.length} vendor`}</div>
        </div>
      </div>

      {/* Per tanggal */}
      {loading ? (
        <div style={{ ...card, textAlign: 'center', color: '#c7c7cc', fontSize: 13, padding: '40px' }}>Memuat…</div>
      ) : byDate.length === 0 ? (
        <div style={{ ...card, textAlign: 'center', padding: '48px 24px' }}>
          <Wallet size={34} color="#c7c7cc" style={{ margin: '0 auto 12px', display: 'block' }} />
          <p style={{ color: '#8e8e93', fontSize: 15, margin: 0 }}>Belum ada pengeluaran kirim di {fmtMonth(month)}</p>
          <p style={{ color: '#c7c7cc', fontSize: 13, marginTop: 4 }}>Muncul otomatis begitu admin isi biaya adm di Terima Barang</p>
        </div>
      ) : (
        <div style={{ display: 'flex', flexDirection: 'column', gap: 14 }}>
          {byDate.map(grp => (
            <div key={grp.date} style={{ ...card, padding: 0, overflow: 'hidden' }}>
              <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', padding: '12px 16px', background: '#fff8ef', borderBottom: '1px solid #f0f0f0' }}>
                <div style={{ display: 'flex', alignItems: 'center', gap: 8 }}>
                  <Calendar size={14} color="#ff9500" />
                  <span style={{ fontSize: 13.5, fontWeight: 700, color: '#1c1c1e' }}>{fmtDateFull(grp.date)}</span>
                </div>
                <span style={{ fontSize: 13.5, fontWeight: 800, color: '#ff3b30' }}>{fmtRp(grp.total)}</span>
              </div>
              {grp.items.map((r, i) => (
                <div key={r.id} style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', padding: '11px 16px', borderBottom: i < grp.items.length - 1 ? '0.5px solid #f6f6f6' : 'none' }}>
                  <div style={{ display: 'flex', alignItems: 'center', gap: 10, minWidth: 0 }}>
                    <div style={{ width: 30, height: 30, borderRadius: 8, background: '#fff3e0', display: 'flex', alignItems: 'center', justifyContent: 'center', flexShrink: 0 }}>
                      <Truck size={15} color="#ff9500" />
                    </div>
                    <div style={{ minWidth: 0 }}>
                      <div style={{ fontSize: 14, fontWeight: 600, color: '#1c1c1e', overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap' }}>{r.clientName}</div>
                      <div style={{ fontSize: 11.5, color: '#aeaeb2' }}>{r.courier ? `Kurir: ${r.courier}` : 'Kurir: –'}{r.ref ? ` · ${r.ref}` : ''}</div>
                    </div>
                  </div>
                  <span style={{ fontSize: 14, fontWeight: 700, color: '#1c1c1e', flexShrink: 0, marginLeft: 10 }}>{fmtRp(r.amount)}</span>
                </div>
              ))}
            </div>
          ))}
        </div>
      )}

      {/* Akumulasi per vendor */}
      {!loading && byVendor.length > 0 && (
        <div style={{ ...card, marginTop: 14, marginBottom: 24 }}>
          <div style={{ fontSize: 14, fontWeight: 700, color: '#1c1c1e', marginBottom: 10 }}>Total Pengeluaran per Vendor</div>
          {byVendor.map((v, i) => (
            <div key={v.name} style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', padding: '9px 0', borderBottom: i < byVendor.length - 1 ? '1px solid #f6f6f6' : 'none' }}>
              <div style={{ minWidth: 0 }}>
                <div style={{ fontSize: 13.5, fontWeight: 600, color: '#1c1c1e', overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap' }}>{v.name}</div>
                <div style={{ fontSize: 11.5, color: '#aeaeb2' }}>{v.count}x kirim</div>
              </div>
              <span style={{ fontSize: 14, fontWeight: 700, color: '#ff3b30', flexShrink: 0, marginLeft: 10 }}>{fmtRp(v.total)}</span>
            </div>
          ))}
          <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', marginTop: 10, paddingTop: 12, borderTop: '2px solid #1c1c1e' }}>
            <span style={{ fontSize: 14, fontWeight: 700, color: '#1c1c1e' }}>Total Semua Vendor</span>
            <span style={{ fontSize: 16, fontWeight: 800, color: '#ff3b30' }}>{fmtRp(grandTotal)}</span>
          </div>
        </div>
      )}
    </div>
  )
}
