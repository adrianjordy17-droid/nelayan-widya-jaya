import { useState, useEffect, useMemo, useCallback } from 'react'
import { supabase } from '../lib/supabase'
import { useAuth } from '../contexts/AuthContext'
import { ChevronLeft, ChevronRight, Calendar, Lock, Wallet, Check } from 'lucide-react'

const MONTH_NAMES = ['Januari','Februari','Maret','April','Mei','Juni','Juli','Agustus','September','Oktober','November','Desember']
const DAY_NAMES = ['Minggu','Senin','Selasa','Rabu','Kamis','Jumat','Sabtu']
function currentYM() { const n = new Date(); return `${n.getFullYear()}-${String(n.getMonth()+1).padStart(2,'0')}` }
function shiftMonth(ym, delta) { const [y,m]=ym.split('-').map(Number); const d=new Date(y,m-1+delta,1); return `${d.getFullYear()}-${String(d.getMonth()+1).padStart(2,'0')}` }
function fmtMonth(ym) { const [y,m]=ym.split('-').map(Number); return `${MONTH_NAMES[m-1]} ${y}` }
function fmtRp(n) { if (n == null) return 'Rp 0'; return 'Rp ' + Math.round(n).toLocaleString('id-ID') }
function fmtRpShort(n) { const a=Math.abs(n||0); if(a>=1e9) return `${n<0?'-':''}Rp ${(a/1e9).toFixed(1)}M`; if(a>=1e6) return `${n<0?'-':''}Rp ${(a/1e6).toFixed(1)}jt`; if(a>=1e3) return `${n<0?'-':''}Rp ${(a/1e3).toFixed(0)}rb`; return `${n<0?'-':''}Rp ${Math.round(a).toLocaleString('id-ID')}` }
function fmtDateFull(d) { if(!d) return ''; const dt=new Date(d+'T00:00:00'); return `${DAY_NAMES[dt.getDay()]}, ${dt.getDate()} ${MONTH_NAMES[dt.getMonth()]} ${dt.getFullYear()}` }
function itemsTotal(items){ if(!Array.isArray(items)) return 0; return items.reduce((s,it)=>s+((Number(it.qty)||0)*(Number(it.price)||0)),0) }
function docTotal(d){ return d.total || itemsTotal(d.items) }

const card = { background:'#fff', borderRadius:16, padding:'16px 18px', boxShadow:'0 1px 3px rgba(0,0,0,0.07), 0 1px 2px rgba(0,0,0,0.04)' }

export default function Payment() {
  const { isRole } = useAuth()
  const isOwner = isRole('owner')

  const [month, setMonth] = useState(currentYM)
  const [rows, setRows] = useState([])      // SO sudah dibayar bulan ini
  const [loading, setLoading] = useState(true)

  const monthStart = month + '-01'
  const monthEnd = shiftMonth(month, 1) + '-01'

  const load = useCallback(async () => {
    setLoading(true)
    const { data } = await supabase
      .from('documents')
      .select('id,number,client_name,total,items,paid_at,payment_note')
      .eq('type', 'SO')
      .not('paid_at', 'is', null)
      .gte('paid_at', monthStart).lt('paid_at', monthEnd)
      .order('paid_at', { ascending: false })
    setRows((data || []).map(d => ({
      id: d.id, number: d.number || '',
      clientName: (d.client_name || '').trim() || 'Tanpa Nama',
      amount: docTotal(d),
      paidAt: (d.paid_at || '').slice(0, 10),
      note: d.payment_note || '',
    })))
    setLoading(false)
  }, [monthStart, monthEnd])

  useEffect(() => { if (isOwner) load() }, [isOwner, load])

  // Auto-sinkron: begitu admin input pembayaran, halaman ini ikut ter-update
  useEffect(() => {
    if (!isOwner) return
    const ch = supabase.channel('payment-sync')
      .on('postgres_changes', { event: '*', schema: 'public', table: 'documents' }, () => load())
      .subscribe()
    return () => { supabase.removeChannel(ch) }
  }, [isOwner, load])

  // Kelompokkan per tanggal
  const byDate = useMemo(() => {
    const m = {}
    rows.forEach(r => { (m[r.paidAt] = m[r.paidAt] || []).push(r) })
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

  if (!isOwner) {
    return (
      <div style={{ maxWidth: 420, margin: '60px auto', textAlign: 'center', color: '#8e8e93' }}>
        <Lock size={34} color="#c7c7cc" style={{ margin: '0 auto 12px', display: 'block' }} />
        <p style={{ fontSize: 16, fontWeight: 700, color: '#1c1c1e', margin: 0 }}>Khusus Owner</p>
        <p style={{ fontSize: 13, marginTop: 6 }}>Halaman pembayaran hanya bisa dilihat oleh owner.</p>
      </div>
    )
  }

  return (
    <div style={{ maxWidth: 760, margin: '0 auto', fontFamily: '-apple-system, BlinkMacSystemFont, system-ui, sans-serif' }}>

      <div style={{ marginBottom: 16 }}>
        <h1 style={{ fontSize: 22, fontWeight: 700, color: '#1c1c1e', margin: 0 }}>Payment</h1>
        <p style={{ fontSize: 13, color: '#8e8e93', margin: '4px 0 0' }}>Pembayaran vendor yang sudah di-input admin — ter-sinkron otomatis, terakumulasi per tanggal &amp; per vendor. Khusus owner.</p>
      </div>

      {/* Month nav */}
      <div style={{ ...card, marginBottom: 12, display: 'flex', alignItems: 'center', justifyContent: 'space-between', padding: '11px 16px' }}>
        <button onClick={() => setMonth(m => shiftMonth(m, -1))} style={{ background: 'none', border: 'none', cursor: 'pointer', color: '#8e8e93', padding: 4, display: 'flex' }}><ChevronLeft size={18} /></button>
        <div style={{ display: 'flex', alignItems: 'center', gap: 8 }}>
          <Calendar size={14} color="#007aff" />
          <span style={{ fontSize: 15, fontWeight: 700, color: '#1c1c1e' }}>{fmtMonth(month)}</span>
          {month === currentYM() && <span style={{ fontSize: 10, background: '#007aff', color: 'white', borderRadius: 20, padding: '2px 8px', fontWeight: 700 }}>Bulan Ini</span>}
        </div>
        <button onClick={() => setMonth(m => shiftMonth(m, 1))} disabled={month === currentYM()} style={{ background: 'none', border: 'none', cursor: month === currentYM() ? 'default' : 'pointer', color: month === currentYM() ? '#c7c7cc' : '#8e8e93', padding: 4, display: 'flex' }}><ChevronRight size={18} /></button>
      </div>

      {/* Ringkasan */}
      <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fit, minmax(150px, 1fr))', gap: 10, marginBottom: 14 }}>
        <div style={{ ...card, padding: '14px 16px' }}>
          <div style={{ fontSize: 11, color: '#8e8e93', fontWeight: 500 }}>Total Diterima</div>
          <div style={{ fontSize: 20, fontWeight: 800, color: '#34c759', marginTop: 3, letterSpacing: -0.5 }}>{loading ? '–' : fmtRp(grandTotal)}</div>
        </div>
        <div style={{ ...card, padding: '14px 16px' }}>
          <div style={{ fontSize: 11, color: '#8e8e93', fontWeight: 500 }}>Jumlah Transaksi</div>
          <div style={{ fontSize: 20, fontWeight: 800, color: '#007aff', marginTop: 3 }}>{loading ? '–' : `${rows.length} bayar`}</div>
        </div>
        <div style={{ ...card, padding: '14px 16px' }}>
          <div style={{ fontSize: 11, color: '#8e8e93', fontWeight: 500 }}>Vendor Bayar</div>
          <div style={{ fontSize: 20, fontWeight: 800, color: '#af52de', marginTop: 3 }}>{loading ? '–' : `${byVendor.length} vendor`}</div>
        </div>
      </div>

      {/* Per tanggal */}
      {loading ? (
        <div style={{ ...card, textAlign: 'center', color: '#c7c7cc', fontSize: 13, padding: '40px' }}>Memuat…</div>
      ) : byDate.length === 0 ? (
        <div style={{ ...card, textAlign: 'center', padding: '48px 24px' }}>
          <Wallet size={34} color="#c7c7cc" style={{ margin: '0 auto 12px', display: 'block' }} />
          <p style={{ color: '#8e8e93', fontSize: 15, margin: 0 }}>Belum ada pembayaran di {fmtMonth(month)}</p>
          <p style={{ color: '#c7c7cc', fontSize: 13, marginTop: 4 }}>Muncul otomatis begitu admin tandai SO sudah dibayar</p>
        </div>
      ) : (
        <div style={{ display: 'flex', flexDirection: 'column', gap: 14 }}>
          {byDate.map(grp => (
            <div key={grp.date} style={{ ...card, padding: 0, overflow: 'hidden' }}>
              <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', padding: '12px 16px', background: '#f8fafc', borderBottom: '1px solid #f0f0f0' }}>
                <div style={{ display: 'flex', alignItems: 'center', gap: 8 }}>
                  <Calendar size={14} color="#007aff" />
                  <span style={{ fontSize: 13.5, fontWeight: 700, color: '#1c1c1e' }}>{fmtDateFull(grp.date)}</span>
                </div>
                <span style={{ fontSize: 13.5, fontWeight: 800, color: '#34c759' }}>{fmtRp(grp.total)}</span>
              </div>
              {grp.items.map((r, i) => (
                <div key={r.id} style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', padding: '11px 16px', borderBottom: i < grp.items.length - 1 ? '0.5px solid #f6f6f6' : 'none' }}>
                  <div style={{ display: 'flex', alignItems: 'center', gap: 10, minWidth: 0 }}>
                    <div style={{ width: 30, height: 30, borderRadius: 8, background: '#f0fdf4', display: 'flex', alignItems: 'center', justifyContent: 'center', flexShrink: 0 }}>
                      <Check size={15} color="#1b7a5a" />
                    </div>
                    <div style={{ minWidth: 0 }}>
                      <div style={{ fontSize: 14, fontWeight: 600, color: '#1c1c1e', overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap' }}>{r.clientName}</div>
                      <div style={{ fontSize: 11.5, color: '#aeaeb2' }}>{r.number}{r.note ? ` · ${r.note}` : ''}</div>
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
          <div style={{ fontSize: 14, fontWeight: 700, color: '#1c1c1e', marginBottom: 10 }}>Total Pembayaran per Vendor</div>
          {byVendor.map((v, i) => (
            <div key={v.name} style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', padding: '9px 0', borderBottom: i < byVendor.length - 1 ? '1px solid #f6f6f6' : 'none' }}>
              <div style={{ minWidth: 0 }}>
                <div style={{ fontSize: 13.5, fontWeight: 600, color: '#1c1c1e', overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap' }}>{v.name}</div>
                <div style={{ fontSize: 11.5, color: '#aeaeb2' }}>{v.count}x bayar</div>
              </div>
              <span style={{ fontSize: 14, fontWeight: 700, color: '#34c759', flexShrink: 0, marginLeft: 10 }}>{fmtRp(v.total)}</span>
            </div>
          ))}
          <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', marginTop: 10, paddingTop: 12, borderTop: '2px solid #1c1c1e' }}>
            <span style={{ fontSize: 14, fontWeight: 700, color: '#1c1c1e' }}>Total Semua Vendor</span>
            <span style={{ fontSize: 16, fontWeight: 800, color: '#34c759' }}>{fmtRp(grandTotal)}</span>
          </div>
        </div>
      )}
    </div>
  )
}
