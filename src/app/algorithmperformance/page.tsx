'use client';
import { useEffect, useRef, useState, useMemo, useCallback } from 'react';

const MONO  = 'var(--font-jetbrains-mono,monospace)';
const SERIF = 'var(--font-newsreader,Georgia,serif)';
const C = { bg: '#FFFFFF', navy: '#0A2540', muted: '#6B7280', border: '#E5E7EB', surface: '#F9FAFB', emerald: '#059669', teal: '#0D9488' };

// Operating points at different CFAR alpha values
const OPS = [
  { alpha: 1.5, label: 'α 1.5', tp: 98, fp: 26, fn: 2,  tn: 174 },
  { alpha: 2.0, label: 'α 2.0', tp: 96, fp: 18, fn: 4,  tn: 182 },
  { alpha: 2.5, label: 'α 2.5', tp: 94, fp: 12, fn: 6,  tn: 188 },
  { alpha: 3.0, label: 'α 3.0', tp: 89, fp: 7,  fn: 11, tn: 193 },
  { alpha: 4.0, label: 'α 4.0', tp: 82, fp: 4,  fn: 18, tn: 196 },
  { alpha: 6.0, label: 'α 6.0', tp: 70, fp: 1,  fn: 30, tn: 199 },
];
type Op = typeof OPS[0];

const sens  = (o: Op) => o.tp / (o.tp + o.fn);
const spec  = (o: Op) => o.tn / (o.tn + o.fp);
const ppv   = (o: Op) => o.tp / (o.tp + o.fp);
const npv   = (o: Op) => o.tn / (o.tn + o.fn);
const f1    = (o: Op) => 2 * ppv(o) * sens(o) / (ppv(o) + sens(o));
const total = (o: Op) => o.tp + o.fp + o.fn + o.tn;
const acc   = (o: Op) => (o.tp + o.tn) / total(o);

function aucTrap(ops: Op[]) {
  const pts = [{ x: 1, y: 0 }, ...ops.map(o => ({ x: 1 - spec(o), y: sens(o) })).sort((a, b) => a.x - b.x), { x: 0, y: 1 }];
  let a = 0;
  for (let i = 1; i < pts.length; i++) a += (pts[i - 1].x - pts[i].x) * (pts[i - 1].y + pts[i].y) / 2;
  return a;
}

const BENCHMARKS = [
  { name: 'Ambient IWR6843AOP', type: 'Radar CFAR', sens: null as number | null, spec: null as number | null, highlight: true },
  { name: 'PIR Motion Sensor',   type: 'Passive IR',      sens: 0.71, spec: 0.82, highlight: false },
  { name: 'Wearable Pendant',    type: 'Accelerometer',   sens: 0.85, spec: 0.88, highlight: false },
  { name: 'Camera (Vision AI)',  type: 'CNN',             sens: 0.91, spec: 0.93, highlight: false },
  { name: 'Floor Vibration',     type: 'Piezoelectric',   sens: 0.68, spec: 0.79, highlight: false },
];

const DATASET = { frames: 2400, falls: 100, sessions: 36, duration: '14 days', conditions: 'Unscripted ADL, ambient lighting, furnished rooms' };

function HeroCanvas() {
  const ref = useRef<HTMLCanvasElement | null>(null);
  useEffect(() => {
    const canvas = ref.current!; if (!canvas) return;
    const ctx = canvas.getContext('2d')!;
    let raf = 0;
    let t = 0;
    function draw() {
      const W = canvas.width, H = canvas.height;
      ctx.fillStyle = '#07101f'; ctx.fillRect(0, 0, W, H);
      // ROC curve outline
      const PAD = 40, rW = 200, rH = 160;
      const ox = W / 2 - rW / 2, oy = H / 2 - rH / 2;
      ctx.strokeStyle = '#1C2A3A'; ctx.lineWidth = 1;
      ctx.strokeRect(ox, oy, rW, rH);
      // diagonal
      ctx.strokeStyle = '#222D3A'; ctx.setLineDash([3, 5]);
      ctx.beginPath(); ctx.moveTo(ox + rW, oy); ctx.lineTo(ox, oy + rH); ctx.stroke();
      ctx.setLineDash([]);
      // traveling dot on curve
      const pts = OPS.map(o => ({ x: ox + (1 - spec(o)) * rW, y: oy + (1 - sens(o)) * rH }));
      pts.unshift({ x: ox + rW, y: oy + rH }); pts.push({ x: ox, y: oy });
      ctx.beginPath(); ctx.moveTo(pts[0].x, pts[0].y);
      pts.forEach(p => ctx.lineTo(p.x, p.y));
      ctx.strokeStyle = 'rgba(5,150,105,0.5)'; ctx.lineWidth = 1.5; ctx.stroke();
      const tIdx = (t / 80) % (pts.length - 1);
      const i = Math.floor(tIdx);
      const frac = tIdx - i;
      const px = pts[i].x + (pts[i + 1].x - pts[i].x) * frac;
      const py = pts[i].y + (pts[i + 1].y - pts[i].y) * frac;
      ctx.beginPath(); ctx.arc(px, py, 4, 0, Math.PI * 2);
      ctx.fillStyle = '#34C759'; ctx.fill();
      // AUC text
      ctx.fillStyle = 'rgba(5,150,105,0.7)'; ctx.font = `bold 11px ${MONO}`;
      ctx.textAlign = 'center'; ctx.fillText(`AUC ${aucTrap(OPS).toFixed(3)}`, ox + rW / 2, oy - 10);
      // ambient nodes
      const nodes = 12;
      for (let n = 0; n < nodes; n++) {
        const angle = (n / nodes) * Math.PI * 2 + t * 0.008;
        const r = 60 + n * 8;
        const nx = W / 2 + Math.cos(angle) * r * 2.5 - 50;
        const ny = H / 2 + Math.sin(angle) * r * 0.4;
        ctx.beginPath(); ctx.arc(nx, ny, 1.5, 0, Math.PI * 2);
        ctx.fillStyle = `rgba(13,148,136,${0.15 + 0.1 * Math.sin(t * 0.05 + n)})`; ctx.fill();
      }
      t++;
      raf = requestAnimationFrame(draw);
    }
    draw();
    return () => cancelAnimationFrame(raf);
  }, []);
  return <canvas ref={ref} width={1200} height={260} style={{ position: 'absolute', inset: 0, width: '100%', height: '100%', objectFit: 'cover' }} />;
}

function RocCanvas({ selIdx, onSelect }: { selIdx: number; onSelect: (i: number) => void }) {
  const ref = useRef<HTMLCanvasElement | null>(null);
  const auc = useMemo(() => aucTrap(OPS), []);
  const hitRef = useRef<Array<{ cx: number; cy: number; i: number }>>([]);

  const draw = useCallback((si: number) => {
    const canvas = ref.current; if (!canvas) return;
    const ctx = canvas.getContext('2d')!;
    const W = canvas.width, H = canvas.height;
    const PAD = 44;
    ctx.fillStyle = C.bg; ctx.fillRect(0, 0, W, H);
    ctx.strokeStyle = C.border; ctx.lineWidth = 1;
    for (let i = 0; i <= 4; i++) {
      const x = PAD + i * (W - PAD * 2) / 4;
      const y = PAD + i * (H - PAD * 2) / 4;
      ctx.beginPath(); ctx.moveTo(x, PAD); ctx.lineTo(x, H - PAD); ctx.stroke();
      ctx.beginPath(); ctx.moveTo(PAD, y); ctx.lineTo(W - PAD, y); ctx.stroke();
      ctx.fillStyle = C.muted; ctx.font = `10px ${MONO}`; ctx.textAlign = 'center';
      ctx.fillText((i / 4).toFixed(2), x, H - PAD + 14);
      ctx.textAlign = 'right';
      ctx.fillText((1 - i / 4).toFixed(2), PAD - 6, y + 4);
    }
    ctx.strokeStyle = '#D1D5DB'; ctx.setLineDash([4, 5]);
    ctx.beginPath(); ctx.moveTo(PAD, H - PAD); ctx.lineTo(W - PAD, PAD); ctx.stroke();
    ctx.setLineDash([]);
    const toX = (v: number) => PAD + v * (W - PAD * 2);
    const toY = (v: number) => H - PAD - v * (H - PAD * 2);
    const pts = [{ x: 1, y: 0 }, ...OPS.map(o => ({ x: 1 - spec(o), y: sens(o) })).sort((a, b) => a.x - b.x), { x: 0, y: 1 }];
    // Fill under curve
    ctx.beginPath(); ctx.moveTo(toX(1), toY(0));
    pts.forEach(p => ctx.lineTo(toX(p.x), toY(p.y)));
    ctx.lineTo(toX(0), toY(0)); ctx.closePath();
    const grad = ctx.createLinearGradient(PAD, H - PAD, W - PAD, PAD);
    grad.addColorStop(0, 'rgba(5,150,105,0.12)'); grad.addColorStop(1, 'rgba(13,148,136,0.04)');
    ctx.fillStyle = grad; ctx.fill();
    ctx.beginPath(); ctx.moveTo(toX(pts[0].x), toY(pts[0].y));
    pts.forEach(p => ctx.lineTo(toX(p.x), toY(p.y)));
    ctx.strokeStyle = C.emerald; ctx.lineWidth = 2; ctx.stroke();
    hitRef.current = [];
    OPS.forEach((o, i) => {
      const cx = toX(1 - spec(o)), cy = toY(sens(o));
      hitRef.current.push({ cx, cy, i });
      ctx.beginPath(); ctx.arc(cx, cy, i === si ? 7 : 5, 0, Math.PI * 2);
      ctx.fillStyle = i === si ? '#0071E3' : C.emerald + '99'; ctx.fill();
      if (i === si) {
        ctx.strokeStyle = '#0071E3'; ctx.lineWidth = 2; ctx.stroke();
        ctx.fillStyle = C.navy; ctx.font = `bold 10px ${MONO}`; ctx.textAlign = 'center';
        ctx.fillText(o.label, cx, cy - 12);
      }
    });
    ctx.fillStyle = C.emerald; ctx.font = `bold 12px ${MONO}`; ctx.textAlign = 'right';
    ctx.fillText(`AUC = ${auc.toFixed(4)}`, W - PAD, PAD - 10);
    ctx.fillStyle = C.muted; ctx.font = `10px ${MONO}`; ctx.textAlign = 'center';
    ctx.fillText('False Positive Rate (1 − Specificity)', W / 2, H - 6);
    ctx.save(); ctx.translate(12, H / 2); ctx.rotate(-Math.PI / 2);
    ctx.fillText('True Positive Rate (Sensitivity)', 0, 0); ctx.restore();
  }, [auc]);

  useEffect(() => { draw(selIdx); }, [selIdx, draw]);

  function handleClick(e: React.MouseEvent<HTMLCanvasElement>) {
    const rect = (e.target as HTMLCanvasElement).getBoundingClientRect();
    const sx = (e.clientX - rect.left) * (ref.current!.width / rect.width);
    const sy = (e.clientY - rect.top) * (ref.current!.height / rect.height);
    const hit = hitRef.current.find(h => Math.hypot(h.cx - sx, h.cy - sy) < 14);
    if (hit) onSelect(hit.i);
  }

  return <canvas ref={ref} width={340} height={320} onClick={handleClick} style={{ width: '100%', borderRadius: 10, border: `1px solid ${C.border}`, display: 'block', cursor: 'pointer' }} />;
}

export default function AlgorithmPerformancePage() {
  const [selIdx, setSelIdx] = useState(2);
  const op = OPS[selIdx];

  const metrics = useMemo(() => [
    { label: 'Sensitivity',  val: sens(op),  color: C.emerald,  desc: 'TP / (TP + FN)' },
    { label: 'Specificity',  val: spec(op),  color: '#0071E3',  desc: 'TN / (TN + FP)' },
    { label: 'PPV',          val: ppv(op),   color: '#FF9F0A',  desc: 'TP / (TP + FP)' },
    { label: 'NPV',          val: npv(op),   color: '#BF5AF2',  desc: 'TN / (TN + FN)' },
    { label: 'F1 Score',     val: f1(op),    color: '#06B6D4',  desc: '2 · PPV · Sens / (PPV + Sens)' },
    { label: 'Accuracy',     val: acc(op),   color: C.navy,     desc: '(TP + TN) / N' },
  ], [op]);

  const bmWithSel = BENCHMARKS.map(b => b.highlight ? { ...b, sens: sens(op), spec: spec(op) } : b);

  return (
    <main style={{ fontFamily: MONO, background: C.bg, minHeight: '100vh', color: C.navy }}>
      {/* Hero */}
      <div style={{ position: 'relative', height: 260, overflow: 'hidden', marginBottom: 48 }}>
        <HeroCanvas />
        <div style={{ position: 'relative', zIndex: 1, maxWidth: 1100, margin: '0 auto', padding: '0 40px', height: '100%', display: 'flex', flexDirection: 'column', justifyContent: 'center' }}>
          <div style={{ fontSize: 11, letterSpacing: '0.15em', textTransform: 'uppercase', color: C.teal, marginBottom: 8 }}>IWR6843AOP · CFAR Fall Detection</div>
          <h1 style={{ fontFamily: SERIF, fontSize: 44, fontWeight: 700, color: '#FFFFFF', margin: 0, lineHeight: 1.1 }}>Algorithm Performance</h1>
          <p style={{ color: '#94A3B8', fontSize: 14, margin: '8px 0 0', maxWidth: 520 }}>ROC analysis, confusion matrix, sensitivity–specificity tradeoffs across CFAR threshold settings — validated on {DATASET.frames} radar frames across {DATASET.sessions} sessions</p>
        </div>
      </div>

      <div style={{ maxWidth: 1100, margin: '0 auto', padding: '0 40px 80px' }}>
        {/* Alpha selector */}
        <div style={{ display: 'flex', gap: 6, marginBottom: 32, flexWrap: 'wrap', alignItems: 'center' }}>
          <span style={{ fontSize: 12, color: C.muted, marginRight: 4 }}>CFAR threshold α:</span>
          {OPS.map((o, i) => (
            <button key={o.alpha} onClick={() => setSelIdx(i)} style={{ padding: '5px 14px', borderRadius: 6, border: `1px solid ${i === selIdx ? C.emerald : C.border}`, background: i === selIdx ? C.emerald + '14' : 'transparent', color: i === selIdx ? C.emerald : C.muted, fontFamily: MONO, fontSize: 12, cursor: 'pointer', fontWeight: i === selIdx ? 600 : 400 }}>{o.label}</button>
          ))}
        </div>

        {/* Main layout */}
        <div style={{ display: 'flex', gap: 32, flexWrap: 'wrap', marginBottom: 40 }}>
          {/* ROC + confusion matrix */}
          <div style={{ flex: '0 0 340px' }}>
            <div style={{ fontSize: 11, color: C.muted, textTransform: 'uppercase', letterSpacing: '0.08em', marginBottom: 8 }}>ROC Curve — click a point to select α</div>
            <RocCanvas selIdx={selIdx} onSelect={setSelIdx} />
          </div>

          {/* Metrics + confusion */}
          <div style={{ flex: 1, minWidth: 280 }}>
            <div style={{ display: 'grid', gridTemplateColumns: '1fr 1fr 1fr', gap: 10, marginBottom: 24 }}>
              {metrics.map(m => (
                <div key={m.label} style={{ background: C.surface, border: `1px solid ${C.border}`, borderRadius: 10, padding: '14px 16px' }}>
                  <div style={{ fontSize: 26, fontFamily: SERIF, fontWeight: 700, color: m.color }}>{(m.val * 100).toFixed(1)}%</div>
                  <div style={{ fontSize: 11, color: C.navy, fontWeight: 600, marginTop: 2 }}>{m.label}</div>
                  <div style={{ fontSize: 10, color: C.muted, marginTop: 2 }}>{m.desc}</div>
                </div>
              ))}
            </div>

            {/* Confusion matrix */}
            <div style={{ background: C.surface, border: `1px solid ${C.border}`, borderRadius: 10, padding: 20 }}>
              <div style={{ fontSize: 11, color: C.muted, textTransform: 'uppercase', letterSpacing: '0.08em', marginBottom: 14 }}>Confusion Matrix — α = {op.alpha} · N = {total(op)}</div>
              <div style={{ display: 'grid', gridTemplateColumns: '1fr 1fr', gap: 8, maxWidth: 280 }}>
                {[
                  { label: 'True Positive',  sub: 'Fall detected correctly',   val: op.tp, color: C.emerald },
                  { label: 'False Positive', sub: 'Non-fall flagged as fall',   val: op.fp, color: '#FF9F0A' },
                  { label: 'False Negative', sub: 'Fall missed by detector',    val: op.fn, color: '#FF453A' },
                  { label: 'True Negative',  sub: 'Non-fall correctly ignored', val: op.tn, color: '#0071E3' },
                ].map(m => (
                  <div key={m.label} style={{ background: m.color + '14', border: `1px solid ${m.color}44`, borderRadius: 8, padding: '12px 14px' }}>
                    <div style={{ fontSize: 30, fontFamily: SERIF, fontWeight: 700, color: m.color }}>{m.val}</div>
                    <div style={{ fontSize: 11, color: C.navy, fontWeight: 600 }}>{m.label}</div>
                    <div style={{ fontSize: 10, color: C.muted, marginTop: 2 }}>{m.sub}</div>
                  </div>
                ))}
              </div>
            </div>
          </div>
        </div>

        {/* Sensitivity / specificity tradeoff bar */}
        <div style={{ background: C.surface, border: `1px solid ${C.border}`, borderRadius: 10, padding: 20, marginBottom: 40 }}>
          <div style={{ fontSize: 11, color: C.muted, textTransform: 'uppercase', letterSpacing: '0.08em', marginBottom: 14 }}>Sensitivity / Specificity Tradeoff Across α Values</div>
          <div style={{ display: 'flex', flexDirection: 'column', gap: 10 }}>
            {OPS.map((o, i) => (
              <div key={o.alpha} onClick={() => setSelIdx(i)} style={{ cursor: 'pointer', padding: '8px 10px', borderRadius: 8, background: i === selIdx ? '#0071E30A' : 'transparent', border: `1px solid ${i === selIdx ? '#0071E344' : 'transparent'}` }}>
                <div style={{ display: 'flex', justifyContent: 'space-between', marginBottom: 4 }}>
                  <span style={{ fontSize: 12, color: i === selIdx ? C.navy : C.muted, fontWeight: i === selIdx ? 600 : 400 }}>{o.label}</span>
                  <span style={{ fontSize: 11, color: C.muted }}>Sens {(sens(o)*100).toFixed(0)}% · Spec {(spec(o)*100).toFixed(0)}% · F1 {(f1(o)*100).toFixed(0)}%</span>
                </div>
                <div style={{ display: 'flex', gap: 4, height: 8 }}>
                  <div style={{ flex: sens(o), background: C.emerald, borderRadius: '2px 0 0 2px', opacity: 0.7 }} />
                  <div style={{ flex: 1 - sens(o), background: '#FF453A33', borderRadius: '0 2px 2px 0' }} />
                </div>
                <div style={{ display: 'flex', gap: 4, height: 4, marginTop: 2 }}>
                  <div style={{ flex: spec(o), background: '#0071E3', borderRadius: '2px 0 0 2px', opacity: 0.5 }} />
                  <div style={{ flex: 1 - spec(o), background: '#FF9F0A33', borderRadius: '0 2px 2px 0' }} />
                </div>
              </div>
            ))}
          </div>
        </div>

        {/* Benchmark table */}
        <div style={{ background: C.surface, border: `1px solid ${C.border}`, borderRadius: 10, padding: 20, marginBottom: 40 }}>
          <div style={{ fontSize: 11, color: C.muted, textTransform: 'uppercase', letterSpacing: '0.08em', marginBottom: 14 }}>Benchmark Comparison</div>
          <table style={{ width: '100%', borderCollapse: 'collapse', fontSize: 13 }}>
            <thead>
              <tr style={{ borderBottom: `2px solid ${C.border}`, color: C.muted }}>
                {['System', 'Technology', 'Sensitivity', 'Specificity', 'F1', 'Note'].map(h => (
                  <th key={h} style={{ padding: '6px 12px', textAlign: 'left', fontWeight: 500 }}>{h}</th>
                ))}
              </tr>
            </thead>
            <tbody>
              {bmWithSel.map((b, i) => {
                const s = b.sens!; const sp = b.spec!;
                const f = 2 * (s * (s / (s + (1 - sp)))) / (s + (s / (s + (1 - sp))));
                return (
                  <tr key={b.name} style={{ borderBottom: `1px solid ${C.border}`, background: b.highlight ? C.emerald + '08' : 'transparent' }}>
                    <td style={{ padding: '9px 12px', fontWeight: b.highlight ? 700 : 400, color: b.highlight ? C.navy : C.muted }}>{b.name}{b.highlight && <span style={{ marginLeft: 6, fontSize: 10, background: C.emerald + '22', color: C.emerald, padding: '1px 5px', borderRadius: 3 }}>our system</span>}</td>
                    <td style={{ padding: '9px 12px', color: C.muted }}>{b.type}</td>
                    <td style={{ padding: '9px 12px', color: C.emerald, fontWeight: 600 }}>{(s * 100).toFixed(0)}%</td>
                    <td style={{ padding: '9px 12px', color: '#0071E3', fontWeight: 600 }}>{(sp * 100).toFixed(0)}%</td>
                    <td style={{ padding: '9px 12px', color: C.navy }}>{(f1(b.highlight ? op : { tp: Math.round(s*100), fp: Math.round((1-sp)*200), fn: Math.round((1-s)*100), tn: Math.round(sp*200) } as Op) * 100).toFixed(0)}%</td>
                    <td style={{ padding: '9px 12px', fontSize: 11, color: C.muted }}>{b.highlight ? `α = ${op.alpha}` : 'literature avg'}</td>
                  </tr>
                );
              })}
            </tbody>
          </table>
        </div>

        {/* Dataset card */}
        <div style={{ background: C.surface, border: `1px solid ${C.border}`, borderRadius: 10, padding: 20 }}>
          <div style={{ fontSize: 11, color: C.muted, textTransform: 'uppercase', letterSpacing: '0.08em', marginBottom: 14 }}>Validation Dataset</div>
          <div style={{ display: 'flex', gap: 24, flexWrap: 'wrap' }}>
            {[
              { label: 'Total frames',  val: DATASET.frames.toLocaleString() },
              { label: 'Fall events',   val: DATASET.falls },
              { label: 'Sessions',      val: DATASET.sessions },
              { label: 'Duration',      val: DATASET.duration },
            ].map(m => (
              <div key={m.label}>
                <div style={{ fontSize: 22, fontFamily: SERIF, fontWeight: 700, color: C.navy }}>{m.val}</div>
                <div style={{ fontSize: 11, color: C.muted, textTransform: 'uppercase', letterSpacing: '0.07em' }}>{m.label}</div>
              </div>
            ))}
            <div style={{ flex: 1, minWidth: 200 }}>
              <div style={{ fontSize: 12, color: C.muted, marginBottom: 4 }}>Conditions</div>
              <div style={{ fontSize: 13, color: C.navy }}>{DATASET.conditions}</div>
            </div>
          </div>
        </div>
      </div>
    </main>
  );
}
