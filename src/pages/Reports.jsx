import { useState, useEffect, useMemo } from 'react'
import { supabase } from '../lib/supabase'
import { useAuth } from '../contexts/AuthContext'
import * as XLSX from 'xlsx'

function itemsTotal(items) {
  if (!Array.isArray(items)) return 0
  return items.reduce((sum, it) => sum + ((Number(it.qty) || 0) * (Number(it.price) || 0)), 0)
}

function docTotal(d) {
  return d.total || itemsTotal(d.items)
}

function formatRp(n) {
  if (n >= 1000000) return `Rp ${(n / 1000000).toFixed(1).replace('.', ',')}jt`
  if (n >= 1000) return `Rp ${(n / 1000).toFixed(0)}rb`
  return `Rp ${Math.round(n).toLocaleString('id-ID')}`
}

function formatRpFull(n) {
  return 'Rp ' + Math.round(n).toLocaleString('id-ID')
}

function LineChart({ data }) {
  if (!data || data.length < 2) {
    return (
      <div style={{ height: 180, display: 'flex', alignItems: 'center', justifyContent: 'center', color: '#c7c7cc', fontSize: 13 }}>
        Tidak cukup data untuk grafik
      </div>
    )
  }

  const W = 600, H = 200
  const pad = { top: 16, right: 16, bottom: 32, left: 52 }
  const cW = W - pad.left - pad.right
  const cH = H - pad.top - pad.bottom

  const values = data.map(d => d.value)
  const maxVal = Math.max(...values, 1)

  const xs = (i) => (i / (data.length - 1)) * cW
  const ys = (v) => cH - (v / maxVal) * cH

  const pts = data.map((d, i) => ({ x: xs(i), y: ys(d.value) }))

  let linePath = `M ${pts[0].x} ${pts[0].y}`
  for (let i = 1; i < pts.length; i++) {
    const p = pts[i - 1], c = pts[i]
    const mx = (p.x + c.x) / 2
    linePath += ` C ${mx} ${p.y} ${mx} ${c.y} ${c.x} ${c.y}`
  }

  const areaPath = linePath + ` L ${pts[pts.length - 1].x} ${cH} L ${pts[0].x} ${cH} Z`

  const yTicks = [0, 0.25, 0.5, 0.75, 1].map(r => {
    const val = maxVal * r
    return {
      y: ys(val),
      label: val >= 1000000 ? `${(val / 1000000).toFixed(1)}jt` : val >= 1000 ? `${(val / 1000).toFixed(0)}rb` : `${Math.round(val)}`
    }
  })

  const step = Math.max(1, Math.floor(data.length / 4))
  const xLabels = data.map((d, i) => ({ i, label: d.label })).filter((_, i) => i % step === 0 || i === data.length - 1)

  return (
    <svg viewBox={`0 0 ${W} ${H}`} style={{ width: '100%', height: 180 }}>
      <defs>
        <linearGradient id="reportChartGrad" x1="0" y1="0" x2="0" y2="1">
          <stop offset="0%" stopColor="#007AFF" stopOpacity="0.22" />
          <stop offset="100%" stopColor="#007AFF" stopOpacity="0.01" />
        </linearGradient>
      </defs>
      <g transform={`translate(${pad.left},${pad.top})`}>
        {yTicks.map((t, i) => (
          <g key={i}>
            <line x1={0} y1={t.y} x2={cW} y2={t.y} stroke="#f2f2f7" strokeWidth={1} />
            <text x={-6} y={t.y + 4} textAnchor="end" fontSize={9} fill="#aeaeb2" fontFamily="system-ui">{t.label}</text>
          </g>
        ))}
        <path d={areaPath} fill="url(#reportChartGrad)" />
        <path d={linePath} fill="none" stroke="#007AFF" strokeWidth={2.5} strokeLinecap="round" strokeLinejoin="round" />
        {xLabels.map(({ i, label }) => (
          <text key={i} x={xs(i)} y={cH + 18} textAnchor="middle" fontSize={9} fill="#aeaeb2" fontFamily="system-ui">{label}</text>
        ))}
        <circle cx={pts[pts.length - 1].x} cy={pts[pts.length - 1].y} r={4} fill="#007AFF" />
        <circle cx={pts[pts.length - 1].x} cy={pts[pts.length - 1].y} r={7} fill="#007AFF" fillOpacity={0.15} />
      </g>
    </svg>
  )
}

const MONTHS_SHORT = ['Jan','Feb','Mar','Apr','Mei','Jun','Jul','Agu','Sep','Okt','Nov','Des']
function ymShort(ym){ if(!ym) return ''; const [y,m]=ym.split('-').map(Number); return MONTHS_SHORT[m-1] + (m===1?` '${String(y).slice(2)}`:'') }
function ymLong(ym){ if(!ym) return ''; const [y,m]=ym.split('-').map(Number); return `${MONTHS_SHORT[m-1]} ${y}` }
function shiftYM(ym,delta){ const [y,m]=ym.split('-').map(Number); const d=new Date(y,m-1+delta,1); return `${d.getFullYear()}-${String(d.getMonth()+1).padStart(2,'0')}` }
function niceMax(v){ if(v<=0) return 1; const mag=Math.pow(10,Math.floor(Math.log10(v))); const nn=v/mag; const s=nn<=1?1:nn<=2?2:nn<=2.5?2.5:nn<=5?5:10; return s*mag }

function buildMonthSeries(docs, n = 12) {
  const today = new Date()
  const curYM = `${today.getFullYear()}-${String(today.getMonth()+1).padStart(2,'0')}`
  const start = shiftYM(curYM, -(n - 1))
  const totals = {}
  ;(docs || []).forEach(d => {
    if (d.status === 'cancelled') return
    const ym = (d.date || '').slice(0, 7)
    if (!ym) return
    totals[ym] = (totals[ym] || 0) + docTotal(d)
  })
  const out = []
  for (let i = 0; i < n; i++) { const ym = shiftYM(start, i); out.push({ ym, label: ymShort(ym), total: totals[ym] || 0 }) }
  return out
}

function auditOmset(series) {
  const filled = series.filter(s => s.total > 0)
  const n = filled.length
  if (n === 0) return { n: 0, flags: {} }
  const vals = filled.map(s => s.total)
  const total = vals.reduce((a, b) => a + b, 0)
  const avg = total / n
  const sorted = [...filled].sort((a, b) => a.total - b.total)
  const minM = sorted[0], maxM = sorted[sorted.length - 1]
  const variance = vals.reduce((a, v) => a + Math.pow(v - avg, 2), 0) / n
  const sd = Math.sqrt(variance); const cv = avg ? sd / avg : 0
  const pts = []; series.forEach((s, i) => { if (s.total > 0) pts.push([i, s.total]) })
  let slope = 0, slopePct = 0, fit = null, intercept = 0
  if (pts.length >= 2) {
    const mx = pts.reduce((a, p) => a + p[0], 0) / pts.length
    const my = pts.reduce((a, p) => a + p[1], 0) / pts.length
    let num = 0, den = 0; pts.forEach(p => { num += (p[0]-mx)*(p[1]-my); den += Math.pow(p[0]-mx,2) })
    slope = den ? num/den : 0; intercept = my - slope*mx; slopePct = avg ? slope/avg*100 : 0; fit = i => intercept + slope*i
  }
  const moms = []
  for (let i = 1; i < series.length; i++) { if (series[i].total>0 && series[i-1].total>0) moms.push((series[i].total-series[i-1].total)/series[i-1].total*100) }
  const momAvg = moms.length ? moms.reduce((a,b)=>a+b,0)/moms.length : null
  const first = filled[0], last = filled[filled.length-1]
  const totalGrowth = first.total ? (last.total-first.total)/first.total*100 : null
  const flags = {}
  if (n >= 4 && sd > 0) filled.forEach(s => { const z=(s.total-avg)/sd; if (Math.abs(z)>1.5) flags[s.ym]=z })
  let decline = 0
  for (let i = series.length-1; i >= 1; i--) { const a=series[i].total, b=series[i-1].total; if (a===0) continue; if (b===0) break; if (a<b) decline++; else break }
  const projection = fit ? Math.max(0, fit(series.length)) : null
  const projYM = shiftYM(series[series.length-1].ym, 1)
  return { n, total, avg, minM, maxM, cv, sd, slope, slopePct, fit, momAvg, totalGrowth, flags, decline, projection, projYM, first, last }
}

function auditFindings(a) {
  const f = []
  if (!a.n) return f
  const sp = a.slopePct || 0
  if (sp > 3) f.push(['baik', `Omset cenderung naik ~${sp.toFixed(1)}% dari rata-rata tiap bulan. Pertahankan.`])
  else if (sp < -3) f.push(['kritis', `Omset cenderung turun ~${Math.abs(sp).toFixed(1)}% dari rata-rata tiap bulan. Telusuri penyebabnya.`])
  else f.push(['perhati', `Omset relatif datar (${sp>=0?'+':''}${sp.toFixed(1)}%/bln) — bertahan tapi belum tumbuh.`])
  if (a.decline >= 3) f.push(['kritis', `Omset turun ${a.decline} bulan berturut-turut. Ini pola, bukan kebetulan.`])
  if (a.cv > 0.35) f.push(['perhati', `Fluktuasi tinggi (${Math.round(a.cv*100)}%). Selisih bulan terbaik & terburuk ${formatRpFull(a.maxM.total - a.minM.total)} — siapkan cadangan kas.`])
  else if (a.cv < 0.15) f.push(['baik', `Omset stabil (fluktuasi ${Math.round(a.cv*100)}%). Perencanaan kas bisa pakai rata-rata.`])
  const flagged = Object.keys(a.flags)
  if (flagged.length) f.push(['perhati', `Bulan janggal: ${flagged.map(ym=>ymLong(ym)).join(', ')} — menyimpang jauh dari rata-rata, cek penyebab (promo besar/libur/salah input).`])
  if (a.maxM && a.minM) f.push(['info', `Tertinggi ${ymLong(a.maxM.ym)} (${formatRpFull(a.maxM.total)}), terendah ${ymLong(a.minM.ym)} (${formatRpFull(a.minM.total)}).`])
  if (a.projection != null) f.push(['info', `Perkiraan ${ymLong(a.projYM)}: ~${formatRpFull(a.projection)} bila tren berlanjut (kasar, abaikan musiman).`])
  return f
}

function MonthlyBarChart({ series, audit }) {
  if (!series || !series.length) return <div style={{ height: 180, display:'flex', alignItems:'center', justifyContent:'center', color:'#c7c7cc', fontSize:13 }}>Belum ada data</div>
  const W=600, H=220, padL=46, padR=10, padT=14, padB=26
  const plotW=W-padL-padR, plotH=H-padT-padB
  const maxV=niceMax(Math.max(...series.map(s=>s.total),1))
  const y=v=>padT+plotH-(v/maxV)*plotH
  const slot=plotW/series.length, bw=Math.min(32, slot*0.62)
  const fmtAxis=v=> v>=1e9?`${(v/1e9).toFixed(1)}M`: v>=1e6?`${(v/1e6).toFixed(0)}jt`: v>=1e3?`${(v/1e3).toFixed(0)}rb`:`${Math.round(v)}`
  return (
    <svg viewBox={`0 0 ${W} ${H}`} style={{ width:'100%', height:200 }}>
      {[0,.25,.5,.75,1].map((r,i)=>{ const val=maxV*r; const gy=padT+plotH-(r*plotH); return <g key={i}><line x1={padL} y1={gy} x2={W-padR} y2={gy} stroke="#f2f2f7" /><text x={padL-6} y={gy+3} textAnchor="end" fontSize={9} fill="#aeaeb2" fontFamily="system-ui">{fmtAxis(val)}</text></g> })}
      {series.map((s,i)=>{ const cx=padL+slot*i+slot/2; const lbl=<text key={`t${i}`} x={cx} y={H-8} textAnchor="middle" fontSize={9} fill={s.total>0?'#8e8e93':'#c7c7cc'} fontFamily="system-ui">{s.label}</text>; if(s.total<=0) return lbl; const top=y(s.total); const flagged=audit && audit.flags && audit.flags[s.ym]!=null; return <g key={i}><rect x={cx-bw/2} y={top} width={bw} height={Math.max(1,padT+plotH-top)} rx={3} fill={flagged?'#FF9500':'#007AFF'} opacity={0.9}><title>{ymLong(s.ym)}: {formatRpFull(s.total)}</title></rect>{lbl}</g> })}
      {audit && audit.avg>0 && <line x1={padL} y1={y(audit.avg)} x2={W-padR} y2={y(audit.avg)} stroke="#8e8e93" strokeDasharray="4 4" strokeWidth={1} />}
      {audit && audit.fit && (()=>{ const x0=padL+slot/2, x1=padL+slot*(series.length-1)+slot/2; const v0=Math.max(0,audit.fit(0)), v1=Math.max(0,audit.fit(series.length-1)); return <line x1={x0} y1={y(v0)} x2={x1} y2={y(v1)} stroke={audit.slope<0?'#FF3B30':'#34C759'} strokeWidth={1.8} /> })()}
    </svg>
  )
}

function AuditTile({ label, value, color, sub }) {
  return (
    <div style={{ background:'#f7f8fa', borderRadius:12, padding:'12px 14px' }}>
      <div style={{ fontSize:11, color:'#8e8e93', fontWeight:600 }}>{label}</div>
      <div style={{ fontSize:18, fontWeight:700, color: color||'#1c1c1e', marginTop:2, letterSpacing:-0.3 }}>{value}</div>
      {sub && <div style={{ fontSize:10.5, color:'#aeaeb2', marginTop:2 }}>{sub}</div>}
    </div>
  )
}
const AUDIT_SEV = { kritis:{c:'#FF3B30',l:'Kritis'}, perhati:{c:'#FF9500',l:'Perhatian'}, baik:{c:'#34C759',l:'Baik'}, info:{c:'#8e8e93',l:'Info'} }
function Finding({ sev, text }) {
  const s = AUDIT_SEV[sev] || AUDIT_SEV.info
  return (
    <div style={{ display:'flex', gap:10, alignItems:'flex-start' }}>
      <span style={{ flexShrink:0, fontSize:9.5, fontWeight:700, color:s.c, textTransform:'uppercase', letterSpacing:'.04em', width:62, paddingTop:1 }}>{s.l}</span>
      <span style={{ fontSize:13, color:'#3c3c43', lineHeight:1.45 }}>{text}</span>
    </div>
  )
}

function monthsDiff(a, b) { const [ay,am]=a.split('-').map(Number); const [by,bm]=b.split('-').map(Number); return (by-ay)*12 + (bm-am) }

function auditClients(docs, nMonths = 12) {
  const today = new Date()
  const curYM = `${today.getFullYear()}-${String(today.getMonth()+1).padStart(2,'0')}`
  const startYM = shiftYM(curYM, -(nMonths - 1))
  const win = Math.min(3, nMonths)
  const recentYMs = Array.from({ length: win }, (_, i) => shiftYM(curYM, -i))
  const priorYMs = Array.from({ length: win }, (_, i) => shiftYM(curYM, -(i + win)))
  const byClient = {}
  ;(docs || []).forEach(d => {
    if (d.status === 'cancelled') return
    const ym = (d.date || '').slice(0, 7)
    if (!ym) return
    const name = (d.client_name || '').trim() || 'Tanpa Nama'
    const val = docTotal(d)
    if (!byClient[name]) byClient[name] = { name, months: {}, count: 0, lastYM: '' }
    const c = byClient[name]
    c.months[ym] = (c.months[ym] || 0) + val
    if (ym > c.lastYM) c.lastYM = ym
    if (ym >= startYM) c.count++
  })
  let grandTotal = 0
  const raw = Object.values(byClient).map(c => {
    const total = Object.entries(c.months).reduce((a, [ym, v]) => a + (ym >= startYM ? v : 0), 0)
    const recent = recentYMs.reduce((a, ym) => a + (c.months[ym] || 0), 0)
    const prior = priorYMs.reduce((a, ym) => a + (c.months[ym] || 0), 0)
    const trendPct = prior > 0 ? (recent - prior) / prior * 100 : (recent > 0 ? 100 : 0)
    const gap = c.lastYM ? monthsDiff(c.lastYM, curYM) : 99
    grandTotal += total
    return { name: c.name, total, count: c.count, lastYM: c.lastYM, recent, prior, trendPct, gap }
  })
  const list = raw.filter(c => c.total > 0)
    .map(c => ({ ...c, share: grandTotal ? c.total / grandTotal * 100 : 0 }))
    .sort((a, b) => b.total - a.total)
  return { list, grandTotal }
}

function clientFindings(ca) {
  const f = []
  const list = ca.list
  if (!list.length) return f
  const top = list[0]
  f.push(['info', `Klien terbesar: ${top.name} — ${formatRpFull(top.total)} (${top.share.toFixed(0)}% dari total periode).`])
  if (top.share > 40) f.push(['perhati', `Omset bertumpu pada ${top.name} (${top.share.toFixed(0)}%). Risiko kalau klien ini berkurang — perlu tambah klien lain.`])
  const growers = list.filter(c => c.prior > 0 && c.trendPct > 25).sort((a, b) => b.trendPct - a.trendPct)
  if (growers.length) f.push(['baik', `Naik: ${growers.slice(0,3).map(c => `${c.name} (+${c.trendPct.toFixed(0)}%)`).join(', ')} — periode terakhir vs sebelumnya.`])
  const decliners = list.filter(c => c.prior > 0 && c.trendPct < -25).sort((a, b) => a.trendPct - b.trendPct)
  if (decliners.length) f.push(['kritis', `Turun: ${decliners.slice(0,3).map(c => `${c.name} (${c.trendPct.toFixed(0)}%)`).join(', ')} — segera follow up.`])
  const quiet = list.filter(c => c.gap >= 2 && c.gap < 90 && c.total > 0).sort((a, b) => b.total - a.total)
  if (quiet.length) f.push(['perhati', `Pasif (≥2 bln tanpa order): ${quiet.slice(0,4).map(c => c.name).join(', ')}. Hubungi untuk re-order.`])
  return f
}

function ClientRow({ c, max, last }) {
  const chip = c.prior > 0
    ? { t: `${c.trendPct >= 0 ? '+' : ''}${c.trendPct.toFixed(0)}%`, col: c.trendPct >= 0 ? '#34C759' : '#FF3B30', bg: c.trendPct >= 0 ? '#eafaf0' : '#feecec' }
    : (c.gap >= 2 ? { t: 'pasif', col: '#FF9500', bg: '#fff4e5' } : { t: 'baru', col: '#8e8e93', bg: '#f2f2f7' })
  return (
    <div style={{ marginBottom: last ? 0 : 12 }}>
      <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', marginBottom: 5 }}>
        <span style={{ fontSize: 13, fontWeight: 600, color: '#1c1c1e', overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap', marginRight: 8 }}>{c.name}</span>
        <span style={{ display: 'flex', alignItems: 'center', gap: 8, flexShrink: 0 }}>
          <span style={{ fontSize: 11, fontWeight: 700, color: chip.col, background: chip.bg, borderRadius: 6, padding: '2px 7px' }}>{chip.t}</span>
          <span style={{ fontSize: 13, fontWeight: 700, color: '#1c1c1e' }}>{formatRp(c.total)}</span>
        </span>
      </div>
      <div style={{ height: 5, background: '#f2f2f7', borderRadius: 3 }}>
        <div style={{ height: '100%', width: `${max ? (c.total / max * 100) : 0}%`, background: 'linear-gradient(90deg,#007AFF,#5856D6)', borderRadius: 3 }} />
      </div>
      <div style={{ fontSize: 10.5, color: '#aeaeb2', marginTop: 3 }}>{c.share.toFixed(0)}% · terakhir {c.lastYM ? ymLong(c.lastYM) : '–'}{c.gap >= 2 && c.gap < 90 ? ` · ${c.gap} bln lalu` : ''}</div>
    </div>
  )
}

export default function Reports() {
  const { isRole } = useAuth()
  const today = new Date().toISOString().slice(0, 10)

  const [dateFrom, setDateFrom] = useState(today)
  const [dateTo, setDateTo] = useState(today)
  const [docs, setDocs] = useState([])
  const [loading, setLoading] = useState(true)

  useEffect(() => { fetchData() }, [dateFrom, dateTo])

  // Data 12 bulan terakhir untuk grafik & audit omset (independen dari filter periode)
  const [monthlyDocs, setMonthlyDocs] = useState([])
  useEffect(() => {
    const from = new Date(); from.setMonth(from.getMonth() - 11); from.setDate(1)
    supabase.from('documents').select('date,status,total,items,client_name').eq('type', 'SO').gte('date', from.toISOString().slice(0, 10))
      .then(({ data }) => { if (data) setMonthlyDocs(data) })
  }, [])
  const [periodMonths, setPeriodMonths] = useState(12)
  const monthSeries = useMemo(() => buildMonthSeries(monthlyDocs, periodMonths), [monthlyDocs, periodMonths])
  const audit = useMemo(() => auditOmset(monthSeries), [monthSeries])
  const findings = useMemo(() => auditFindings(audit), [audit])
  const clientAudit = useMemo(() => auditClients(monthlyDocs, periodMonths), [monthlyDocs, periodMonths])
  const clientFinds = useMemo(() => clientFindings(clientAudit), [clientAudit])

  async function fetchData() {
    setLoading(true)
    const { data, error } = await supabase
      .from('documents')
      .select('id, number, type, status, client_name, created_at, total, date, items')
      .in('type', ['SO', 'GR'])
      .gte('date', dateFrom)
      .lte('date', dateTo)
      .order('date', { ascending: true })
    if (!error && data) setDocs(data)
    setLoading(false)
  }

  const activeDocs = useMemo(() => docs.filter(d => d.type === 'SO' && d.status !== 'cancelled'), [docs])
  const cancelledDocs = useMemo(() => docs.filter(d => d.type === 'SO' && d.status === 'cancelled'), [docs])
  const grDocs = useMemo(() => docs.filter(d => d.type === 'GR' && d.status !== 'cancelled'), [docs])

  const totalRevenue = useMemo(() => activeDocs.reduce((s, d) => s + docTotal(d), 0), [activeDocs])
  const grRevenue = useMemo(() => grDocs.reduce((s, d) => s + docTotal(d), 0), [grDocs])
  const selisihRevenue = grRevenue - totalRevenue
  const totalTransaksi = activeDocs.length
  const totalProduk = useMemo(() =>
    activeDocs.reduce((s, d) => s + (Array.isArray(d.items) ? d.items.reduce((a, it) => a + (Number(it.qty) || 0), 0) : 0), 0),
  [activeDocs])
  const refundTotal = useMemo(() => cancelledDocs.reduce((s, d) => s + docTotal(d), 0), [cancelledDocs])

  const labaKotor = totalRevenue * 0.25
  const labaBersih = totalRevenue * 0.15

  const chartData = useMemo(() => {
    const byDate = {}
    activeDocs.forEach(d => {
      const date = (d.date || d.created_at || '').slice(0, 10)
      if (!date) return
      byDate[date] = (byDate[date] || 0) + docTotal(d)
    })
    return Object.entries(byDate)
      .sort(([a], [b]) => a.localeCompare(b))
      .map(([date, value]) => ({ label: date.slice(5).replace('-', '/'), value }))
  }, [activeDocs])

  const topProducts = useMemo(() => {
    const pm = {}
    activeDocs.forEach(d => {
      ;(d.items || []).forEach(it => {
        const name = it.product_name || it.name || it.product_id || 'Unknown'
        pm[name] = (pm[name] || 0) + (Number(it.qty) || 0)
      })
    })
    return Object.entries(pm)
      .sort(([, a], [, b]) => b - a)
      .slice(0, 5)
      .map(([name, qty]) => ({ name, qty }))
  }, [activeDocs])

  function setRange(days) {
    const from = new Date()
    from.setDate(from.getDate() - days + 1)
    setDateFrom(from.toISOString().slice(0, 10))
    setDateTo(today)
  }

  function setMonth() {
    setDateFrom(today.slice(0, 7) + '-01')
    setDateTo(today)
  }

  function set3Month() {
    const d = new Date()
    d.setMonth(d.getMonth() - 2)
    d.setDate(1)
    setDateFrom(d.toISOString().slice(0, 10))
    setDateTo(today)
  }

  function setYear() {
    setDateFrom(today.slice(0, 4) + '-01-01')
    setDateTo(today)
  }

  function exportExcel() {
    const rows = activeDocs.map(d => ({
      'No. Dokumen': d.number,
      'Tanggal': d.date || (d.created_at || '').slice(0, 10),
      'Pelanggan': d.client_name || '-',
      'Status': d.status,
      'Total (Rp)': docTotal(d)
    }))
    const ws = XLSX.utils.json_to_sheet(rows)
    const wb = XLSX.utils.book_new()
    XLSX.utils.book_append_sheet(wb, ws, 'Laporan')
    XLSX.writeFile(wb, `laporan-${dateFrom}-sd-${dateTo}.xlsx`)
  }

  function kirimWA() {
    const msg = [
      '*Laporan Penjualan NWJ*',
      `Periode: ${dateFrom} s/d ${dateTo}`,
      '',
      `Penjualan: ${formatRpFull(totalRevenue)}`,
      `Total Transaksi: ${totalTransaksi}`,
      `Produk Terjual: ${totalProduk} unit`,
      `Dibatalkan: ${cancelledDocs.length} transaksi`
    ].join('\n')
    window.open(`https://wa.me/?text=${encodeURIComponent(msg)}`)
  }

  const card = {
    background: '#fff',
    borderRadius: 16,
    padding: '16px 18px',
    boxShadow: '0 1px 3px rgba(0,0,0,0.07), 0 1px 2px rgba(0,0,0,0.04)'
  }

  const quickBtns = [
    { label: 'Hari Ini', fn: () => { setDateFrom(today); setDateTo(today) } },
    { label: '7 Hari', fn: () => setRange(7) },
    { label: 'Bulan Ini', fn: setMonth },
    { label: '3 Bulan', fn: set3Month },
    { label: 'Tahun Ini', fn: setYear }
  ]

  const statCards = [
    { label: 'Omset PO (SO)', value: formatRpFull(totalRevenue), sub: `${totalTransaksi} SO aktif`, accent: '#007AFF' },
    { label: 'Omset Diterima (GR)', value: formatRpFull(grRevenue), sub: `${grDocs.length} GR diterima`, accent: '#0EA5E9' },
    { label: 'Selisih GR − SO', value: formatRpFull(selisihRevenue), sub: selisihRevenue >= 0 ? 'lebih dari PO' : 'susut dari PO', accent: selisihRevenue >= 0 ? '#34C759' : '#FF3B30' },
    { label: 'Laba Kotor', value: formatRpFull(labaKotor), sub: 'est. 25% margin', accent: '#34C759' },
    ...(isRole('owner')
      ? [{ label: 'Laba Bersih', value: formatRpFull(labaBersih), sub: 'est. 15% net margin', accent: '#30B0C7' }]
      : []),
    { label: 'Total Produk', value: `${totalProduk} unit`, sub: 'qty terjual', accent: '#FF9500' },
    { label: 'Total Transaksi', value: String(totalTransaksi), sub: 'SO tidak dibatal', accent: '#5856D6' },
    { label: 'Refund', value: formatRpFull(refundTotal), sub: `${cancelledDocs.length} dibatalkan`, accent: '#FF3B30' }
  ]

  const statusLabel = {
    delivered: 'Terkirim',
    shipping: 'Dikirim',
    confirmed: 'Dikonfirmasi',
    draft: 'Draft',
    cancelled: 'Dibatal'
  }

  const statusColor = {
    delivered: '#34C759',
    shipping: '#007AFF',
    confirmed: '#FF9500',
    draft: '#8e8e93',
    cancelled: '#FF3B30'
  }

  return (
    <div style={{ minHeight: '100vh', background: '#f2f2f7', fontFamily: '-apple-system, BlinkMacSystemFont, "SF Pro Display", system-ui, sans-serif', paddingBottom: 40 }}>

      <div style={{ background: '#fff', padding: '20px 20px 14px', borderBottom: '1px solid rgba(0,0,0,0.08)', position: 'sticky', top: 0, zIndex: 10 }}>
        <div style={{ maxWidth: 700, margin: '0 auto' }}>
          <h1 style={{ margin: 0, fontSize: 22, fontWeight: 700, color: '#1c1c1e', letterSpacing: -0.5 }}>Laporan Penjualan</h1>
          <p style={{ margin: '2px 0 0', fontSize: 13, color: '#8e8e93' }}>Analitik & performa transaksi</p>
        </div>
      </div>

      <div style={{ maxWidth: 700, margin: '0 auto', padding: '16px 16px 0' }}>

        <div style={{ ...card, marginBottom: 12, display: 'flex', alignItems: 'center', gap: 12 }}>
          <div style={{ flex: 1 }}>
            <div style={{ fontSize: 10, color: '#8e8e93', fontWeight: 600, letterSpacing: 0.8, marginBottom: 5, textTransform: 'uppercase' }}>Dari</div>
            <input
              type="date"
              value={dateFrom}
              max={dateTo}
              onChange={e => setDateFrom(e.target.value)}
              style={{ width: '100%', border: 'none', outline: 'none', fontSize: 16, fontWeight: 600, color: '#1c1c1e', background: 'transparent', fontFamily: 'inherit', cursor: 'pointer' }}
            />
          </div>
          <div style={{ color: '#c7c7cc', fontSize: 22, fontWeight: 300, flexShrink: 0 }}>→</div>
          <div style={{ flex: 1 }}>
            <div style={{ fontSize: 10, color: '#8e8e93', fontWeight: 600, letterSpacing: 0.8, marginBottom: 5, textTransform: 'uppercase' }}>Sampai</div>
            <input
              type="date"
              value={dateTo}
              min={dateFrom}
              max={today}
              onChange={e => setDateTo(e.target.value)}
              style={{ width: '100%', border: 'none', outline: 'none', fontSize: 16, fontWeight: 600, color: '#1c1c1e', background: 'transparent', fontFamily: 'inherit', cursor: 'pointer' }}
            />
          </div>
        </div>

        <div style={{ display: 'flex', gap: 8, marginBottom: 16, overflowX: 'auto', paddingBottom: 2, scrollbarWidth: 'none' }}>
          {quickBtns.map(btn => (
            <button
              key={btn.label}
              onClick={btn.fn}
              style={{
                background: '#fff',
                border: '1px solid #e5e5ea',
                borderRadius: 20,
                padding: '7px 16px',
                fontSize: 13,
                color: '#3a3a3c',
                fontWeight: 500,
                cursor: 'pointer',
                whiteSpace: 'nowrap',
                fontFamily: 'inherit',
                flexShrink: 0
              }}
            >
              {btn.label}
            </button>
          ))}
        </div>

        <div style={{ ...card, marginBottom: 12 }}>
          <div style={{ marginBottom: 4 }}>
            <div style={{ fontSize: 12, color: '#8e8e93', fontWeight: 500 }}>Total Penjualan (Omset PO)</div>
            <div style={{ fontSize: 32, fontWeight: 700, color: '#1c1c1e', letterSpacing: -1.2, marginTop: 2 }}>
              {loading ? <span style={{ color: '#c7c7cc', fontSize: 20, fontWeight: 400 }}>Memuat…</span> : formatRpFull(totalRevenue)}
            </div>
            {!loading && (
              <div style={{ display: 'flex', alignItems: 'center', gap: 8, flexWrap: 'wrap', marginTop: 6 }}>
                <span style={{ fontSize: 12, fontWeight: 600, color: '#0EA5E9' }}>
                  Omset diterima (GR): {formatRpFull(grRevenue)}
                </span>
                <span style={{ fontSize: 11, fontWeight: 600, color: selisihRevenue >= 0 ? '#34C759' : '#FF3B30', background: selisihRevenue >= 0 ? 'rgba(52,199,89,0.12)' : 'rgba(255,59,48,0.12)', padding: '2px 8px', borderRadius: 999 }}>
                  {selisihRevenue >= 0 ? '+' : '−'}{formatRpFull(Math.abs(selisihRevenue))} {selisihRevenue >= 0 ? 'lebih' : 'susut'}
                </span>
              </div>
            )}
            {!loading && (
              <div style={{ fontSize: 12, color: '#8e8e93', marginTop: 4 }}>
                {dateFrom === dateTo ? dateFrom : `${dateFrom} – ${dateTo}`}
              </div>
            )}
          </div>
          <div style={{ marginTop: 14 }}>
            {loading ? (
              <div style={{ height: 180, display: 'flex', alignItems: 'center', justifyContent: 'center', color: '#c7c7cc', fontSize: 13 }}>Memuat grafik…</div>
            ) : (
              <LineChart data={chartData} />
            )}
          </div>
        </div>

        {/* Grafik Omset Bulanan */}
        <div style={{ ...card, marginBottom: 12 }}>
          <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', gap: 10 }}>
            <div style={{ fontSize: 14, fontWeight: 700, color: '#1c1c1e' }}>Grafik Omset Bulanan</div>
            <div style={{ display: 'flex', gap: 3, background: '#f2f2f7', borderRadius: 9, padding: 3 }}>
              {[2, 6, 9, 12].map(n => (
                <button key={n} onClick={() => setPeriodMonths(n)} style={{
                  border: 'none', cursor: 'pointer', fontSize: 12, fontWeight: 600, padding: '5px 9px', borderRadius: 7, fontFamily: 'inherit',
                  background: periodMonths === n ? '#fff' : 'transparent',
                  color: periodMonths === n ? '#007AFF' : '#8e8e93',
                  boxShadow: periodMonths === n ? '0 1px 2px rgba(0,0,0,.12)' : 'none',
                }}>{n} bln</button>
              ))}
            </div>
          </div>
          <div style={{ fontSize: 12, color: '#8e8e93', margin: '2px 0 10px' }}>{periodMonths} bulan terakhir · garis putus = rata-rata · garis warna = tren · oranye = bulan janggal</div>
          <MonthlyBarChart series={monthSeries} audit={audit} />
        </div>

        {/* Audit Omset */}
        <div style={{ ...card, marginBottom: 12 }}>
          <div style={{ fontSize: 14, fontWeight: 700, color: '#1c1c1e', marginBottom: 12 }}>Audit Omset</div>
          {audit.n < 2 ? (
            <div style={{ color: '#8e8e93', fontSize: 13 }}>Butuh minimal 2 bulan berisi omset untuk audit.</div>
          ) : (
            <>
              <div style={{ display: 'grid', gridTemplateColumns: '1fr 1fr', gap: 10, marginBottom: 14 }}>
                <AuditTile label="Rata-rata / bulan" value={formatRp(audit.avg)} />
                <AuditTile label="Tren" value={`${audit.slopePct >= 0 ? '+' : ''}${audit.slopePct.toFixed(1)}%/bln`} color={audit.slopePct >= 0 ? '#34C759' : '#FF3B30'} />
                <AuditTile label="Fluktuasi" value={`${Math.round(audit.cv * 100)}%`} color={audit.cv > 0.35 ? '#FF3B30' : '#8e8e93'} sub={audit.cv > 0.35 ? 'tidak stabil' : audit.cv < 0.15 ? 'stabil' : 'sedang'} />
                <AuditTile label="Pertumbuhan" value={audit.totalGrowth == null ? '–' : `${audit.totalGrowth >= 0 ? '+' : ''}${audit.totalGrowth.toFixed(0)}%`} color={(audit.totalGrowth || 0) >= 0 ? '#34C759' : '#FF3B30'} sub={`${audit.first.label} → ${audit.last.label}`} />
              </div>
              <div style={{ display: 'flex', flexDirection: 'column', gap: 9 }}>
                {findings.map((f, i) => <Finding key={i} sev={f[0]} text={f[1]} />)}
              </div>
            </>
          )}
        </div>

        {/* Audit per Klien */}
        <div style={{ ...card, marginBottom: 12 }}>
          <div style={{ fontSize: 14, fontWeight: 700, color: '#1c1c1e' }}>Audit per Klien</div>
          <div style={{ fontSize: 12, color: '#8e8e93', margin: '2px 0 12px' }}>{periodMonths} bulan terakhir · badge = tren periode terakhir vs sebelumnya</div>
          {clientAudit.list.length === 0 ? (
            <div style={{ color: '#8e8e93', fontSize: 13 }}>Belum ada data klien.</div>
          ) : (
            <>
              <div style={{ marginBottom: clientFinds.length ? 14 : 0 }}>
                {clientAudit.list.slice(0, 6).map((c, i, arr) => (
                  <ClientRow key={c.name} c={c} max={clientAudit.list[0].total} last={i === arr.length - 1} />
                ))}
              </div>
              {clientFinds.length > 0 && (
                <div style={{ display: 'flex', flexDirection: 'column', gap: 9, borderTop: '1px solid #f2f2f7', paddingTop: 12 }}>
                  {clientFinds.map((f, i) => <Finding key={i} sev={f[0]} text={f[1]} />)}
                </div>
              )}
            </>
          )}
        </div>

        <div style={{ display: 'grid', gridTemplateColumns: '1fr 1fr', gap: 10, marginBottom: 12 }}>
          {statCards.map(s => (
            <div key={s.label} style={{ ...card, padding: '14px 16px' }}>
              <div style={{ fontSize: 11, color: '#8e8e93', fontWeight: 500, marginBottom: 6 }}>{s.label}</div>
              <div style={{ fontSize: 17, fontWeight: 700, color: s.accent, letterSpacing: -0.5, lineHeight: 1.2 }}>{loading ? '–' : s.value}</div>
              <div style={{ fontSize: 11, color: '#aeaeb2', marginTop: 3 }}>{s.sub}</div>
            </div>
          ))}
        </div>

        {!loading && topProducts.length > 0 && (
          <div style={{ ...card, marginBottom: 12 }}>
            <div style={{ fontSize: 14, fontWeight: 700, color: '#1c1c1e', marginBottom: 14 }}>Produk Terlaris</div>
            {topProducts.map((p, i) => {
              const maxQty = topProducts[0].qty
              return (
                <div key={p.name} style={{ marginBottom: i < topProducts.length - 1 ? 14 : 0 }}>
                  <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', marginBottom: 6 }}>
                    <span style={{ fontSize: 13, color: '#1c1c1e', fontWeight: 500 }}>{p.name}</span>
                    <span style={{ fontSize: 12, color: '#8e8e93', fontWeight: 500 }}>{p.qty} unit</span>
                  </div>
                  <div style={{ height: 5, background: '#f2f2f7', borderRadius: 3 }}>
                    <div style={{ height: '100%', width: `${(p.qty / maxQty) * 100}%`, background: 'linear-gradient(90deg, #007AFF, #5856D6)', borderRadius: 3 }} />
                  </div>
                </div>
              )
            })}
          </div>
        )}

        <div style={{ ...card, marginBottom: 16 }}>
          <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', marginBottom: 14 }}>
            <div style={{ fontSize: 14, fontWeight: 700, color: '#1c1c1e' }}>Transaksi Terbaru</div>
            {!loading && activeDocs.length > 10 && (
              <div style={{ fontSize: 12, color: '#8e8e93' }}>10 dari {activeDocs.length}</div>
            )}
          </div>
          {loading ? (
            <div style={{ textAlign: 'center', color: '#c7c7cc', fontSize: 13, padding: '20px 0' }}>Memuat…</div>
          ) : activeDocs.length === 0 ? (
            <div style={{ textAlign: 'center', color: '#c7c7cc', fontSize: 13, padding: '24px 0' }}>
              <div style={{ fontSize: 32, marginBottom: 8 }}>📋</div>
              Tidak ada transaksi di periode ini
            </div>
          ) : (
            [...activeDocs].reverse().slice(0, 10).map((d, i, arr) => (
              <div
                key={d.id}
                style={{
                  display: 'flex',
                  justifyContent: 'space-between',
                  alignItems: 'center',
                  padding: '11px 0',
                  borderBottom: i < arr.length - 1 ? '1px solid #f2f2f7' : 'none'
                }}
              >
                <div style={{ flex: 1, minWidth: 0 }}>
                  <div style={{ fontSize: 13, fontWeight: 600, color: '#1c1c1e', overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap' }}>
                    {d.client_name || d.number}
                  </div>
                  <div style={{ fontSize: 11, color: '#8e8e93', marginTop: 2 }}>
                    {d.number} · {d.date || (d.created_at || '').slice(0, 10)}
                  </div>
                </div>
                <div style={{ textAlign: 'right', flexShrink: 0, marginLeft: 12 }}>
                  <div style={{ fontSize: 14, fontWeight: 700, color: '#1c1c1e' }}>{formatRp(docTotal(d))}</div>
                  <div style={{ fontSize: 10, fontWeight: 600, color: statusColor[d.status] || '#8e8e93', marginTop: 2 }}>
                    {statusLabel[d.status] || d.status}
                  </div>
                </div>
              </div>
            ))
          )}
        </div>

        <div style={{ display: 'flex', gap: 10 }}>
          <button
            onClick={exportExcel}
            style={{ flex: 1, background: '#007AFF', color: '#fff', border: 'none', borderRadius: 14, padding: '15px', fontSize: 15, fontWeight: 600, cursor: 'pointer', fontFamily: 'inherit' }}
          >
            Export Excel
          </button>
          <button
            onClick={kirimWA}
            style={{ flex: 1, background: '#34C759', color: '#fff', border: 'none', borderRadius: 14, padding: '15px', fontSize: 15, fontWeight: 600, cursor: 'pointer', fontFamily: 'inherit' }}
          >
            Kirim WA
          </button>
        </div>

      </div>
    </div>
  )
}
