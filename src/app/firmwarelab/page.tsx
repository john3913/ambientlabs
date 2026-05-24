'use client';

import { useState, useEffect, useCallback } from 'react';

// ── Palette ───────────────────────────────────────────────────────────────────

const C = {
  bg:    '#FFFFFF', bg2: '#F5F5F7', bg3: '#E8E8ED',
  line:  'rgba(0,0,0,0.07)', lineM: 'rgba(0,0,0,0.12)',
  text:  '#1D1D1F', text2: '#3A3A3C', text3: '#6E6E73', text4: '#AEAEB2',
  navy:  '#0A2540', blue: '#0071E3', amber: '#B45309', violet: '#5B21B6',
  green: '#22C55E', red: '#EF4444',
} as const;

const MONO  = 'var(--font-jetbrains-mono,monospace)';
const SERIF = 'var(--font-newsreader,Georgia,serif)';

// ── Types ─────────────────────────────────────────────────────────────────────

type TestStatus = 'idle' | 'pass' | 'fail' | 'skip';

const TS_CFG: Record<TestStatus, { label: string; bg: string; border: string; color: string }> = {
  idle: { label: 'Pending', bg: C.bg2,                       border: C.line,                    color: C.text4  },
  pass: { label: 'Pass',    bg: 'rgba(34,197,94,0.08)',       border: 'rgba(34,197,94,0.4)',      color: C.green  },
  fail: { label: 'Fail',    bg: 'rgba(239,68,68,0.08)',       border: 'rgba(239,68,68,0.4)',      color: C.red    },
  skip: { label: 'Skip',    bg: 'rgba(0,0,0,0.03)',           border: C.line,                    color: C.text4  },
};

const NEXT: Record<TestStatus, TestStatus> = { idle: 'pass', pass: 'fail', fail: 'skip', skip: 'idle' };

// ── T1–T6 test data ───────────────────────────────────────────────────────────

const TEST_STAGES: Array<{
  id: string; label: string; sub: string; category: string;
  tests: Array<{ id: string; desc: string; condition: string; expected: string }>;
}> = [
  {
    id: 't1', label: 'T1', sub: 'Blank Board', category: 'Pre-Assembly',
    tests: [
      { id: 't1-1', desc: 'GND distribution continuity', condition: 'Blank PCB; VSS, VSSA, off-board connectors to GND', expected: '< 0.2 Ω' },
      { id: 't1-2', desc: 'Power rail isolation to GND',  condition: 'Blank PCB; 1.2V, 1.0V, 1.8V, 3.3V rails to GND', expected: '> 10 kΩ' },
    ],
  },
  {
    id: 't2', label: 'T2', sub: 'Assembled', category: 'Post-Assembly',
    tests: [
      { id: 't2-1', desc: 'Visual inspection',            condition: 'Assembled, unpowered; orientation + solder quality', expected: 'No bridging, lifted pads, missing parts' },
      { id: 't2-2', desc: 'DC power rails to GND',        condition: 'Assembled, unpowered; 3.3V, 1.8V, 1.2V, 1.0V to GND', expected: '> 100 Ω after cap charging' },
      { id: 't2-3', desc: 'Multi-board orientation',      condition: 'Compare against PROC091G mechanical drawing',      expected: 'Matches board outline + connector positions' },
    ],
  },
  {
    id: 't3', label: 'T3', sub: 'Power Up', category: 'Power-On',
    tests: [
      { id: 't3-1', desc: 'PMIC output rails',            condition: 'Release PMIC NRST + EN1; hold IWR6843AOP NRST low; measure each rail', expected: 'Rails at set point; ripple per datasheet table' },
      { id: 't3-2', desc: 'VBGAP reference voltage',      condition: 'Release IWR6843AOP NRST (SOP=001); probe VBGAP pin', expected: '~0.9 V' },
      { id: 't3-3', desc: '40 MHz reference clock',       condition: 'Functional mode; probe CLKP/CLKM at near-device TP',  expected: '40 MHz ± 50 ppm' },
      { id: 't3-4', desc: 'WARM_RESET timing',            condition: 'Monitor WARM_RESET output at nRESET 0→1',             expected: '6–8 ms pulse 1→0→1; then held HIGH' },
      { id: 't3-5', desc: 'AR_1V4_APLL + AR_1V4_SYNTH',  condition: 'Configure chirp via Radar Studio; probe both pins',    expected: '1.4 V during chirping' },
      { id: 't3-6', desc: 'RF bandgap init (VBGAP)',      condition: 'Radar Studio active chirp; probe RF bandgap pin',      expected: '~1.0 V' },
    ],
  },
  {
    id: 't4', label: 'T4', sub: 'Digital IO', category: 'Peripherals',
    tests: [
      { id: 't4-1', desc: 'QSPI flash programming',       condition: 'SOP=010; UniFlash via Control UART (921600 baud)',     expected: 'Flash image written; readback OK' },
      { id: 't4-2', desc: 'QSPI flash boot',              condition: 'SOP=001; OOB demo via Control UART',                   expected: 'QSPI → RAM boot; MSS Logger output present' },
      { id: 't4-3', desc: 'GPIO read/write',              condition: 'mmWave SDK driver test',                                expected: 'GPIO toggles as expected' },
      { id: 't4-4', desc: 'SPI loopback',                 condition: 'mmWave SDK driver test; SPI primary ↔ secondary',      expected: 'Data round-trip correct' },
      { id: 't4-5', desc: 'UART loopback',                condition: 'mmWave SDK driver test; UART Tx→Rx',                   expected: 'Data echoes correctly' },
      { id: 't4-6', desc: 'CAN Tx/Rx',                   condition: 'mmWave SDK driver test; CAN transmit + receive',        expected: 'Frames received intact' },
      { id: 't4-7', desc: 'I2C read/write',               condition: 'mmWave SDK driver test; I2C bus write + read',         expected: 'ACK received; data correct' },
    ],
  },
  {
    id: 't5', label: 'T5', sub: 'RF Tests', category: 'RF',
    tests: [
      { id: 't5-1', desc: 'APLL clock output ppm check',  condition: 'Enable test mode; OSC_CLK_OUT pin (A14/K3) on scope', expected: '40 MHz ± 50 ppm; if >50 ppm: check XTAL load caps + guard ring' },
    ],
  },
  {
    id: 't6', label: 'T6', sub: 'System', category: 'End-to-End',
    tests: [
      { id: 't6-1', desc: 'mmWave demo end-to-end',        condition: 'Load OOB demo to QSPI; run; connect mmWave Visualizer', expected: 'Point cloud data visible; frame counter incrementing' },
      { id: 't6-2', desc: 'nERROR_OUT idle status',        condition: 'Normal operation; probe nERROR_OUT (U15)',              expected: 'Logic HIGH (VIOIN level)' },
    ],
  },
];

// ── Schematic checklist data ───────────────────────────────────────────────────

interface SchItem { id: string; text: string; note?: string }
interface SchSection { id: string; title: string; pin: string; items: SchItem[] }

const SCH_SECTIONS: SchSection[] = [
  {
    id: 'clk', title: 'Reference Clock', pin: 'A7, B7, A14',
    items: [
      { id: 'clk-1', text: '40 MHz XTAL connected between CLKP (A7) and CLKM (B7)' },
      { id: 'clk-2', text: '4.7 pF load caps on both CLKP and CLKM' },
      { id: 'clk-3', text: 'Low-capacitance guard ring routing — keep CLKP/CLKM short', note: 'High-risk trace; avoid vias; route away from switching supplies' },
      { id: 'clk-4', text: 'OSC_CLK_OUT test point placed (A14, K3) for APLL frequency verification' },
    ],
  },
  {
    id: 'reset', title: 'nRESET & Error Signals', pin: 'U11, U13–U15',
    items: [
      { id: 'reset-1', text: 'nRESET (U11): 10K pullup to VIOIN + 0.1 μF shunt cap', note: 'Assert AFTER power supplies stable AND SOP pins set' },
      { id: 'reset-2', text: 'WARM_RESET (U13): 10K pullup to VIOIN (open drain)', note: 'Avoid using as input — prefer external nRESET for recovery' },
      { id: 'reset-3', text: 'nERROR_IN (U14): 10K pullup to VIOIN (open drain)' },
      { id: 'reset-4', text: 'nERROR_OUT (U15): 10K pullup to VIOIN (open drain)' },
    ],
  },
  {
    id: 'sop', title: 'SOP Boot Mode Pins', pin: 'U10, M3, V10',
    items: [
      { id: 'sop-1', text: 'SOP0 (U10): 10K pullup to VIOIN', note: 'Shared with TDO — must never float; determines boot mode bit 0' },
      { id: 'sop-2', text: 'SOP1 (M3): configurable via jumper (pulldown=GND for functional, pullup for flash/debug mode)', note: 'SOP[2:1:0]=001 functional, 010 flash programming, 100 debug' },
      { id: 'sop-3', text: 'SOP2 (V10): configurable via jumper' },
      { id: 'sop-4', text: 'All SOP pins stable and settled before nRESET 0→1 transition', note: 'Setup/hold not characterized — assert SOP well before releasing nRESET' },
    ],
  },
  {
    id: 'qspi', title: 'QSPI Flash', pin: 'H3, G2, J3, K2, H2, J2',
    items: [
      { id: 'qspi-1', text: 'Compatible QSPI part populated (e.g. MX25R1635FZUIH0 or equiv.)', note: '≥ 1 MB flash required; 2–4 MB recommended for backup image slot (SBL_BACKUP_IMAGE_OFFSET)' },
      { id: 'qspi-2', text: '10K pullup on QSPI_D2 and QSPI_D3' },
      { id: 'qspi-3', text: '10K pullup on QSPI_CS' },
      { id: 'qspi-4', text: 'QSPI_CLK trace: matched length, short, treated as high-speed signal' },
    ],
  },
  {
    id: 'spi', title: 'Host SPI (Secondary)', pin: 'C2, D2, D1, F2',
    items: [
      { id: 'spi-1', text: 'SPI_CSN (C2): 10K pullup to VIOIN' },
      { id: 'spi-2', text: 'SPI_CLK (D2): 10K pullup to VIOIN' },
      { id: 'spi-3', text: 'HOST_INTR GPIO: 10K pulldown to GND' },
      { id: 'spi-4', text: 'IWR6843AOP wired as SPI secondary — host AM62 drives CLK and CS' },
    ],
  },
  {
    id: 'uart', title: 'UART / Control Port', pin: 'U16, V16, E2, D3',
    items: [
      { id: 'uart-1', text: 'Control UART Tx (V16): 100K pullup to VIOIN', note: 'Used for both flashing (SOP=010) and OOB demo at 921600 baud' },
      { id: 'uart-2', text: 'Control UART Rx (U16): 100K pullup to VIOIN' },
      { id: 'uart-3', text: 'MSS Logger (E2) connected — required for OOB demo radar data output', note: 'Pinmux: normally SPI_CLK2; 100K pullup if used as UART Tx' },
    ],
  },
  {
    id: 'jtag', title: 'JTAG Debug', pin: 'T3, U9, U10, TMS',
    items: [
      { id: 'jtag-1', text: 'TCK (T3), TDI (U9), TDO (SOP0/U10), TMS: all brought to test points' },
      { id: 'jtag-2', text: 'TDO NOT left floating — shares pad with SOP0', note: 'Floating TDO corrupts SOP0 boot mode; add test point + weak pullup' },
      { id: 'jtag-3', text: 'XDS110 debug probe wired to JTAG header + Control UART' },
    ],
  },
  {
    id: 'i2c', title: 'I2C', pin: 'G3, G1',
    items: [
      { id: 'i2c-1', text: 'I2C_SCL (G3): 10K pullup to VIOIN' },
      { id: 'i2c-2', text: 'I2C_SDA (G1): 10K pullup to VIOIN' },
    ],
  },
  {
    id: 'misc', title: 'Miscellaneous', pin: 'V2, M2, P17–T18',
    items: [
      { id: 'misc-1', text: 'VPP (V2): DNP in normal operation — supply 1.7V only during one-time-programming', note: 'Applying VPP at runtime will damage the device' },
      { id: 'misc-2', text: 'GPIO0 (M2): connected to host processor for application-start indicator' },
      { id: 'misc-3', text: 'Analog test lines (P18, P17, R18, T18, C9, C10): test points placed for factory bring-up' },
      { id: 'misc-4', text: 'BSS Logger (D3): test point with optional 100K pullup if used for UART debug output' },
    ],
  },
];

// ── DC power rails ─────────────────────────────────────────────────────────────

const POWER_RAILS = [
  { rail: 'VDD12',    voltage: '1.2 V', load: 'Digital core',              source: 'PMIC BUCK1 (LP87524J)' },
  { rail: 'VDDR',     voltage: '1.0 V', load: 'Internal cache / DDR',      source: 'PMIC BUCK2' },
  { rail: 'VIOIN',    voltage: '1.8 V', load: 'I/O ring, pullup supply',   source: 'PMIC BUCK3' },
  { rail: 'VIN_RF1',  voltage: '1.3 V', load: 'RF LDO 1',                  source: 'PMIC BUCK4 / ext LDO' },
  { rail: 'VIN_RF2',  voltage: '1.3 V', load: 'RF LDO 2',                  source: 'PMIC BUCK4 / ext LDO' },
  { rail: 'VDD33',    voltage: '3.3 V', load: 'Analog / peripheral supply', source: 'PMIC input or external' },
  { rail: 'VBGAP',    voltage: '~0.9 V', load: 'Internal bandgap ref (probe only)', source: 'Internal — do not drive' },
];

// ── SOP mode data ─────────────────────────────────────────────────────────────

const SOP_MODES = [
  { bits: '001', label: 'Functional / Flash-Boot', desc: 'Normal steady-state operation. Boots firmware from QSPI flash. MSS Logger output active.', color: C.blue, rgb: '0,113,227' },
  { bits: '010', label: 'Flash Programming',        desc: 'UART download mode. AM62 asserts UART break → streams metaImage via UniFlash or mmWave SDK flash tool on Control UART.', color: C.amber, rgb: '180,83,9',
    cmd: `# SOP[2:1:0] = 010, UART break, then stream
python3 mmwave-sdk/tools/flash/UniFlash.py \\
  --port /dev/tty.usbserial-XXXXX \\
  --image metaImage.bin` },
  { bits: '100', label: 'Debug / Development',      desc: 'JTAG + CCS attach mode. Used during IWR6843AOP firmware development with XDS110 probe.', color: C.violet, rgb: '91,33,182' },
];

// ── Sub-components ─────────────────────────────────────────────────────────────

function CopyButton({ text }: { text: string }) {
  const [copied, setCopied] = useState(false);
  const copy = useCallback(() => {
    navigator.clipboard.writeText(text).then(() => { setCopied(true); setTimeout(() => setCopied(false), 1800); });
  }, [text]);
  return (
    <button onClick={copy} style={{
      fontFamily: MONO, fontSize: 10.5, padding: '4px 10px', borderRadius: 4,
      border: '1px solid rgba(255,255,255,0.13)',
      background: copied ? 'rgba(61,204,145,0.15)' : 'rgba(255,255,255,0.06)',
      color: copied ? '#3DCC91' : 'rgba(255,255,255,0.5)',
      cursor: 'pointer', transition: 'all 0.18s',
    }}>
      {copied ? 'Copied' : 'Copy'}
    </button>
  );
}

function SectionHead({ num, title, sub }: { num: string; title: string; sub: string }) {
  return (
    <div style={{ marginBottom: 32 }}>
      <div style={{ fontFamily: MONO, fontSize: 10.5, fontWeight: 500, letterSpacing: '0.14em', textTransform: 'uppercase', color: C.text4, marginBottom: 10 }}>{num}</div>
      <h2 style={{ fontFamily: SERIF, fontWeight: 300, fontSize: 'clamp(28px,3.5vw,40px)', letterSpacing: '-0.02em', color: C.navy, margin: '0 0 8px', lineHeight: 1.1 }}>{title}</h2>
      <div style={{ fontFamily: MONO, fontSize: 11, color: C.text3, letterSpacing: '0.06em' }}>{sub}</div>
    </div>
  );
}

function PipelineConnector({ status }: { status: TestStatus }) {
  const active = status === 'pass';
  const color  = status === 'pass' ? C.green : status === 'fail' ? C.red : 'rgba(0,0,0,0.13)';
  return (
    <svg width={36} height={24} style={{ flexShrink: 0, overflow: 'visible', alignSelf: 'flex-start', marginTop: 22 }}>
      <line x1={2} y1={12} x2={30} y2={12} stroke={color} strokeWidth={active ? 1.5 : 1} strokeDasharray={active ? '0' : '4 3'} />
      <polyline points="24,7 30,12 24,17" stroke={color} strokeWidth={1.5} fill="none" />
      {active && (
        <circle r={3} fill={color} opacity={0.9}>
          <animateMotion dur="1.4s" repeatCount="indefinite" path="M2,12 L30,12" />
        </circle>
      )}
    </svg>
  );
}

// ── Main Page ─────────────────────────────────────────────────────────────────

export default function FirmwareLab() {
  const [testSt,    setTestSt]    = useState<Record<string, TestStatus>>(() => Object.fromEntries(TEST_STAGES.map(s => [s.id, 'idle' as TestStatus])));
  const [subSt,     setSubSt]     = useState<Record<string, TestStatus>>(() => {
    const m: Record<string, TestStatus> = {};
    TEST_STAGES.forEach(s => s.tests.forEach(t => { m[t.id] = 'idle'; }));
    return m;
  });
  const [checked,   setChecked]   = useState<Record<string, boolean>>({});
  const [expandedT, setExpandedT] = useState<string | null>(null);
  const [expandedS, setExpandedS] = useState<string | null>('clk');

  useEffect(() => {
    try {
      const ts = localStorage.getItem('fwlab-ts'); const ss = localStorage.getItem('fwlab-ss'); const ch = localStorage.getItem('fwlab-ch');
      if (ts) setTestSt(JSON.parse(ts)); if (ss) setSubSt(JSON.parse(ss)); if (ch) setChecked(JSON.parse(ch));
    } catch {}
  }, []);
  useEffect(() => { try { localStorage.setItem('fwlab-ts', JSON.stringify(testSt)); } catch {} }, [testSt]);
  useEffect(() => { try { localStorage.setItem('fwlab-ss', JSON.stringify(subSt));  } catch {} }, [subSt]);
  useEffect(() => { try { localStorage.setItem('fwlab-ch', JSON.stringify(checked)); } catch {} }, [checked]);

  const cycleTest    = useCallback((id: string) => setTestSt(p  => ({ ...p,  [id]: NEXT[p[id]]  })), []);
  const cycleSub     = useCallback((id: string) => setSubSt(p   => ({ ...p,  [id]: NEXT[p[id]]  })), []);
  const toggleCheck  = useCallback((id: string) => setChecked(p => ({ ...p,  [id]: !p[id]       })), []);
  const resetAll     = useCallback(() => {
    setTestSt(Object.fromEntries(TEST_STAGES.map(s => [s.id, 'idle' as TestStatus])));
    const m: Record<string, TestStatus> = {};
    TEST_STAGES.forEach(s => s.tests.forEach(t => { m[t.id] = 'idle'; }));
    setSubSt(m); setChecked({});
  }, []);

  const totalSch  = SCH_SECTIONS.reduce((s, sec) => s + sec.items.length, 0);
  const doneSch   = SCH_SECTIONS.reduce((s, sec) => s + sec.items.filter(it => checked[it.id]).length, 0);
  const totalSub  = TEST_STAGES.reduce((s, st) => s + st.tests.length, 0);
  const passSub   = Object.values(subSt).filter(v => v === 'pass').length;
  const passStage = Object.values(testSt).filter(v => v === 'pass').length;
  const pct       = Math.round(((doneSch + passSub) / (totalSch + totalSub)) * 100);

  return (
    <div style={{ minHeight: '100vh', background: C.bg, color: C.text }}>
      <style>{`
        @keyframes sipulse{0%,100%{opacity:1}50%{opacity:0.45}}
        .ck-row:hover{background:rgba(0,113,227,0.03)!important}
        .hov-card:hover{box-shadow:0 4px 20px rgba(0,0,0,0.08)!important}
      `}</style>

      {/* ── Hero ─────────────────────────────────────────────────────────── */}
      <div style={{ borderBottom: `1px solid ${C.line}`, background: C.bg2 }}>
        <div style={{ maxWidth: 1120, margin: '0 auto', padding: '56px 32px 48px' }}>
          <div style={{ display: 'flex', alignItems: 'flex-start', justifyContent: 'space-between', gap: 32, flexWrap: 'wrap' }}>
            <div>
              <div style={{ fontFamily: MONO, fontSize: 10.5, letterSpacing: '0.14em', textTransform: 'uppercase', color: C.text4, marginBottom: 12 }}>
                IWR6843AOP · PROC091G Rev G · SWRR197
              </div>
              <h1 style={{ fontFamily: SERIF, fontWeight: 300, fontSize: 'clamp(36px,5vw,58px)', letterSpacing: '-0.025em', color: C.navy, margin: '0 0 14px', lineHeight: 1.05 }}>
                Hardware Bring-up Lab
              </h1>
              <div style={{ fontFamily: MONO, fontSize: 11.5, color: C.text3, letterSpacing: '0.03em', maxWidth: 540, lineHeight: 1.65 }}>
                Schematic review checklist, DC power rail verification, and T1–T6 test sequence for the IWR6843AOP EVM Rev G bring-up. Based on TI SWRR197.
              </div>
            </div>

            {/* Progress card */}
            <div style={{ display: 'flex', flexDirection: 'column', gap: 12, minWidth: 240 }}>
              <div style={{ background: C.bg, border: `1px solid ${C.line}`, borderRadius: 14, padding: '18px 22px' }}>
                <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'baseline', marginBottom: 12 }}>
                  <span style={{ fontFamily: MONO, fontSize: 10, color: C.text4, textTransform: 'uppercase', letterSpacing: '0.12em' }}>Completion</span>
                  <span style={{ fontFamily: MONO, fontSize: 22, color: C.navy, fontWeight: 700 }}>{pct}%</span>
                </div>
                <div style={{ height: 4, background: C.bg3, borderRadius: 2, marginBottom: 12 }}>
                  <div style={{ height: '100%', width: `${pct}%`, background: C.blue, borderRadius: 2, transition: 'width 0.35s' }} />
                </div>
                <div style={{ display: 'flex', flexDirection: 'column', gap: 5 }}>
                  <div style={{ display: 'flex', justifyContent: 'space-between' }}>
                    <span style={{ fontFamily: MONO, fontSize: 10, color: C.text4 }}>Schematic items</span>
                    <span style={{ fontFamily: MONO, fontSize: 10, color: doneSch === totalSch ? C.green : C.text3 }}>{doneSch}/{totalSch}</span>
                  </div>
                  <div style={{ display: 'flex', justifyContent: 'space-between' }}>
                    <span style={{ fontFamily: MONO, fontSize: 10, color: C.text4 }}>Sub-tests passed</span>
                    <span style={{ fontFamily: MONO, fontSize: 10, color: passSub === totalSub ? C.green : C.text3 }}>{passSub}/{totalSub}</span>
                  </div>
                  <div style={{ display: 'flex', justifyContent: 'space-between' }}>
                    <span style={{ fontFamily: MONO, fontSize: 10, color: C.text4 }}>T-stages passed</span>
                    <span style={{ fontFamily: MONO, fontSize: 10, color: passStage >= 6 ? C.green : C.text3 }}>T{passStage}/6</span>
                  </div>
                </div>
              </div>
              <button onClick={resetAll} style={{ fontFamily: MONO, fontSize: 10.5, padding: '8px 16px', borderRadius: 8, border: `1px solid ${C.line}`, background: C.bg, color: C.text4, cursor: 'pointer', transition: 'all 0.15s' }}>
                Reset all
              </button>
            </div>
          </div>
        </div>
      </div>

      <div style={{ maxWidth: 1120, margin: '0 auto', padding: '0 32px 80px' }}>

        {/* ── T1–T6 Pipeline Board ─────────────────────────────────────────── */}
        <div style={{ padding: '48px 0 0' }}>
          <div style={{ fontFamily: MONO, fontSize: 10, color: C.text4, textTransform: 'uppercase', letterSpacing: '0.14em', marginBottom: 20 }}>
            T1–T6 Bring-Up Test Sequence · Click stage to cycle status · Expand for sub-tests
          </div>

          {/* Pipeline strip */}
          <div style={{ display: 'flex', alignItems: 'flex-start', gap: 0 }}>
            {TEST_STAGES.map((stage, i) => {
              const cfg = TS_CFG[testSt[stage.id]];
              const open = expandedT === stage.id;
              return (
                <div key={stage.id} style={{ display: 'flex', alignItems: 'flex-start', flex: '1 1 0', minWidth: 0 }}>
                  <div style={{ flex: 1, minWidth: 0 }}>
                    {/* Stage box */}
                    <div
                      onClick={() => cycleTest(stage.id)}
                      style={{
                        padding: '14px 14px', borderRadius: 10, cursor: 'pointer',
                        background: cfg.bg, border: `1px solid ${cfg.border}`,
                        transition: 'all 0.15s', position: 'relative',
                      }}
                    >
                      {testSt[stage.id] === 'pass' && <span style={{ position: 'absolute', top: 8, right: 9, color: C.green, fontSize: 11, fontWeight: 700 }}>✓</span>}
                      {testSt[stage.id] === 'fail' && <span style={{ position: 'absolute', top: 8, right: 9, color: C.red,   fontSize: 11 }}>✕</span>}
                      <div style={{ fontFamily: MONO, fontSize: 14, color: cfg.color, fontWeight: 700, marginBottom: 2 }}>{stage.label}</div>
                      <div style={{ fontFamily: MONO, fontSize: 9,  color: C.text4,   marginBottom: 5 }}>{stage.sub}</div>
                      <div style={{ fontFamily: MONO, fontSize: 8,  color: C.text4,   marginBottom: 6, textTransform: 'uppercase', letterSpacing: '0.06em' }}>{stage.category}</div>
                      <div style={{ fontFamily: MONO, fontSize: 9,  color: cfg.color, textTransform: 'uppercase', letterSpacing: '0.08em', opacity: testSt[stage.id] === 'idle' ? 0.5 : 1 }}>{cfg.label}</div>
                    </div>
                    {/* Expand button */}
                    <button
                      onClick={() => setExpandedT(p => p === stage.id ? null : stage.id)}
                      style={{
                        width: '100%', marginTop: 4, padding: '4px 6px',
                        fontFamily: MONO, fontSize: 9, letterSpacing: '0.04em',
                        background: 'transparent', border: `1px solid ${C.line}`, borderRadius: 6,
                        color: C.text4, cursor: 'pointer', textAlign: 'center',
                      }}
                    >
                      {open ? '▲' : `▼ ${stage.tests.length} tests`}
                    </button>
                  </div>
                  {i < TEST_STAGES.length - 1 && <PipelineConnector status={testSt[stage.id]} />}
                </div>
              );
            })}
          </div>

          {/* Expanded sub-tests */}
          {expandedT && (() => {
            const stage = TEST_STAGES.find(s => s.id === expandedT)!;
            return (
              <div style={{ marginTop: 16, padding: '20px 24px', borderRadius: 14, background: C.bg2, border: `1px solid ${C.lineM}` }}>
                <div style={{ fontFamily: MONO, fontSize: 11, color: C.navy, fontWeight: 600, textTransform: 'uppercase', letterSpacing: '0.08em', marginBottom: 16 }}>
                  {stage.label} — {stage.sub}
                </div>
                <div style={{ display: 'flex', flexDirection: 'column', gap: 6 }}>
                  {stage.tests.map(t => {
                    const cfg = TS_CFG[subSt[t.id]];
                    return (
                      <div key={t.id} className="ck-row" onClick={() => cycleSub(t.id)}
                        style={{ display: 'flex', alignItems: 'flex-start', gap: 14, padding: '11px 14px', borderRadius: 8, background: cfg.bg, border: `1px solid ${cfg.border}`, cursor: 'pointer', transition: 'all 0.15s' }}>
                        <span style={{ fontFamily: MONO, fontSize: 9.5, color: C.text4, minWidth: 38, flexShrink: 0, paddingTop: 1 }}>{t.id.toUpperCase()}</span>
                        <div style={{ flex: 1, minWidth: 0 }}>
                          <div style={{ fontFamily: MONO, fontSize: 11, color: C.text2, marginBottom: 2, fontWeight: 600 }}>{t.desc}</div>
                          <div style={{ fontFamily: MONO, fontSize: 10, color: C.text4, lineHeight: 1.5 }}>{t.condition}</div>
                        </div>
                        <div style={{ textAlign: 'right', flexShrink: 0, minWidth: 100 }}>
                          <div style={{ fontFamily: MONO, fontSize: 10, color: cfg.color, lineHeight: 1.45 }}>{t.expected}</div>
                          <div style={{ fontFamily: MONO, fontSize: 9, color: cfg.color, textTransform: 'uppercase', letterSpacing: '0.06em', marginTop: 3 }}>{cfg.label}</div>
                        </div>
                      </div>
                    );
                  })}
                </div>
                <div style={{ marginTop: 10, fontFamily: MONO, fontSize: 9.5, color: C.text4 }}>
                  Click any row to cycle: Pending → Pass → Fail → Skip
                </div>
              </div>
            );
          })()}
        </div>

        {/* divider */}
        <div style={{ height: 1, background: C.line, margin: '52px 0 52px' }} />

        {/* ── § 01 Schematic Review ──────────────────────────────────────── */}
        <SectionHead num="§ 01" title="Schematic Review" sub="SWRR197 SCH_Checklist — all sections must be signed off before fab order" />

        {/* Section mini-grid */}
        <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fill, minmax(150px, 1fr))', gap: 8, marginBottom: 24 }}>
          {SCH_SECTIONS.map(sec => {
            const done  = sec.items.filter(it => checked[it.id]).length;
            const total = sec.items.length;
            const full  = done === total;
            return (
              <div key={sec.id} onClick={() => setExpandedS(p => p === sec.id ? null : sec.id)}
                style={{
                  padding: '10px 14px', borderRadius: 10, cursor: 'pointer',
                  background: full ? 'rgba(34,197,94,0.07)' : expandedS === sec.id ? C.bg2 : C.bg,
                  border: `1px solid ${full ? 'rgba(34,197,94,0.3)' : C.line}`,
                  transition: 'all 0.15s',
                }}>
                <div style={{ fontFamily: MONO, fontSize: 10.5, color: full ? C.green : C.navy, fontWeight: 600, marginBottom: 6 }}>{sec.title}</div>
                <div style={{ height: 3, background: C.bg3, borderRadius: 2, marginBottom: 5 }}>
                  <div style={{ height: '100%', width: `${(done/total)*100}%`, background: full ? C.green : C.blue, borderRadius: 2, transition: 'width 0.3s' }} />
                </div>
                <div style={{ fontFamily: MONO, fontSize: 9.5, color: full ? C.green : C.text4 }}>{done}/{total}</div>
              </div>
            );
          })}
        </div>

        {/* Expandable checklist sections */}
        <div style={{ display: 'flex', flexDirection: 'column', gap: 6, marginBottom: 56 }}>
          {SCH_SECTIONS.map(sec => {
            const done  = sec.items.filter(it => checked[it.id]).length;
            const total = sec.items.length;
            const open  = expandedS === sec.id;
            const full  = done === total;
            return (
              <div key={sec.id} style={{ border: `1px solid ${full ? 'rgba(34,197,94,0.25)' : C.line}`, borderRadius: 12, overflow: 'hidden', background: C.bg }}>
                <div onClick={() => setExpandedS(p => p === sec.id ? null : sec.id)}
                  style={{ display: 'flex', alignItems: 'center', padding: '13px 20px', cursor: 'pointer', gap: 14, background: open ? C.bg2 : C.bg, transition: 'background 0.15s' }}>
                  <div style={{
                    width: 30, height: 30, borderRadius: 7, flexShrink: 0,
                    background: full ? 'rgba(34,197,94,0.12)' : C.bg3,
                    display: 'flex', alignItems: 'center', justifyContent: 'center',
                  }}>
                    <span style={{ fontFamily: MONO, fontSize: full ? 13 : 10, color: full ? C.green : C.text4, fontWeight: 600 }}>
                      {full ? '✓' : `${done}/${total}`}
                    </span>
                  </div>
                  <div style={{ flex: 1 }}>
                    <span style={{ fontFamily: MONO, fontSize: 12, color: C.navy, fontWeight: 600 }}>{sec.title}</span>
                    <span style={{ fontFamily: MONO, fontSize: 9.5, color: C.text4, marginLeft: 12 }}>Pin {sec.pin}</span>
                  </div>
                  <div style={{ height: 3, width: 60, background: C.bg3, borderRadius: 2, flexShrink: 0 }}>
                    <div style={{ height: '100%', width: `${(done/total)*100}%`, background: full ? C.green : C.blue, borderRadius: 2, transition: 'width 0.3s' }} />
                  </div>
                  <span style={{ fontFamily: MONO, fontSize: 10, color: C.text4, marginLeft: 6 }}>{open ? '▲' : '▼'}</span>
                </div>
                {open && (
                  <div style={{ borderTop: `1px solid ${C.line}` }}>
                    {sec.items.map((item, idx) => (
                      <div key={item.id} className="ck-row" onClick={() => toggleCheck(item.id)}
                        style={{
                          display: 'flex', alignItems: 'flex-start', gap: 14, padding: '12px 20px', cursor: 'pointer',
                          background: checked[item.id] ? 'rgba(34,197,94,0.04)' : 'transparent',
                          borderBottom: idx < sec.items.length - 1 ? `1px solid ${C.line}` : 'none',
                          transition: 'background 0.12s',
                        }}>
                        <div style={{
                          width: 18, height: 18, borderRadius: 4, flexShrink: 0, marginTop: 2,
                          border: `1.5px solid ${checked[item.id] ? C.green : C.lineM}`,
                          background: checked[item.id] ? 'rgba(34,197,94,0.15)' : 'transparent',
                          display: 'flex', alignItems: 'center', justifyContent: 'center',
                        }}>
                          {checked[item.id] && <span style={{ color: C.green, fontSize: 10, fontWeight: 700 }}>✓</span>}
                        </div>
                        <div style={{ flex: 1 }}>
                          <div style={{ fontFamily: MONO, fontSize: 11.5, color: checked[item.id] ? C.text3 : C.text2, textDecoration: checked[item.id] ? 'line-through' : 'none', lineHeight: 1.5 }}>
                            {item.text}
                          </div>
                          {item.note && (
                            <div style={{ fontFamily: MONO, fontSize: 10, color: C.amber, marginTop: 4, lineHeight: 1.45 }}>
                              ⚠ {item.note}
                            </div>
                          )}
                        </div>
                      </div>
                    ))}
                  </div>
                )}
              </div>
            );
          })}
        </div>

        {/* divider */}
        <div style={{ height: 1, background: C.line, margin: '0 0 52px' }} />

        {/* ── § 02 DC Power Rails ────────────────────────────────────────── */}
        <SectionHead num="§ 02" title="DC Power & PMIC" sub="LP87524J reference — 5V input, 4 regulated outputs + ext RF LDOs" />
        <div style={{ background: C.bg, border: `1px solid ${C.line}`, borderRadius: 14, overflow: 'hidden', marginBottom: 56, boxShadow: '0 2px 12px rgba(0,0,0,0.04)' }}>
          <table style={{ width: '100%', borderCollapse: 'collapse' }}>
            <thead>
              <tr style={{ background: C.bg2, borderBottom: `1px solid ${C.line}` }}>
                {['Rail', 'Nominal', 'Load / Function', 'Source'].map(h => (
                  <th key={h} style={{ fontFamily: MONO, fontSize: 10, color: C.text4, textTransform: 'uppercase', letterSpacing: '0.1em', padding: '12px 20px', textAlign: 'left', fontWeight: 500 }}>{h}</th>
                ))}
              </tr>
            </thead>
            <tbody>
              {POWER_RAILS.map((r, i) => (
                <tr key={r.rail} style={{ background: i % 2 === 1 ? C.bg2 : C.bg, borderBottom: `1px solid ${C.line}` }}>
                  <td style={{ fontFamily: MONO, fontSize: 11, color: C.navy, padding: '12px 20px', fontWeight: 600 }}>{r.rail}</td>
                  <td style={{ fontFamily: MONO, fontSize: 14, color: C.blue, padding: '12px 20px', fontWeight: 700 }}>{r.voltage}</td>
                  <td style={{ fontFamily: MONO, fontSize: 11, color: C.text2, padding: '12px 20px' }}>{r.load}</td>
                  <td style={{ fontFamily: MONO, fontSize: 11, color: C.text3, padding: '12px 20px' }}>{r.source}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>

        {/* divider */}
        <div style={{ height: 1, background: C.line, margin: '0 0 52px' }} />

        {/* ── § 03 SOP Boot Modes ───────────────────────────────────────── */}
        <SectionHead num="§ 03" title="SOP Boot Modes" sub="Sense-on-Power — pins latched at nRESET 0→1; never change at runtime" />
        <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fit, minmax(280px, 1fr))', gap: 16, marginBottom: 56 }}>
          {SOP_MODES.map(m => (
            <div key={m.bits} className="hov-card" style={{ padding: '22px 24px', borderRadius: 14, border: `1px solid rgba(0,0,0,0.08)`, background: C.bg, boxShadow: '0 2px 8px rgba(0,0,0,0.04)', transition: 'box-shadow 0.2s' }}>
              <div style={{ display: 'flex', alignItems: 'center', gap: 14, marginBottom: 12 }}>
                <div style={{
                  fontFamily: MONO, fontSize: 20, fontWeight: 700, color: m.color,
                  background: `rgba(${m.rgb},0.1)`, padding: '6px 12px', borderRadius: 8, letterSpacing: '0.08em',
                }}>{m.bits}</div>
                <div style={{ fontFamily: MONO, fontSize: 11, color: C.navy, fontWeight: 600 }}>{m.label}</div>
              </div>
              <div style={{ fontFamily: MONO, fontSize: 11, color: C.text3, lineHeight: 1.65, marginBottom: m.cmd ? 14 : 0 }}>{m.desc}</div>
              {m.cmd && (
                <div style={{ borderRadius: 8, overflow: 'hidden', border: `1px solid ${C.lineM}` }}>
                  <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', padding: '7px 12px', background: '#1A1E26', borderBottom: '1px solid rgba(255,255,255,0.07)' }}>
                    <span style={{ fontFamily: MONO, fontSize: 9, color: 'rgba(255,255,255,0.3)' }}>flash command</span>
                    <CopyButton text={m.cmd} />
                  </div>
                  <pre style={{ margin: 0, padding: '12px 14px', fontFamily: MONO, fontSize: 10.5, color: '#ABB2BF', background: '#1A1E26', overflowX: 'auto', lineHeight: 1.65 }}>
                    {m.cmd}
                  </pre>
                </div>
              )}
            </div>
          ))}
        </div>

        {/* divider */}
        <div style={{ height: 1, background: C.line, margin: '0 0 52px' }} />

        {/* ── § 04 Resources ───────────────────────────────────────────── */}
        <SectionHead num="§ 04" title="Resources" sub="Design files, datasheets, and tools — all in ambientintel/ambientfirm" />
        <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fill, minmax(300px, 1fr))', gap: 10 }}>
          {[
            { tag: 'Datasheet', label: 'IWR6843AOP Datasheet (TI)',           path: 'docs/datasheets/iwr6843aop.pdf',                            color: C.blue   },
            { tag: 'Datasheet', label: 'IWR6843AOP v1.1 (Mistral)',            path: 'docs/datasheets/IWR6843AOPv1_1.pdf',                        color: C.blue   },
            { tag: 'Datasheet', label: '60 GHz Industrial AoP Radar',          path: 'docs/datasheets/60GHz-Industrial-AoP-Radar.pdf',            color: C.blue   },
            { tag: 'Altium',    label: 'EVM Design Package Rev G (sprr418)',   path: 'docs/sprr418/Rev.G/',                                       color: C.navy   },
            { tag: 'BOM+Sch',  label: 'Assembly Package Rev G ES2 (swrr166)', path: 'docs/swrr166/ES2 (Rev. G)/',                               color: C.navy   },
            { tag: 'Checklist', label: 'SWRR197 HW Bring-up Checklist',        path: 'docs/xWR6843AOP_HW_BringUp_Schematic_and_Layout_Checklist.xlsx', color: C.violet },
            { tag: 'App Note',  label: 'Bootloader Flow SWRA627',              path: 'ti.com/lit/an/swra627/swra627.pdf',                         color: '#1B7A6E' },
            { tag: 'SDK',       label: 'mmWave SDK v03.06.02.00-LTS',          path: 'Current SDK for IWR6843AOP — TI Resource Explorer',         color: C.text3  },
          ].map((r, i) => (
            <div key={i} className="hov-card" style={{ padding: '15px 18px', borderRadius: 11, border: `1px solid ${C.line}`, background: C.bg, boxShadow: '0 2px 6px rgba(0,0,0,0.04)', transition: 'box-shadow 0.2s' }}>
              <div style={{ display: 'flex', alignItems: 'center', gap: 8, marginBottom: 6 }}>
                <span style={{ fontFamily: MONO, fontSize: 9, padding: '2px 8px', borderRadius: 4, background: 'rgba(0,0,0,0.05)', color: r.color }}>{r.tag}</span>
              </div>
              <div style={{ fontFamily: MONO, fontSize: 11.5, color: C.navy, marginBottom: 4 }}>{r.label}</div>
              <div style={{ fontFamily: MONO, fontSize: 9.5, color: C.text4, lineHeight: 1.4 }}>{r.path}</div>
            </div>
          ))}
        </div>

      </div>
    </div>
  );
}
