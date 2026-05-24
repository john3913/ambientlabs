'use client';

import { useEffect, useRef, useState } from 'react';

const MONO  = 'var(--font-jetbrains-mono,monospace)';
const SERIF = 'var(--font-newsreader,Georgia,serif)';

const LABS = [
  {
    href: '/firmwarelab',
    tag: 'Hardware',
    title: 'Hardware Bring-up Lab',
    desc: 'IWR6843AOP EVM Rev G — T1–T6 test pipeline, SWRR197 schematic checklist, DC power rail table, and SOP boot mode reference.',
    accent: '#F0B429', accentRgb: '240,180,41',
    meta: 'IWR6843AOP · PROC091G · SWRR197',
  },
  {
    href: '/simulationlab',
    tag: 'Data',
    title: 'Simulation Lab',
    desc: '18 fps mmWave behavioral data generator — 24-hour zone timeline, pilot scenario engine, Schema V2 reference, and Athena query playground.',
    accent: '#2D72D2', accentRgb: '45,114,210',
    meta: 'mmWave · Parquet · Athena · pilot',
  },
  {
    href: '/devicelab',
    tag: 'Systems',
    title: 'Device Lab',
    desc: 'Full-stack device lifecycle simulator — AM62x boot sequence, IWR6843AOP radar init, MQTT publish, and IoT Core pipeline from ROM to dashboard.',
    accent: '#06B6D4', accentRgb: '6,182,212',
    meta: 'AM62x · IWR6843AOP · MQTT · boot',
  },
  {
    href: '/algorithmlab',
    tag: 'Clinical',
    title: 'Algorithm Lab',
    desc: 'Live activity classifier visualization — radar epoch plots, color-coded posture states, and fall event detection in real time.',
    accent: '#FFC940', accentRgb: '255,201,64',
    meta: 'IWR6843AOP · CFAR · posture · fall',
  },
  {
    href: '/algorithmperformance',
    tag: 'Clinical',
    title: 'Algorithm Performance',
    desc: 'Fall detection accuracy dashboard — ROC curve, confusion matrix, sensitivity/specificity tradeoffs across CFAR alpha values.',
    accent: '#059669', accentRgb: '5,150,105',
    meta: 'ROC · sensitivity · specificity · CFAR',
  },
  {
    href: '/backgroundlab',
    tag: 'Design',
    title: 'Background Lab',
    desc: 'Animated canvas background playground — 8 pattern types, real-time parameter tuning, and one-click copy-to-component for any project.',
    accent: '#C686FF', accentRgb: '198,134,255',
    meta: 'canvas · particles · WebGL · animation',
  },
  {
    href: '/pitchdecklab',
    tag: 'Presentation',
    title: 'Pitch Deck Lab',
    desc: 'Slide-by-slide pitch deck builder with editable copy per frame and full-screen presentation mode.',
    accent: '#7C3AED', accentRgb: '124,58,237',
    meta: 'slides · narrative · investor · pitch',
  },
  {
    href: '/mobilelab',
    tag: 'Mobile',
    title: 'Mobile Lab',
    desc: 'Mobile nurse dashboard prototype — alert feed, active room count, and resolved events optimized for phone viewports.',
    accent: '#1B7A6E', accentRgb: '27,122,110',
    meta: 'PWA · nurse · alerts · mobile',
  },
  {
    href: '/moneymatrix',
    tag: 'Finance',
    title: 'Money Matrix',
    desc: 'Financial modeling tool and game — runway, burn rate, and revenue scenario planning for seed-stage operations.',
    accent: '#3DCC91', accentRgb: '61,204,145',
    meta: 'runway · burn · model · seed',
  },
] as const;

// ── Canvas network background ─────────────────────────────────────────────────

function NetworkCanvas() {
  const ref = useRef<HTMLCanvasElement>(null);

  useEffect(() => {
    const canvas = ref.current; if (!canvas) return;
    const ctx = canvas.getContext('2d')!;
    let raf = 0;

    const NODE_COUNT = 52;
    type Node = { x: number; y: number; vx: number; vy: number };
    type Spark = { from: number; to: number; t: number; speed: number; color: string };

    const SPARK_COLORS = ['#2D72D2','#06B6D4','#F0B429','#3DCC91','#C686FF','#059669'];
    let nodes: Node[] = [];
    let sparks: Spark[] = [];
    let W = 0, H = 0;

    const resize = () => {
      W = canvas.width  = canvas.offsetWidth;
      H = canvas.height = canvas.offsetHeight;
      nodes = Array.from({ length: NODE_COUNT }, () => ({
        x: Math.random() * W, y: Math.random() * H,
        vx: (Math.random() - 0.5) * 0.18, vy: (Math.random() - 0.5) * 0.18,
      }));
    };
    resize();
    const ro = new ResizeObserver(resize); ro.observe(canvas);

    const D = 180;
    let frameCount = 0;

    const tick = () => {
      frameCount++;
      ctx.clearRect(0, 0, W, H);

      // move nodes
      nodes.forEach(n => {
        n.x += n.vx; n.y += n.vy;
        if (n.x < 0 || n.x > W) n.vx *= -1;
        if (n.y < 0 || n.y > H) n.vy *= -1;
      });

      // draw edges
      for (let i = 0; i < nodes.length; i++) {
        for (let j = i + 1; j < nodes.length; j++) {
          const dx = nodes[i].x - nodes[j].x;
          const dy = nodes[i].y - nodes[j].y;
          const dist = Math.sqrt(dx*dx + dy*dy);
          if (dist < D) {
            const alpha = (1 - dist/D) * 0.12;
            ctx.beginPath();
            ctx.moveTo(nodes[i].x, nodes[i].y);
            ctx.lineTo(nodes[j].x, nodes[j].y);
            ctx.strokeStyle = `rgba(100,140,200,${alpha})`;
            ctx.lineWidth = 0.8;
            ctx.stroke();
          }
        }
      }

      // spawn sparks periodically
      if (frameCount % 18 === 0 && sparks.length < 24) {
        const from = Math.floor(Math.random() * nodes.length);
        // find a neighbor
        let best = -1; let bestD = Infinity;
        for (let j = 0; j < nodes.length; j++) {
          if (j === from) continue;
          const dx = nodes[from].x - nodes[j].x;
          const dy = nodes[from].y - nodes[j].y;
          const d = Math.sqrt(dx*dx+dy*dy);
          if (d < D && d < bestD) { bestD = d; best = j; }
        }
        if (best >= 0) {
          sparks.push({ from, to: best, t: 0, speed: 0.012 + Math.random()*0.012, color: SPARK_COLORS[Math.floor(Math.random()*SPARK_COLORS.length)] });
        }
      }

      // draw & advance sparks
      sparks = sparks.filter(s => {
        s.t += s.speed;
        if (s.t > 1) return false;
        const n0 = nodes[s.from]; const n1 = nodes[s.to];
        const x = n0.x + (n1.x - n0.x) * s.t;
        const y = n0.y + (n1.y - n0.y) * s.t;
        // trail
        const x0 = n0.x + (n1.x - n0.x) * Math.max(0, s.t - 0.12);
        const y0 = n0.y + (n1.y - n0.y) * Math.max(0, s.t - 0.12);
        const grad = ctx.createLinearGradient(x0, y0, x, y);
        grad.addColorStop(0, `${s.color}00`);
        grad.addColorStop(1, `${s.color}cc`);
        ctx.beginPath(); ctx.moveTo(x0, y0); ctx.lineTo(x, y);
        ctx.strokeStyle = grad; ctx.lineWidth = 1.8; ctx.stroke();
        // head glow
        ctx.beginPath(); ctx.arc(x, y, 2.2, 0, Math.PI*2);
        ctx.fillStyle = s.color; ctx.fill();
        return true;
      });

      // draw nodes
      nodes.forEach(n => {
        ctx.beginPath(); ctx.arc(n.x, n.y, 1.8, 0, Math.PI*2);
        ctx.fillStyle = 'rgba(100,150,220,0.35)'; ctx.fill();
      });

      raf = requestAnimationFrame(tick);
    };
    raf = requestAnimationFrame(tick);
    return () => { cancelAnimationFrame(raf); ro.disconnect(); };
  }, []);

  return (
    <canvas ref={ref} style={{
      position: 'absolute', inset: 0, width: '100%', height: '100%', display: 'block',
    }} />
  );
}

// ── Lab card ─────────────────────────────────────────────────────────────────

function LabCard({ lab }: { lab: typeof LABS[number] }) {
  const [hov, setHov] = useState(false);
  return (
    <a
      href={lab.href}
      onMouseEnter={() => setHov(true)}
      onMouseLeave={() => setHov(false)}
      style={{
        display: 'block', padding: '24px 26px', borderRadius: 16, textDecoration: 'none',
        background: hov ? `rgba(${lab.accentRgb},0.07)` : 'rgba(255,255,255,0.03)',
        border: `1px solid ${hov ? `rgba(${lab.accentRgb},0.35)` : 'rgba(255,255,255,0.07)'}`,
        transition: 'all 0.2s', cursor: 'pointer',
        boxShadow: hov ? `0 8px 32px rgba(${lab.accentRgb},0.12)` : '0 2px 8px rgba(0,0,0,0.2)',
      }}
    >
      <div style={{ display: 'flex', alignItems: 'center', gap: 10, marginBottom: 14 }}>
        <span style={{
          fontFamily: MONO, fontSize: 9.5, padding: '3px 10px', borderRadius: 5,
          background: `rgba(${lab.accentRgb},0.15)`, color: lab.accent,
          letterSpacing: '0.1em', textTransform: 'uppercase',
        }}>{lab.tag}</span>
        <span style={{ fontFamily: MONO, fontSize: 9, color: 'rgba(255,255,255,0.25)', letterSpacing: '0.04em' }}>
          {lab.href.replace('/', '')}
        </span>
      </div>

      <div style={{ fontFamily: SERIF, fontWeight: 300, fontSize: 20, color: '#F0F2F5', marginBottom: 10, lineHeight: 1.25, letterSpacing: '-0.01em' }}>
        {lab.title}
      </div>

      <div style={{ fontFamily: MONO, fontSize: 11, color: 'rgba(255,255,255,0.45)', lineHeight: 1.65, marginBottom: 14 }}>
        {lab.desc}
      </div>

      <div style={{ fontFamily: MONO, fontSize: 9.5, color: `rgba(${lab.accentRgb},0.6)`, letterSpacing: '0.04em' }}>
        {lab.meta}
      </div>

      <div style={{
        marginTop: 18, display: 'flex', alignItems: 'center', gap: 6,
        fontFamily: MONO, fontSize: 10, color: hov ? lab.accent : 'rgba(255,255,255,0.25)',
        transition: 'color 0.2s',
      }}>
        Open lab
        <svg width={12} height={12} viewBox="0 0 12 12" fill="none">
          <path d="M2.5 6H9.5M6.5 3L9.5 6L6.5 9" stroke="currentColor" strokeWidth="1.3" strokeLinecap="round" strokeLinejoin="round"/>
        </svg>
      </div>
    </a>
  );
}

// ── Page ─────────────────────────────────────────────────────────────────────

export default function Home() {
  return (
    <div style={{ minHeight: '100vh', background: '#060A12', color: '#F0F2F5' }}>

      {/* ── Hero ─────────────────────────────────────────────────────────── */}
      <div style={{ position: 'relative', height: '100vh', minHeight: 560, display: 'flex', flexDirection: 'column', alignItems: 'center', justifyContent: 'center', overflow: 'hidden' }}>
        <NetworkCanvas />

        {/* Vignette */}
        <div style={{
          position: 'absolute', inset: 0, pointerEvents: 'none',
          background: 'radial-gradient(ellipse 80% 70% at 50% 50%, transparent 30%, #060A12 100%)',
        }} />

        {/* Hero content */}
        <div style={{ position: 'relative', zIndex: 1, textAlign: 'center', padding: '0 24px' }}>
          <div style={{ fontFamily: MONO, fontSize: 10.5, letterSpacing: '0.18em', textTransform: 'uppercase', color: 'rgba(255,255,255,0.3)', marginBottom: 24 }}>
            Ambient Intelligence · Research &amp; Engineering
          </div>

          <h1 style={{
            fontFamily: SERIF, fontWeight: 300, fontSize: 'clamp(52px,8vw,96px)',
            letterSpacing: '-0.035em', lineHeight: 1.0, margin: '0 0 24px',
            background: 'linear-gradient(135deg, #F0F2F5 40%, rgba(240,242,245,0.5))',
            WebkitBackgroundClip: 'text', WebkitTextFillColor: 'transparent', backgroundClip: 'text',
          }}>
            Ambient <em style={{ fontStyle: 'italic' }}>Labs</em>
          </h1>

          <p style={{ fontFamily: MONO, fontSize: 13, color: 'rgba(255,255,255,0.4)', letterSpacing: '0.04em', maxWidth: 520, margin: '0 auto 40px', lineHeight: 1.7 }}>
            Interactive engineering tools — hardware bring-up, data simulation, algorithm visualization, and clinical analytics for the ambient intelligence platform.
          </p>

          <a href="#labs" style={{
            display: 'inline-flex', alignItems: 'center', gap: 8,
            fontFamily: MONO, fontSize: 11, letterSpacing: '0.1em', textTransform: 'uppercase',
            color: 'rgba(255,255,255,0.5)', textDecoration: 'none', padding: '10px 22px',
            border: '1px solid rgba(255,255,255,0.12)', borderRadius: 8,
            transition: 'all 0.2s',
          }}>
            Browse labs
            <svg width={12} height={12} viewBox="0 0 12 12" fill="none">
              <path d="M6 2.5V9.5M3 6.5L6 9.5L9 6.5" stroke="currentColor" strokeWidth="1.3" strokeLinecap="round" strokeLinejoin="round"/>
            </svg>
          </a>
        </div>

        {/* Scroll fade */}
        <div style={{
          position: 'absolute', bottom: 0, left: 0, right: 0, height: 120, pointerEvents: 'none',
          background: 'linear-gradient(to bottom, transparent, #060A12)',
        }} />
      </div>

      {/* ── Lab grid ─────────────────────────────────────────────────────── */}
      <div id="labs" style={{ maxWidth: 1160, margin: '0 auto', padding: '80px 32px 120px' }}>
        <div style={{ marginBottom: 52 }}>
          <div style={{ fontFamily: MONO, fontSize: 10, color: 'rgba(255,255,255,0.25)', textTransform: 'uppercase', letterSpacing: '0.16em', marginBottom: 12 }}>
            {LABS.length} labs available
          </div>
          <h2 style={{ fontFamily: SERIF, fontWeight: 300, fontSize: 'clamp(28px,3.5vw,40px)', letterSpacing: '-0.02em', color: '#F0F2F5', lineHeight: 1.1 }}>
            Engineering &amp; Research Labs
          </h2>
        </div>

        <div style={{
          display: 'grid',
          gridTemplateColumns: 'repeat(auto-fill, minmax(340px, 1fr))',
          gap: 16,
        }}>
          {LABS.map(lab => <LabCard key={lab.href} lab={lab} />)}
        </div>
      </div>

      {/* ── Footer ───────────────────────────────────────────────────────── */}
      <div style={{ borderTop: '1px solid rgba(255,255,255,0.06)', padding: '28px 32px', display: 'flex', alignItems: 'center', justifyContent: 'space-between', maxWidth: 1160, margin: '0 auto' }}>
        <span style={{ fontFamily: SERIF, fontWeight: 300, fontSize: 15, color: 'rgba(255,255,255,0.3)', letterSpacing: '-0.01em' }}>
          Ambient <em style={{ fontStyle: 'italic' }}>Intelligence</em>
        </span>
        <span style={{ fontFamily: MONO, fontSize: 9.5, color: 'rgba(255,255,255,0.2)', letterSpacing: '0.08em' }}>
          ambientlabs.vercel.app
        </span>
      </div>
    </div>
  );
}
