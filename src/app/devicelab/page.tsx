'use client';

import { Fragment, useEffect, useMemo, useRef, useState, useCallback } from 'react';

// ── Palette ───────────────────────────────────────────────────────────────────
const C = {
  bg: '#FFFFFF', bg2: '#F5F5F7', bg3: '#E8E8ED',
  line: 'rgba(0,0,0,0.07)', lineM: 'rgba(0,0,0,0.12)',
  text: '#1D1D1F', text2: '#3A3A3C', text3: '#6E6E73', text4: '#AEAEB2',
  navy: '#0A2540', blue: '#0071E3', amber: '#B45309', violet: '#5B21B6',
  green: '#22C55E', red: '#EF4444', cyan: '#06B6D4',
} as const;

const MONO  = 'var(--font-jetbrains-mono,monospace)';
const SERIF = 'var(--font-newsreader,Georgia,serif)';

// ── Boot sequence data ────────────────────────────────────────────────────────
const BOOT_STEPS = [
  { ms: 0,    tier: 'device' as const, label: 'ROM Bootstrap',          line: '[    0.000] TI AM62x ROM — loading tiboot3.bin from hs-fs/' },
  { ms: 220,  tier: 'device' as const, label: 'tiboot3',                line: '[    0.220] tiboot3: HS-FS verified → TIFS binary transfer OK' },
  { ms: 310,  tier: 'device' as const, label: 'TIFS M4 core',           line: '[    0.310] m4_0: TIFS_aarch64_am62xx — secure context established' },
  { ms: 480,  tier: 'device' as const, label: 'A53 SPL',                line: '[    0.480] SPL: DDR4 2133 MT/s · 2048 MiB @ 0x80000000 · eMMC OK' },
  { ms: 1200, tier: 'device' as const, label: 'U-Boot',                 line: '[    1.200] U-Boot 2023.04 (ti-processor-sdk-11) · eMMC/TFTP ready' },
  { ms: 3800, tier: 'device' as const, label: 'Linux 6.1-rt',           line: '[    3.800] Linux 6.1.46-rt13 #1 SMP PREEMPT_RT booted on AM62x' },
  { ms: 5100, tier: 'device' as const, label: 'systemd services',       line: '[    5.100] systemd: 34 units started · ambient-radar.service waiting' },
  { ms: 6200, tier: 'app'    as const, label: 'ambientapp init',        line: '[    6.200] ambientapp: IWR6843AOP detected on /dev/ttyUSB0 @ 115200' },
  { ms: 6800, tier: 'app'    as const, label: 'Radar config push',      line: '[    6.800] ambientapp: pushing profile.cfg (76 cmds) via UART CTRL' },
  { ms: 7100, tier: 'app'    as const, label: 'MQTT connect',           line: '[    7.100] ambientapp: → iot.us-east-1.amazonaws.com:8883 TLS 1.3' },
  { ms: 7800, tier: 'cloud'  as const, label: 'Cloud handshake',        line: '[    7.800] IoT Core: cert 9a7f… · policy ambient-device-policy ✓' },
  { ms: 8300, tier: 'cloud'  as const, label: 'First frame published',  line: '[    8.300] PUBLISH ambient/DEV-MOH-301-A/frames · frame_0 @ 1fps ✓' },
] as const;

// ── Repo definitions ──────────────────────────────────────────────────────────
const REPOS = [
  {
    key: 'ambientfirm', label: 'ambientfirm', sub: 'Hardware & Firmware',
    color: '#06B6D4', rgb: '6,182,212', tag: 'FIRMWARE', status: 'active', href: '/firmware',
    items: [
      { k: 'Platform',  v: 'AM62x SK-LP · IWR6843AOP · OSD62x-PM PCB' },
      { k: 'SDK',       v: 'TI Processor SDK 11 · Yocto Kirkstone' },
      { k: 'Boot',      v: 'tiboot3 (hs-fs) → A53 SPL → U-Boot → eMMC' },
      { k: 'Toolchain', v: 'bitbake tisdk-default-image + RT patches' },
      { k: 'Dev loop',  v: 'xz|dd flash confirmed · TFTP dev transfer' },
    ],
  },
  {
    key: 'ambientapp', label: 'ambientapp', sub: 'Application Layer',
    color: '#0071E3', rgb: '0,113,227', tag: 'APP', status: 'active', href: null,
    items: [
      { k: 'Runtime',   v: 'Python 3.11 · systemd ambient-radar.service' },
      { k: 'Transport', v: 'UART CTRL + DATA ports · /dev/ttyUSB0–1' },
      { k: 'Package',   v: 'mqtt/ · AWS IoT Core SDK v2' },
      { k: 'Protocol',  v: 'MQTT 3.1.1 · TLS 1.3 · port 8883 mTLS' },
      { k: 'Updated',   v: 'mqtt/ package added 2026-05-22' },
    ],
  },
  {
    key: 'ambientcloud', label: 'ambientcloud', sub: 'Cloud Infrastructure',
    color: '#8B5CF6', rgb: '139,92,246', tag: 'CLOUD', status: 'live', href: '/cloud',
    items: [
      { k: 'Account',  v: '741448953538 · us-east-1' },
      { k: 'CDK',      v: '13 stacks live · Ambient-dev-Iot pending' },
      { k: 'Pipeline', v: 'IoT Core → SNS → Lambda → S3 → Athena' },
      { k: 'Ella AI',  v: 'ellamemory.com · Claude on Bedrock narratives' },
      { k: 'API',      v: 'kfdi49uke9.execute-api.us-east-1.amazonaws.com' },
    ],
  },
] as const;

// ── Device fleet ──────────────────────────────────────────────────────────────
const ROOMS = Array.from({ length: 12 }, (_, i) => ({
  room: `${301 + i}`,
  subject: `MOCAREV-${String(i + 1).padStart(4, '0')}`,
}));

const ZONES = [
  { s: 'A', label: 'Living Room', color: '#0071E3', rgb: '0,113,227' },
  { s: 'B', label: 'Bathroom',    color: '#B45309', rgb: '180,83,9'  },
  { s: 'C', label: 'Entry',       color: '#8B5CF6', rgb: '139,92,246' },
] as const;

// ── Pipeline stages ───────────────────────────────────────────────────────────
const PIPELINE = [
  { key: 'device',   label: 'Device',      sub: 'AM62x + IWR6843' },
  { key: 'mqtt',     label: 'MQTT',        sub: 'IoT Core :8883'  },
  { key: 'iotcore',  label: 'IoT Core',    sub: 'Rule engine'     },
  { key: 'lambda',   label: 'Lambda',      sub: 'frame-ingest'    },
  { key: 's3',       label: 'S3',          sub: 'raw/ Parquet'    },
  { key: 'athena',   label: 'Athena',      sub: 'v_ambient_*'     },
  { key: 'ella',     label: 'ellamemory',  sub: 'Dashboard'       },
] as const;

// ── CDK stacks ────────────────────────────────────────────────────────────────
const CDK_STACKS = [
  { name: 'Ambient-dev-Vpc',         status: 'live'    as const, purpose: 'VPC · subnets · NAT gateways · security groups',                   updated: '2026-05-19' },
  { name: 'Ambient-dev-Kms',         status: 'live'    as const, purpose: 'KMS keys — S3, DynamoDB, CloudTrail encryption at rest',             updated: '2026-05-19' },
  { name: 'Ambient-dev-Iam',         status: 'live'    as const, purpose: 'IAM roles · Lambda execution · device trust policies',               updated: '2026-05-19' },
  { name: 'Ambient-dev-S3',          status: 'live'    as const, purpose: 'S3 buckets — raw/ golden/ processed/ · versioning + lifecycle',      updated: '2026-05-20' },
  { name: 'Ambient-dev-DynamoDB',    status: 'live'    as const, purpose: 'DynamoDB — device registry · Ella narratives · alert state',         updated: '2026-05-20' },
  { name: 'Ambient-dev-Lambda',      status: 'live'    as const, purpose: 'Lambda — frame-ingest · golden-combine · Ella AI narrator',          updated: '2026-05-21' },
  { name: 'Ambient-dev-Athena',      status: 'live'    as const, purpose: 'Athena workgroup · v_ambient_activity_index · v_zone_activity',      updated: '2026-05-21' },
  { name: 'Ambient-dev-Cognito',     status: 'live'    as const, purpose: 'Cognito — nurse + admin user pools · JWT auth',                      updated: '2026-05-18' },
  { name: 'Ambient-dev-ApiGateway',  status: 'live'    as const, purpose: 'REST API — nurse endpoints · Ella proxy · kfdi49uke9',               updated: '2026-05-18' },
  { name: 'Ambient-dev-Bedrock',     status: 'live'    as const, purpose: 'Bedrock access — Claude Sonnet · Ella narrative generation',         updated: '2026-05-17' },
  { name: 'Ambient-dev-Sns',         status: 'live'    as const, purpose: 'SNS — fall alerts · nurse push notifications · Google Chat',         updated: '2026-05-22' },
  { name: 'Ambient-dev-Monitoring',  status: 'live'    as const, purpose: 'CloudWatch · GuardDuty · Security Hub · Config · Access Analyzer',   updated: '2026-05-19' },
  { name: 'Ambient-dev-EventBridge', status: 'live'    as const, purpose: 'EventBridge — Security Hub → Lambda → Google Chat pipeline',        updated: '2026-05-15' },
  { name: 'Ambient-dev-Iot',         status: 'pending' as const, purpose: 'IoT Core · thing registry · device certs · topic rules',            updated: null },
] as const;

// ── Provisioning checklist ────────────────────────────────────────────────────
const PROVISION_ITEMS = [
  { key: 'serials',    label: 'PCB serial numbers received',     sub: '36 boards · EVT-0.1 batch from EI Microcircuits',       blocked: true  },
  { key: 'devids',     label: 'Device IDs assigned',             sub: 'DEV-MOH-{301–312}-{A|B|C} format · 36 total',           blocked: false },
  { key: 'iotstack',   label: 'Ambient-dev-Iot CDK deployed',    sub: 'cdk deploy Ambient-dev-Iot --profile pilot',             blocked: false },
  { key: 'certs',      label: 'X.509 certs generated',           sub: 'Per-device cert + private key via AWS IoT CA · 36 pairs',blocked: false },
  { key: 'iotthings',  label: 'Things registered in IoT Core',   sub: 'aws iot create-thing --thing-name DEV-MOH-{…} × 36',   blocked: false },
  { key: 'policy',     label: 'ambient-device-policy attached',  sub: 'Publish + subscribe · topic filter ambient/{id}/*',      blocked: false },
  { key: 'envvars',    label: 'Env vars flashed to device',       sub: 'IOT_ENDPOINT · CERT_PATH · KEY_PATH · THING_NAME × 36', blocked: false },
  { key: 'firstframe', label: 'First frame received per device',  sub: 'Verified via Athena golden_frames partition query',      blocked: false },
] as const;

// ── Section nav ───────────────────────────────────────────────────────────────
const SECTIONS = [
  { id: 's00', num: '00', title: 'Stack'      },
  { id: 's01', num: '01', title: 'Boot'       },
  { id: 's02', num: '02', title: 'Fleet'      },
  { id: 's03', num: '03', title: 'Provision'  },
  { id: 's04', num: '04', title: 'CDK'        },
  { id: 's05', num: '05', title: 'Pipeline'   },
  { id: 's06', num: '06', title: 'MQTT'       },
  { id: 's07', num: '07', title: 'Commands'   },
  { id: 's08', num: '08', title: 'Frame Test' },
  { id: 's09', num: '09', title: 'Health'     },
  { id: 's10', num: '10', title: 'Heatmap'    },
  { id: 's11', num: '11', title: 'CDK Deploy' },
  { id: 's12', num: '12', title: 'Radar'      },
  { id: 's13', num: '13', title: 'Alerts'     },
  { id: 's14', num: '14', title: 'Device Log' },
  { id: 's15', num: '15', title: 'Batch Prov' },
  { id: 's16', num: '16', title: 'Athena'     },
  { id: 's17', num: '17', title: 'OTA Update' },
  { id: 's18', num: '18', title: 'Incident'   },
  { id: 's19', num: '19', title: 'Topology'   },
  { id: 's20', num: '20', title: 'CFAR'       },
  { id: 's21', num: '21', title: 'Shadow'     },
  { id: 's22', num: '22', title: 'Certs'      },
  { id: 's23', num: '23', title: 'Cal Wizard' },
  { id: 's24', num: '24', title: 'Algo Perf'  },
  { id: 's25', num: '25', title: 'Power'      },
  { id: 's26', num: '26', title: 'CloudWatch' },
  { id: 's27', num: '27', title: 'DTLS'       },
  { id: 's28', num: '28', title: 'S3 Frames'  },
  { id: 's29', num: '29', title: 'Multi-Tenant'},
  { id: 's30', num: '30', title: 'Mem/Flash'  },
] as const;

// ── Command console types + data ──────────────────────────────────────────────
interface CmdParam { k: string; type: 'select'; opts: string[]; dflt: string; }
interface CmdDef   { key: string; label: string; dangerous: boolean; desc: string; ackMs: number; params: CmdParam[]; }
interface CmdAck   { deviceId: string; latencyMs: number; data: string; }
interface CmdEntry { id: string; ts: string; deviceIds: string[]; cmd: string; params: Record<string,string>; status: 'sending'|'simulated'|'timeout'; acks: CmdAck[]; }

const CMD_DEFS: CmdDef[] = [
  { key: 'PING',        label: 'Ping',         dangerous: false, desc: 'Round-trip latency check — expects PONG ack',              ackMs: 80,   params: [] },
  { key: 'SET_FPS',     label: 'Set FPS',       dangerous: false, desc: 'Change IWR6843AOP radar frame rate via UART reconfigure',  ackMs: 900,  params: [{ k: 'fps', type: 'select', opts: ['1','2','5','10'], dflt: '1' }] },
  { key: 'PUSH_CONFIG', label: 'Push Config',   dangerous: false, desc: 'Push profile.cfg to device via UART CTRL port (76 cmds)', ackMs: 1600, params: [{ k: 'profile', type: 'select', opts: ['default','high_sensitivity','power_save'], dflt: 'default' }] },
  { key: 'DIAGNOSTICS', label: 'Diagnostics',   dangerous: false, desc: 'Full system diagnostic — sensor + MQTT + uptime report',  ackMs: 2100, params: [] },
  { key: 'RESTART',     label: 'Restart',       dangerous: true,  desc: 'Restart ambient-radar.service — device briefly offline',  ackMs: 400,  params: [] },
];

// ── Frame tester types + data ─────────────────────────────────────────────────
interface TraceEntry  { key: string; label: string; sub: string; status: 'idle'|'running'|'complete'; latencyMs?: number; }
interface FrameConfig { subject: string; zone: string; occupancy: number; activity: number; posture: string; }

const TRACE_HOPS = [
  { key: 'compose', label: 'Compose Frame', sub: 'Build test payload',        ms: 200  },
  { key: 'publish', label: 'MQTT Publish',  sub: 'Send to IoT Core :8883',    ms: 55   },
  { key: 'iotcore', label: 'IoT Core',      sub: 'Rule engine evaluation',     ms: 14   },
  { key: 'lambda',  label: 'Lambda Ingest', sub: 'frame-ingest processing',    ms: 142  },
  { key: 's3',      label: 'S3 Put',        sub: 'raw/ Parquet write',         ms: 38   },
  { key: 'athena',  label: 'Athena',        sub: 'Partition + query verify',   ms: 4200 },
  { key: 'verify',  label: 'Verify',        sub: 'golden_frames confirmed',    ms: 1800 },
] as const;

// ── Health monitor types ──────────────────────────────────────────────────────
interface DeviceHealth {
  fps: number; mqttState: 'connected'|'disconnected';
  uptimeS: number; errorCount: number; lastSeen: string;
  desiredFps: number; reportedFps: number; configVersion: string;
}

type StageStatus = 'idle' | 'pending' | 'running' | 'complete' | 'error';
type DeviceState = 'unprovisioned' | 'booting' | 'online' | 'offline';

// ── Helpers ───────────────────────────────────────────────────────────────────
function hexToRgbStr(hex: string): string {
  const r = /^#?([a-f\d]{2})([a-f\d]{2})([a-f\d]{2})$/i.exec(hex);
  return r ? `${parseInt(r[1],16)},${parseInt(r[2],16)},${parseInt(r[3],16)}` : '255,255,255';
}

function roundRect(ctx: CanvasRenderingContext2D, x: number, y: number, w: number, h: number, r: number) {
  const clr = Math.min(r, w / 2, h / 2);
  ctx.beginPath();
  ctx.moveTo(x + clr, y);
  ctx.lineTo(x + w - clr, y);
  ctx.arcTo(x + w, y, x + w, y + clr, clr);
  ctx.lineTo(x + w, y + h - clr);
  ctx.arcTo(x + w, y + h, x + w - clr, y + h, clr);
  ctx.lineTo(x + clr, y + h);
  ctx.arcTo(x, y + h, x, y + h - clr, clr);
  ctx.lineTo(x, y + clr);
  ctx.arcTo(x, y, x + clr, y, clr);
  ctx.closePath();
}

// ── SectionHead ───────────────────────────────────────────────────────────────
function SectionHead({ num, title, sub, id }: { num: string; title: string; sub: string; id?: string }) {
  return (
    <div id={id} style={{ marginBottom: 32, scrollMarginTop: 100 }}>
      <div style={{ fontFamily: MONO, fontSize: 10.5, fontWeight: 500, letterSpacing: '0.14em', textTransform: 'uppercase', color: C.text4, marginBottom: 10 }}>{num}</div>
      <h2 style={{ fontFamily: SERIF, fontWeight: 300, fontSize: 'clamp(30px,4vw,44px)', letterSpacing: '-0.02em', color: C.navy, margin: '0 0 8px', lineHeight: 1.1 }}>{title}</h2>
      <div style={{ fontFamily: MONO, fontSize: 11, color: C.text3, letterSpacing: '0.06em' }}>{sub}</div>
    </div>
  );
}

// ── CopyButton ────────────────────────────────────────────────────────────────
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
      cursor: 'pointer', transition: 'all 0.18s', letterSpacing: '0.04em', textTransform: 'uppercase',
    }}>
      {copied ? 'Copied' : 'Copy'}
    </button>
  );
}

// ── Architecture Canvas ───────────────────────────────────────────────────────
// Dark 3-tier diagram: Device → App → Cloud with animated data packets
//
// Canvas layout (W=780, H=440):
//   Cloud y=35   App y=180   Device y=315
// Packets travel bottom→top following bezier paths.

interface CanvasNode { x: number; y: number; w: number; h: number; label: string; sub: string; color: string; }
interface CanvasConn { x0: number; y0: number; x1: number; y1: number; color: string; tier: 'device-to-app' | 'app-to-cloud'; }

const W_BASE = 780;
const H_BASE = 440;

function buildLayout() {
  const n = (x: number, y: number, w: number, h: number, label: string, sub: string, color: string): CanvasNode => ({ x, y, w, h, label, sub, color });
  const nodes = {
    am62:     n(85,  315, 150, 52, 'AM62x',      'Linux 6.1-rt',  '#06B6D4'),
    iwr:      n(520, 315, 170, 52, 'IWR6843AOP', 'mmWave 60GHz',  '#06B6D4'),
    app:      n(275, 180, 200, 52, 'ambientapp',  'MQTT client',   '#3B82F6'),
    iotcore:  n(25,  35,  130, 44, 'IoT Core',   'Rule engine',   '#8B5CF6'),
    lambda:   n(182, 35,  110, 44, 'Lambda',     'frame-ingest',  '#8B5CF6'),
    s3:       n(320, 35,  85,  44, 'S3',         'raw/Parquet',   '#8B5CF6'),
    athena:   n(432, 35,  110, 44, 'Athena',     'v_ambient_*',   '#8B5CF6'),
    ella:     n(572, 35,  140, 44, 'ellamemory', 'Dashboard',     '#8B5CF6'),
  };
  const cx = (nd: CanvasNode) => nd.x + nd.w / 2;
  const conns: CanvasConn[] = [
    // Device → App (from top of device node to bottom of app node)
    { x0: cx(nodes.am62), y0: nodes.am62.y, x1: cx(nodes.app), y1: nodes.app.y + nodes.app.h, color: '#06B6D4', tier: 'device-to-app' },
    { x0: cx(nodes.iwr),  y0: nodes.iwr.y,  x1: cx(nodes.app), y1: nodes.app.y + nodes.app.h, color: '#06B6D4', tier: 'device-to-app' },
    // App → Cloud (from top of app node to bottom of cloud nodes)
    { x0: cx(nodes.app), y0: nodes.app.y, x1: cx(nodes.iotcore), y1: nodes.iotcore.y + nodes.iotcore.h, color: '#3B82F6', tier: 'app-to-cloud' },
    { x0: cx(nodes.app), y0: nodes.app.y, x1: cx(nodes.lambda),  y1: nodes.lambda.y  + nodes.lambda.h,  color: '#3B82F6', tier: 'app-to-cloud' },
    { x0: cx(nodes.app), y0: nodes.app.y, x1: cx(nodes.s3),      y1: nodes.s3.y      + nodes.s3.h,      color: '#3B82F6', tier: 'app-to-cloud' },
    { x0: cx(nodes.app), y0: nodes.app.y, x1: cx(nodes.athena),  y1: nodes.athena.y  + nodes.athena.h,  color: '#3B82F6', tier: 'app-to-cloud' },
    { x0: cx(nodes.app), y0: nodes.app.y, x1: cx(nodes.ella),    y1: nodes.ella.y    + nodes.ella.h,    color: '#3B82F6', tier: 'app-to-cloud' },
  ];
  return { nodes, conns };
}

const LAYOUT = buildLayout();

function ArchCanvas({ bootStep }: { bootStep: number }) {
  const canvasRef = useRef<HTMLCanvasElement>(null);
  const bsRef     = useRef(bootStep);
  const pktsRef   = useRef(LAYOUT.conns.map((_, i) => ({ t: i * 0.14 % 1, speed: 0.0038 + i * 0.0006 })));
  const rafRef    = useRef(0);

  useEffect(() => { bsRef.current = bootStep; }, [bootStep]);

  useEffect(() => {
    const canvas = canvasRef.current;
    if (!canvas) return;

    const draw = () => {
      const rect = canvas.getBoundingClientRect();
      canvas.width  = rect.width  * window.devicePixelRatio;
      canvas.height = rect.height * window.devicePixelRatio;
      const W = canvas.width;
      const H = canvas.height;
      const sx = W / W_BASE;
      const sy = H / H_BASE;
      const bs = bsRef.current;

      const ctx = canvas.getContext('2d')!;
      ctx.scale(sx, sy);

      ctx.fillStyle = '#07101f';
      ctx.fillRect(0, 0, W_BASE, H_BASE);

      // Tier labels
      const tierLabel = (label: string, y: number, color: string) => {
        ctx.save();
        ctx.font = `500 9px monospace`;
        ctx.fillStyle = color;
        ctx.globalAlpha = 0.45;
        ctx.fillText(label.toUpperCase(), 12, y);
        ctx.restore();
      };
      tierLabel('Cloud Layer',       24, '#8B5CF6');
      tierLabel('Application Layer', 170, '#3B82F6');
      tierLabel('Device Layer',      305, '#06B6D4');

      // Tier separators
      [150, 285].forEach(yPos => {
        ctx.save();
        ctx.strokeStyle = 'rgba(255,255,255,0.05)';
        ctx.lineWidth = 1;
        ctx.setLineDash([3, 8]);
        ctx.beginPath();
        ctx.moveTo(0, yPos);
        ctx.lineTo(W_BASE, yPos);
        ctx.stroke();
        ctx.restore();
      });

      // Helper: cubic bezier point
      const bPt = (t: number, p0: number, c0: number, c1: number, p1: number) => {
        const u = 1 - t;
        return u*u*u*p0 + 3*u*u*t*c0 + 3*u*t*t*c1 + t*t*t*p1;
      };

      // Draw connections
      LAYOUT.conns.forEach((conn, i) => {
        const { x0, y0, x1, y1, color, tier } = conn;
        const active = tier === 'device-to-app' ? bs >= 0 : bs >= 7;
        // Bezier control points: packets travel upward (y decreases)
        const cp0x = x0, cp0y = y0 - 40;
        const cp1x = x1, cp1y = y1 + 40;

        ctx.save();
        ctx.beginPath();
        ctx.moveTo(x0, y0);
        ctx.bezierCurveTo(cp0x, cp0y, cp1x, cp1y, x1, y1);
        ctx.strokeStyle = active ? color : 'rgba(255,255,255,0.07)';
        ctx.lineWidth = active ? 1.2 : 0.8;
        ctx.globalAlpha = active ? 0.28 : 0.1;
        ctx.setLineDash(active ? [] : [3, 6]);
        ctx.stroke();
        ctx.restore();

        // Animated packet
        if (active) {
          const pk = pktsRef.current[i];
          pk.t = (pk.t + pk.speed) % 1;
          const px = bPt(pk.t, x0, cp0x, cp1x, x1);
          const py = bPt(pk.t, y0, cp0y, cp1y, y1);
          ctx.save();
          ctx.shadowColor = color;
          ctx.shadowBlur = 8;
          ctx.fillStyle = color;
          ctx.globalAlpha = 0.9;
          ctx.beginPath();
          ctx.arc(px, py, 3, 0, Math.PI * 2);
          ctx.fill();
          // Trail dot
          const pt2 = Math.max(0, pk.t - 0.05);
          const px2 = bPt(pt2, x0, cp0x, cp1x, x1);
          const py2 = bPt(pt2, y0, cp0y, cp1y, y1);
          ctx.globalAlpha = 0.35;
          ctx.shadowBlur = 4;
          ctx.beginPath();
          ctx.arc(px2, py2, 2, 0, Math.PI * 2);
          ctx.fill();
          ctx.restore();
        }
      });

      // Draw nodes
      const deviceActive = bs >= 0;
      const appActive    = bs >= 7;
      const cloudActive  = bs >= 10;

      const drawNode = (nd: CanvasNode, active: boolean) => {
        const { x, y, w, h, label, sub, color } = nd;
        const r = 7;
        ctx.save();
        if (active) {
          ctx.shadowColor = color;
          ctx.shadowBlur = 16;
        }
        ctx.fillStyle = active ? `rgba(${hexToRgbStr(color)},0.14)` : 'rgba(255,255,255,0.04)';
        roundRect(ctx, x, y, w, h, r);
        ctx.fill();
        ctx.shadowBlur = 0;
        ctx.strokeStyle = active ? color : 'rgba(255,255,255,0.12)';
        ctx.lineWidth = active ? 1.5 : 0.8;
        ctx.globalAlpha = active ? 0.85 : 0.35;
        roundRect(ctx, x, y, w, h, r);
        ctx.stroke();
        ctx.restore();
        // Text
        ctx.save();
        ctx.textAlign = 'center';
        ctx.textBaseline = 'alphabetic';
        ctx.font = `600 10.5px monospace`;
        ctx.fillStyle = active ? color : 'rgba(255,255,255,0.28)';
        ctx.fillText(label, x + w / 2, y + h * 0.45);
        ctx.font = `8px monospace`;
        ctx.fillStyle = active ? `rgba(${hexToRgbStr(color)},0.65)` : 'rgba(255,255,255,0.2)';
        ctx.fillText(sub, x + w / 2, y + h * 0.73);
        ctx.restore();
      };

      const { am62, iwr, app, iotcore, lambda, s3, athena, ella } = LAYOUT.nodes;
      drawNode(am62,    deviceActive);
      drawNode(iwr,     deviceActive);
      drawNode(app,     appActive);
      drawNode(iotcore, cloudActive);
      drawNode(lambda,  cloudActive);
      drawNode(s3,      cloudActive);
      drawNode(athena,  cloudActive);
      drawNode(ella,    cloudActive);

      ctx.setTransform(1, 0, 0, 1, 0, 0);
      rafRef.current = requestAnimationFrame(draw);
    };

    rafRef.current = requestAnimationFrame(draw);
    const ro = new ResizeObserver(() => {});
    if (canvas.parentElement) ro.observe(canvas.parentElement);
    return () => { cancelAnimationFrame(rafRef.current); ro.disconnect(); };
  }, []);

  return (
    <canvas
      ref={canvasRef}
      style={{ width: '100%', height: '100%', display: 'block' }}
    />
  );
}

// ── Boot Terminal ─────────────────────────────────────────────────────────────
function BootTerminal({
  activeStep, lines, onReset,
}: { activeStep: number; lines: string[]; onReset: () => void }) {
  const endRef = useRef<HTMLDivElement>(null);
  useEffect(() => { endRef.current?.scrollIntoView({ behavior: 'smooth' }); }, [lines]);

  const done = activeStep >= BOOT_STEPS.length;

  return (
    <div style={{ borderRadius: 14, overflow: 'hidden', border: `1px solid ${C.lineM}` }}>
      <div style={{ display: 'flex', alignItems: 'center', gap: 7, padding: '10px 16px', background: '#1A1E26', borderBottom: '1px solid rgba(255,255,255,0.07)' }}>
        <span style={{ width: 10, height: 10, borderRadius: '50%', background: '#FF5F57', display: 'inline-block' }} />
        <span style={{ width: 10, height: 10, borderRadius: '50%', background: '#FFBD2E', display: 'inline-block' }} />
        <span style={{ width: 10, height: 10, borderRadius: '50%', background: done ? '#27C93F' : '#888', display: 'inline-block' }} />
        <span style={{ fontFamily: MONO, fontSize: 10, color: 'rgba(255,255,255,0.35)', marginLeft: 8 }}>
          DEV-MOH-301-A — serial console
        </span>
        <div style={{ marginLeft: 'auto', display: 'flex', gap: 8 }}>
          {lines.length > 0 && <CopyButton text={lines.join('\n')} />}
          {activeStep > 0 && (
            <button onClick={onReset} style={{
              fontFamily: MONO, fontSize: 10, padding: '4px 10px', borderRadius: 4,
              border: '1px solid rgba(255,255,255,0.13)', background: 'rgba(255,255,255,0.06)',
              color: 'rgba(255,255,255,0.5)', cursor: 'pointer',
            }}>Reset</button>
          )}
        </div>
      </div>
      <div style={{
        background: '#0C1117', padding: '16px 20px', minHeight: 280, maxHeight: 340,
        overflowY: 'auto', fontFamily: MONO, fontSize: 12, lineHeight: 1.85,
      }}>
        {lines.length === 0 ? (
          <div style={{ color: 'rgba(255,255,255,0.2)' }}>
            <span style={{ color: '#3DCC91' }}>$ </span>
            <span style={{ color: '#3B82F6' }}>Simulate Boot</span>
            <span> to watch the system start — ROM to cloud in 8.3s</span>
          </div>
        ) : (
          lines.map((line, i) => {
            const step = BOOT_STEPS[i];
            const color = !step ? '#ABB2BF'
              : step.tier === 'device' ? '#22D3EE'
              : step.tier === 'app'    ? '#60A5FA'
              :                          '#A78BFA';
            return (
              <div key={i} style={{ color }}>
                <span style={{ opacity: 0.45 }}>{line.slice(0, 17)}</span>
                <span>{line.slice(17)}</span>
              </div>
            );
          })
        )}
        {activeStep > 0 && !done && (
          <div style={{ color: 'rgba(255,255,255,0.3)', display: 'flex', alignItems: 'center', gap: 8, marginTop: 2 }}>
            <span style={{
              display: 'inline-block', width: 7, height: 7, borderRadius: '50%',
              background: '#3B82F6', animation: 'dlpulse 1s ease-in-out infinite',
            }} />
            <span>booting…</span>
          </div>
        )}
        {done && (
          <div style={{ color: '#22C55E', marginTop: 4 }}>
            <span style={{ opacity: 0.45 }}>{'[    8.301] '}</span>
            All systems nominal — publishing at 1fps to IoT Core.
          </div>
        )}
        <div ref={endRef} />
      </div>
    </div>
  );
}

// ── Repo Card ─────────────────────────────────────────────────────────────────
function RepoCard({ repo }: { repo: typeof REPOS[number] }) {
  return (
    <div className="hcard" style={{
      background: C.bg, border: `1px solid ${C.line}`, borderRadius: 16,
      padding: '24px 26px', boxShadow: '0 2px 12px rgba(0,0,0,0.04)', flex: 1, minWidth: 0,
    }}>
      <div style={{ display: 'flex', alignItems: 'flex-start', justifyContent: 'space-between', marginBottom: 18 }}>
        <div>
          <div style={{ display: 'flex', alignItems: 'center', gap: 8, marginBottom: 5 }}>
            <span style={{ fontFamily: MONO, fontSize: 13, color: repo.color, fontWeight: 600 }}>{repo.label}</span>
            <span style={{
              fontFamily: MONO, fontSize: 8.5, padding: '2px 8px', borderRadius: 4,
              background: `rgba(${repo.rgb},0.12)`, color: repo.color,
              border: `1px solid rgba(${repo.rgb},0.3)`, letterSpacing: '0.08em',
            }}>{repo.tag}</span>
          </div>
          <div style={{ fontFamily: MONO, fontSize: 10.5, color: C.text4, letterSpacing: '0.06em' }}>{repo.sub}</div>
        </div>
        <div style={{ display: 'flex', alignItems: 'center', gap: 5 }}>
          <span style={{
            width: 6, height: 6, borderRadius: '50%',
            background: repo.status === 'live' ? C.green : repo.color,
            display: 'inline-block',
          }} />
          <span style={{
            fontFamily: MONO, fontSize: 9, textTransform: 'uppercase', letterSpacing: '0.06em',
            color: repo.status === 'live' ? C.green : repo.color,
          }}>{repo.status}</span>
        </div>
      </div>
      <div style={{ display: 'flex', flexDirection: 'column', gap: 9, marginBottom: 20 }}>
        {repo.items.map(item => (
          <div key={item.k} style={{ display: 'flex', gap: 12, alignItems: 'baseline' }}>
            <span style={{
              fontFamily: MONO, fontSize: 9.5, color: C.text4,
              minWidth: 76, letterSpacing: '0.04em', textTransform: 'uppercase', flexShrink: 0,
            }}>{item.k}</span>
            <span style={{ fontFamily: MONO, fontSize: 10.5, color: C.text2, lineHeight: 1.5 }}>{item.v}</span>
          </div>
        ))}
      </div>
      {repo.href && (
        <a href={repo.href} style={{
          display: 'inline-flex', alignItems: 'center', gap: 5,
          fontFamily: MONO, fontSize: 10, color: repo.color, textDecoration: 'none',
          padding: '5px 12px', borderRadius: 7,
          background: `rgba(${repo.rgb},0.07)`, border: `1px solid rgba(${repo.rgb},0.22)`,
          transition: 'all 0.15s',
        }}>View runbook →</a>
      )}
    </div>
  );
}

// ── Device Grid ───────────────────────────────────────────────────────────────
const STATE_STYLE: Record<DeviceState, { bg: string; border: string; dot: string; label: string }> = {
  unprovisioned: { bg: C.bg2,                       border: C.line,                    dot: C.text4, label: 'unprovisioned' },
  booting:       { bg: 'rgba(0,113,227,0.06)',       border: C.blue,                    dot: C.blue,  label: 'booting…'     },
  online:        { bg: 'rgba(34,197,94,0.07)',       border: 'rgba(34,197,94,0.35)',    dot: C.green, label: 'online'       },
  offline:       { bg: 'rgba(239,68,68,0.06)',       border: C.red,                     dot: C.red,   label: 'offline'      },
};

function DeviceGrid({ states }: { states: Record<string, DeviceState> }) {
  return (
    <div style={{ display: 'grid', gridTemplateColumns: 'repeat(4, 1fr)', gap: 12 }}>
      {ROOMS.map(rm => (
        <div key={rm.room} className="hcard" style={{
          background: C.bg, border: `1px solid ${C.line}`, borderRadius: 14,
          padding: '16px 18px', boxShadow: '0 2px 8px rgba(0,0,0,0.04)',
        }}>
          <div style={{ display: 'flex', alignItems: 'flex-start', justifyContent: 'space-between', marginBottom: 10 }}>
            <div>
              <div style={{ fontFamily: MONO, fontSize: 20, color: C.navy, fontWeight: 700, lineHeight: 1 }}>{rm.room}</div>
              <div style={{ fontFamily: MONO, fontSize: 8.5, color: C.text4, marginTop: 3 }}>{rm.subject}</div>
            </div>
            <div style={{ display: 'flex', gap: 4 }}>
              {ZONES.map(z => {
                const key  = `${rm.room}-${z.s}`;
                const st   = STATE_STYLE[states[key] ?? 'unprovisioned'];
                return (
                  <div key={z.s} style={{
                    width: 26, height: 26, borderRadius: 6, display: 'flex',
                    alignItems: 'center', justifyContent: 'center',
                    background: st.bg, border: `1px solid ${st.border}`,
                    transition: 'all 0.4s',
                  }}>
                    <span style={{ fontFamily: MONO, fontSize: 9, color: st.dot, fontWeight: 700 }}>{z.s}</span>
                  </div>
                );
              })}
            </div>
          </div>
          <div style={{ display: 'flex', flexDirection: 'column', gap: 4 }}>
            {ZONES.map(z => {
              const key   = `${rm.room}-${z.s}`;
              const state = states[key] ?? 'unprovisioned';
              const st    = STATE_STYLE[state];
              return (
                <div key={z.s} style={{ display: 'flex', alignItems: 'center', gap: 6 }}>
                  <span style={{ fontFamily: MONO, fontSize: 8.5, color: z.color, minWidth: 10 }}>{z.s}</span>
                  <span style={{ fontFamily: MONO, fontSize: 8.5, color: C.text4, flex: 1 }}>DEV-MOH-{rm.room}-{z.s}</span>
                  <span style={{ fontFamily: MONO, fontSize: 8.5, color: st.dot, transition: 'color 0.4s' }}>{st.label}</span>
                  {state === 'online' && (
                    <span style={{ fontFamily: MONO, fontSize: 8.5, color: C.text4 }}>1fps</span>
                  )}
                </div>
              );
            })}
          </div>
        </div>
      ))}
    </div>
  );
}

// ── Pipeline Board ────────────────────────────────────────────────────────────
const STAGE_COLORS: Record<StageStatus, { bg: string; border: string; text: string }> = {
  idle:     { bg: C.bg2,                    border: C.line,               text: C.text4 },
  pending:  { bg: 'rgba(180,83,9,0.06)',    border: C.amber,              text: C.amber },
  running:  { bg: 'rgba(0,113,227,0.08)',   border: C.blue,               text: C.blue  },
  complete: { bg: 'rgba(34,197,94,0.08)',   border: 'rgba(34,197,94,0.5)',text: C.green },
  error:    { bg: 'rgba(239,68,68,0.08)',   border: C.red,                text: C.red   },
};

function StageBox({ stage, status }: { stage: typeof PIPELINE[number]; status: StageStatus }) {
  const s = STAGE_COLORS[status];
  return (
    <div style={{
      flex: 1, minWidth: 0, padding: '14px 14px', borderRadius: 10,
      background: s.bg, border: `1px solid ${s.border}`, position: 'relative',
    }}>
      {status === 'running' && (
        <span style={{
          position: 'absolute', top: 10, right: 10, width: 7, height: 7,
          borderRadius: '50%', background: C.blue, animation: 'dlpulse 1.2s ease-in-out infinite',
        }} />
      )}
      {status === 'complete' && <span style={{ position: 'absolute', top: 8, right: 10, color: C.green, fontSize: 12, fontWeight: 600 }}>✓</span>}
      {status === 'error'    && <span style={{ position: 'absolute', top: 8, right: 10, color: C.red, fontSize: 12 }}>✕</span>}
      <div style={{ fontFamily: MONO, fontSize: 10.5, color: s.text, fontWeight: 600, marginBottom: 3 }}>{stage.label}</div>
      <div style={{ fontFamily: MONO, fontSize: 9, color: C.text4, marginBottom: 6 }}>{stage.sub}</div>
      <div style={{ fontFamily: MONO, fontSize: 9, textTransform: 'uppercase', letterSpacing: '0.08em', color: s.text, opacity: status === 'idle' ? 0.5 : 1 }}>{status}</div>
    </div>
  );
}

function PipelineConn({ from, to }: { from: StageStatus; to: StageStatus }) {
  const active = from === 'complete' || from === 'running';
  const color  = from === 'complete' ? C.green : from === 'running' ? C.blue : 'rgba(0,0,0,0.13)';
  const dur    = from === 'running' ? '1.2s' : '2s';
  return (
    <svg width={40} height={24} style={{ flexShrink: 0, overflow: 'visible', alignSelf: 'center' }}>
      <line x1={2} y1={12} x2={34} y2={12} stroke={color} strokeWidth={active ? 1.5 : 1} strokeDasharray={active ? '0' : '4 3'} />
      <polyline points="29,7 34,12 29,17" stroke={color} strokeWidth={1.5} fill="none" />
      {active && (
        <>
          <circle r={3} fill={color} opacity={0.9}><animateMotion dur={dur} repeatCount="indefinite" path="M2,12 L34,12" /></circle>
          <circle r={2} fill={color} opacity={0.4}><animateMotion dur={dur} begin="0.35s" repeatCount="indefinite" path="M2,12 L34,12" /></circle>
        </>
      )}
    </svg>
  );
}

// ── MQTT Message Feed ─────────────────────────────────────────────────────────
const MQTT_TOPICS = [
  'ambient/DEV-MOH-301-A/frames', 'ambient/DEV-MOH-301-B/frames',
  'ambient/DEV-MOH-302-A/frames', 'ambient/DEV-MOH-303-C/frames',
  'ambient/DEV-MOH-305-A/frames',
];
const POSTURES  = ['Seated', 'Standing', 'Standing', null, null];
const ACTS      = [4, 8, 12, 18, 24, 36, 47];

interface MqttMsg { topic: string; payload: string; ts: string; }

function randomMsg(frameNum: number): MqttMsg {
  const topic    = MQTT_TOPICS[Math.floor(Math.random() * MQTT_TOPICS.length)];
  const occ      = Math.random() > 0.25 ? 1 : 0;
  const activity = ACTS[Math.floor(Math.random() * ACTS.length)];
  const posture  = occ ? POSTURES[Math.floor(Math.random() * POSTURES.length)] : null;
  const payload  = JSON.stringify({
    frame_number: frameNum,
    captured_at: new Date().toISOString(),
    AmbientOccupancy: occ,
    AmbientActivityCounts: activity,
    AmbientPosture: posture,
  });
  return { topic, payload, ts: new Date().toLocaleTimeString([], { hour: '2-digit', minute: '2-digit', second: '2-digit' }) };
}

function MqttFeed({ active }: { active: boolean }) {
  const [msgs, setMsgs]   = useState<MqttMsg[]>([]);
  const frameRef           = useRef(0);
  const timerRef           = useRef<ReturnType<typeof setInterval> | null>(null);

  useEffect(() => {
    if (active) {
      timerRef.current = setInterval(() => {
        frameRef.current++;
        setMsgs(prev => [randomMsg(frameRef.current), ...prev].slice(0, 22));
      }, 1000);
    } else {
      if (timerRef.current) { clearInterval(timerRef.current); timerRef.current = null; }
    }
    return () => { if (timerRef.current) clearInterval(timerRef.current); };
  }, [active]);

  return (
    <div style={{ borderRadius: 14, overflow: 'hidden', border: `1px solid ${C.lineM}` }}>
      <div style={{ display: 'flex', alignItems: 'center', gap: 10, padding: '10px 16px', background: '#1A1E26', borderBottom: '1px solid rgba(255,255,255,0.07)' }}>
        <span style={{
          width: 7, height: 7, borderRadius: '50%',
          background: active ? C.green : C.text4, display: 'inline-block',
          animation: active ? 'dlpulse 1.4s ease-in-out infinite' : 'none',
        }} />
        <span style={{ fontFamily: MONO, fontSize: 10, color: 'rgba(255,255,255,0.4)' }}>MQTT · IoT Core us-east-1</span>
        <span style={{ marginLeft: 'auto', fontFamily: MONO, fontSize: 9.5, color: active ? C.green : C.text4, letterSpacing: '0.06em' }}>
          {active ? '● streaming' : '○ idle'}
        </span>
      </div>
      <div style={{
        background: '#0C1117', minHeight: 220, maxHeight: 300, overflowY: 'auto',
        padding: '12px 16px', display: 'flex', flexDirection: 'column', gap: 7,
      }}>
        {msgs.length === 0 ? (
          <div style={{ fontFamily: MONO, fontSize: 11, color: 'rgba(255,255,255,0.2)', padding: '32px 0', textAlign: 'center' }}>
            Waiting for device — boot a device to start the stream
          </div>
        ) : (
          msgs.map((m, i) => (
            <div key={i} style={{ display: 'flex', gap: 12, alignItems: 'flex-start', opacity: Math.max(0.3, 1 - i * 0.04) }}>
              <span style={{ fontFamily: MONO, fontSize: 9.5, color: 'rgba(255,255,255,0.22)', flexShrink: 0 }}>{m.ts}</span>
              <div style={{ flex: 1, minWidth: 0 }}>
                <div style={{
                  fontFamily: MONO, fontSize: 9.5, color: '#60A5FA', marginBottom: 2,
                  overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap',
                }}>{m.topic}</div>
                <div style={{
                  fontFamily: MONO, fontSize: 9, color: 'rgba(255,255,255,0.38)',
                  overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap',
                }}>{m.payload}</div>
              </div>
            </div>
          ))
        )}
      </div>
    </div>
  );
}

// ── CDK Stack Board ───────────────────────────────────────────────────────────
function CdkStackBoard() {
  const liveCount    = CDK_STACKS.filter(s => s.status === 'live').length;
  const pendingCount = CDK_STACKS.filter(s => s.status === 'pending').length;
  const sorted = [...CDK_STACKS].sort((a, b) =>
    a.status === 'pending' ? 1 : b.status === 'pending' ? -1 : 0
  );
  return (
    <div style={{ background: C.bg, border: `1px solid ${C.line}`, borderRadius: 16, overflow: 'hidden', boxShadow: '0 2px 12px rgba(0,0,0,0.04)' }}>
      <div style={{ display: 'flex', alignItems: 'center', padding: '16px 24px', borderBottom: `1px solid ${C.line}`, background: C.bg2 }}>
        <div style={{ fontFamily: MONO, fontSize: 10.5, color: C.text4, textTransform: 'uppercase', letterSpacing: '0.12em' }}>
          CDK Stacks · us-east-1 · 741448953538
        </div>
        <div style={{ marginLeft: 'auto', display: 'flex', gap: 14 }}>
          <span style={{ fontFamily: MONO, fontSize: 9.5, color: C.green }}>● {liveCount} live</span>
          <span style={{ fontFamily: MONO, fontSize: 9.5, color: C.amber }}>◎ {pendingCount} pending</span>
        </div>
      </div>
      <table style={{ width: '100%', borderCollapse: 'collapse' }}>
        <thead>
          <tr style={{ background: C.bg2, borderBottom: `1px solid ${C.line}` }}>
            {['Stack', 'Status', 'Purpose', 'Last Deployed'].map(h => (
              <th key={h} style={{
                fontFamily: MONO, fontSize: 9.5, color: C.text4, textTransform: 'uppercase',
                letterSpacing: '0.1em', padding: '10px 20px', textAlign: 'left', fontWeight: 500,
              }}>{h}</th>
            ))}
          </tr>
        </thead>
        <tbody>
          {sorted.map((stack, i) => {
            const isPending = stack.status === 'pending';
            return (
              <tr key={stack.name} style={{
                background: isPending ? 'rgba(180,83,9,0.03)' : i % 2 === 1 ? C.bg2 : C.bg,
                borderBottom: `1px solid ${C.line}`,
              }}>
                <td style={{ fontFamily: MONO, fontSize: 11, color: isPending ? C.amber : C.navy, padding: '11px 20px', fontWeight: isPending ? 600 : 400 }}>
                  {stack.name}
                </td>
                <td style={{ padding: '11px 20px' }}>
                  <span style={{
                    fontFamily: MONO, fontSize: 9, padding: '3px 9px', borderRadius: 5, letterSpacing: '0.06em',
                    background: isPending ? 'rgba(180,83,9,0.1)' : 'rgba(34,197,94,0.1)',
                    color: isPending ? C.amber : C.green,
                    border: `1px solid ${isPending ? 'rgba(180,83,9,0.25)' : 'rgba(34,197,94,0.3)'}`,
                  }}>{isPending ? 'PENDING' : 'LIVE'}</span>
                </td>
                <td style={{ fontFamily: MONO, fontSize: 10.5, color: C.text3, padding: '11px 20px' }}>{stack.purpose}</td>
                <td style={{ fontFamily: MONO, fontSize: 10.5, color: stack.updated ? C.text4 : C.amber, padding: '11px 20px', whiteSpace: 'nowrap' }}>
                  {stack.updated ?? 'not deployed'}
                </td>
              </tr>
            );
          })}
        </tbody>
      </table>
      <div style={{ padding: '13px 24px', borderTop: `1px solid ${C.line}`, background: C.bg2, fontFamily: MONO, fontSize: 10.5, color: C.text3 }}>
        <span style={{ color: C.amber }}>Ambient-dev-Iot</span>
        {' — deploy to unlock thing registry, device certs, and topic rules: '}
        <span style={{ color: C.navy }}>cdk deploy Ambient-dev-Iot --profile pilot</span>
      </div>
    </div>
  );
}

// ── Provision Checklist ───────────────────────────────────────────────────────
function ProvisionChecklist() {
  const [checked, setChecked] = useState<Record<string, boolean>>({});

  useEffect(() => {
    try {
      const saved = localStorage.getItem('dl-provision-checklist');
      if (saved) setChecked(JSON.parse(saved));
    } catch {}
  }, []);

  const toggle = (key: string, blocked: boolean) => {
    if (blocked) return;
    setChecked(prev => {
      const next = { ...prev, [key]: !prev[key] };
      try { localStorage.setItem('dl-provision-checklist', JSON.stringify(next)); } catch {}
      return next;
    });
  };

  const done  = PROVISION_ITEMS.filter(item => checked[item.key]).length;
  const total = PROVISION_ITEMS.length;

  return (
    <div style={{ background: C.bg, border: `1px solid ${C.line}`, borderRadius: 16, overflow: 'hidden', boxShadow: '0 2px 12px rgba(0,0,0,0.04)' }}>
      <div style={{ display: 'flex', alignItems: 'center', padding: '16px 24px', borderBottom: `1px solid ${C.line}`, background: C.bg2 }}>
        <div style={{ fontFamily: MONO, fontSize: 10.5, color: C.text4, textTransform: 'uppercase', letterSpacing: '0.12em' }}>Provision Checklist</div>
        <div style={{ marginLeft: 'auto', display: 'flex', alignItems: 'center', gap: 12 }}>
          <div style={{ width: 120, height: 5, borderRadius: 3, background: C.bg3, overflow: 'hidden' }}>
            <div style={{ width: `${(done / total) * 100}%`, height: '100%', background: C.green, borderRadius: 3, transition: 'width 0.4s ease' }} />
          </div>
          <span style={{ fontFamily: MONO, fontSize: 10.5, color: done === total ? C.green : C.text4 }}>{done}/{total}</span>
        </div>
      </div>
      {PROVISION_ITEMS.map((item, i) => {
        const isChecked = !!checked[item.key];
        const isBlocked = item.blocked;
        return (
          <div
            key={item.key}
            onClick={() => toggle(item.key, isBlocked)}
            style={{
              display: 'flex', alignItems: 'center', gap: 16, padding: '15px 24px',
              borderBottom: i < PROVISION_ITEMS.length - 1 ? `1px solid ${C.line}` : 'none',
              background: isBlocked ? 'rgba(180,83,9,0.025)' : isChecked ? 'rgba(34,197,94,0.025)' : C.bg,
              cursor: isBlocked ? 'default' : 'pointer', transition: 'background 0.15s',
            }}
          >
            <div style={{
              width: 18, height: 18, borderRadius: 5, flexShrink: 0,
              border: `1.5px solid ${isBlocked ? C.amber : isChecked ? C.green : C.lineM}`,
              background: isChecked ? C.green : 'transparent',
              display: 'flex', alignItems: 'center', justifyContent: 'center', transition: 'all 0.15s',
            }}>
              {isChecked && <span style={{ color: '#fff', fontSize: 11, lineHeight: 1 }}>✓</span>}
              {isBlocked && !isChecked && <span style={{ color: C.amber, fontSize: 11, lineHeight: 1, fontWeight: 700 }}>!</span>}
            </div>
            <div style={{ flex: 1, minWidth: 0 }}>
              <div style={{
                fontFamily: MONO, fontSize: 11, marginBottom: 3,
                color: isBlocked ? C.amber : isChecked ? C.text3 : C.text,
                textDecoration: isChecked ? 'line-through' : 'none',
                opacity: isChecked ? 0.5 : 1,
              }}>{item.label}</div>
              <div style={{ fontFamily: MONO, fontSize: 9.5, color: C.text4 }}>{item.sub}</div>
            </div>
            {isBlocked ? (
              <span style={{
                fontFamily: MONO, fontSize: 8.5, padding: '3px 10px', borderRadius: 5, flexShrink: 0,
                background: 'rgba(180,83,9,0.1)', color: C.amber,
                border: '1px solid rgba(180,83,9,0.25)', letterSpacing: '0.06em',
              }}>BLOCKED</span>
            ) : (
              <span style={{ fontFamily: MONO, fontSize: 9.5, color: isChecked ? C.green : C.text4, flexShrink: 0, minWidth: 14 }}>
                {isChecked ? '✓' : String(i + 1).padStart(2, '0')}
              </span>
            )}
          </div>
        );
      })}
    </div>
  );
}

// ── Command Console ───────────────────────────────────────────────────────────
function CommandConsole({ deviceStates }: { deviceStates: Record<string, DeviceState> }) {
  const onlineIds = Object.entries(deviceStates).filter(([, s]) => s === 'online').map(([id]) => id);

  const [selectedIds,  setSelectedIds]  = useState<string[]>([]);
  const [selectedCmd,  setSelectedCmd]  = useState('PING');
  const [params,       setParams]       = useState<Record<string,string>>({});
  const [cmdLog,       setCmdLog]       = useState<CmdEntry[]>([]);
  const [sending,      setSending]      = useState(false);
  const [confirmOpen,  setConfirmOpen]  = useState(false);

  const cmdDef = CMD_DEFS.find(c => c.key === selectedCmd)!;

  const toggleDevice = (id: string) => {
    if (!onlineIds.includes(id)) return;
    setSelectedIds(prev => prev.includes(id) ? prev.filter(x => x !== id) : [...prev, id]);
  };

  const executeSend = useCallback(() => {
    setConfirmOpen(false);
    setSending(true);
    const entry: CmdEntry = {
      id: Math.random().toString(36).slice(2, 8),
      ts: new Date().toLocaleTimeString([], { hour: '2-digit', minute: '2-digit', second: '2-digit' }),
      deviceIds: [...selectedIds], cmd: selectedCmd, params: { ...params },
      status: 'sending', acks: [],
    };
    setCmdLog(prev => [entry, ...prev].slice(0, 50));

    const baseMs = cmdDef.ackMs;
    let completed = 0;
    selectedIds.forEach((deviceId, i) => {
      const jitter = Math.round((Math.random() - 0.5) * 60);
      setTimeout(() => {
        const latencyMs = baseMs + jitter + i * 8;
        const data = selectedCmd === 'PING'        ? `{"status":"PONG","uptime_s":${Math.floor(Math.random()*86400)}}`
                   : selectedCmd === 'DIAGNOSTICS' ? '{"radar":"OK","mqtt":"connected","errors":0}'
                   : selectedCmd === 'RESTART'     ? '{"status":"restarting"}'
                   : '{"status":"OK"}';
        completed++;
        setCmdLog(prev => prev.map(e => e.id === entry.id ? {
          ...e,
          status: completed === selectedIds.length ? 'simulated' : e.status,
          acks: [...e.acks, { deviceId, latencyMs, data }],
        } : e));
        if (completed === selectedIds.length) setSending(false);
      }, baseMs + jitter + i * 40);
    });

    setTimeout(() => {
      setSending(false);
      setCmdLog(prev => prev.map(e => e.id === entry.id && e.status === 'sending' ? { ...e, status: 'timeout' } : e));
    }, baseMs * 3 + 2000);
  }, [selectedIds, selectedCmd, params, cmdDef]);

  const doSend = () => {
    if (selectedIds.length === 0 || sending) return;
    if (cmdDef.dangerous) { setConfirmOpen(true); return; }
    executeSend();
  };

  return (
    <div style={{ background: C.bg, border: `1px solid ${C.line}`, borderRadius: 16, overflow: 'hidden', boxShadow: '0 2px 12px rgba(0,0,0,0.04)' }}>
      <div style={{ display: 'flex', alignItems: 'center', padding: '16px 24px', borderBottom: `1px solid ${C.line}`, background: C.bg2 }}>
        <div style={{ fontFamily: MONO, fontSize: 10.5, color: C.text4, textTransform: 'uppercase', letterSpacing: '0.12em' }}>MQTT Command Console</div>
        <div style={{ marginLeft: 'auto', display: 'flex', gap: 12, alignItems: 'center' }}>
          <span style={{ fontFamily: MONO, fontSize: 9.5, color: onlineIds.length > 0 ? C.green : C.text4 }}>{onlineIds.length} online</span>
          {cmdLog.length > 0 && (
            <button onClick={() => setCmdLog([])} style={{ fontFamily: MONO, fontSize: 9.5, padding: '3px 10px', borderRadius: 5, border: `1px solid ${C.line}`, background: C.bg, color: C.text4, cursor: 'pointer' }}>Clear log</button>
          )}
        </div>
      </div>

      {onlineIds.length === 0 ? (
        <div style={{ padding: '48px 24px', textAlign: 'center', fontFamily: MONO, fontSize: 11, color: C.text4 }}>
          Boot devices first to enable the command console
        </div>
      ) : (
        <div style={{ padding: '24px' }}>
          {/* Device selector */}
          <div style={{ marginBottom: 20 }}>
            <div style={{ display: 'flex', alignItems: 'center', gap: 10, marginBottom: 10 }}>
              <div style={{ fontFamily: MONO, fontSize: 9.5, color: C.text4, textTransform: 'uppercase', letterSpacing: '0.1em' }}>Target Devices</div>
              <button onClick={() => setSelectedIds([...onlineIds])} style={{ fontFamily: MONO, fontSize: 9, padding: '2px 8px', borderRadius: 4, border: `1px solid ${C.line}`, background: C.bg2, color: C.text4, cursor: 'pointer' }}>All</button>
              <button onClick={() => setSelectedIds([])} style={{ fontFamily: MONO, fontSize: 9, padding: '2px 8px', borderRadius: 4, border: `1px solid ${C.line}`, background: C.bg2, color: C.text4, cursor: 'pointer' }}>None</button>
              {selectedIds.length > 0 && <span style={{ fontFamily: MONO, fontSize: 9.5, color: C.blue }}>{selectedIds.length} selected</span>}
            </div>
            <div style={{ display: 'flex', flexWrap: 'wrap', gap: 5 }}>
              {onlineIds.map(id => {
                const sel   = selectedIds.includes(id);
                const zone  = id.split('-')[1];
                const zHex  = zone === 'A' ? C.blue : zone === 'B' ? C.amber : '#8B5CF6';
                const zRgb  = zone === 'A' ? '0,113,227' : zone === 'B' ? '180,83,9' : '139,92,246';
                return (
                  <button key={id} onClick={() => toggleDevice(id)} style={{
                    fontFamily: MONO, fontSize: 9, padding: '4px 9px', borderRadius: 6, cursor: 'pointer',
                    border: `1px solid ${sel ? zHex : C.line}`,
                    background: sel ? `rgba(${zRgb},0.1)` : C.bg2,
                    color: sel ? zHex : C.text3, transition: 'all 0.15s',
                  }}>
                    {id}
                  </button>
                );
              })}
            </div>
          </div>

          {/* Command selector */}
          <div style={{ marginBottom: 16 }}>
            <div style={{ fontFamily: MONO, fontSize: 9.5, color: C.text4, textTransform: 'uppercase', letterSpacing: '0.1em', marginBottom: 8 }}>Command</div>
            <div style={{ display: 'flex', gap: 6, flexWrap: 'wrap', marginBottom: 8 }}>
              {CMD_DEFS.map(cmd => (
                <button key={cmd.key} onClick={() => setSelectedCmd(cmd.key)} style={{
                  fontFamily: MONO, fontSize: 10, padding: '7px 14px', borderRadius: 8, cursor: 'pointer',
                  border: `1px solid ${selectedCmd === cmd.key ? (cmd.dangerous ? C.red : C.blue) : C.line}`,
                  background: selectedCmd === cmd.key ? (cmd.dangerous ? 'rgba(239,68,68,0.08)' : 'rgba(0,113,227,0.08)') : C.bg2,
                  color: selectedCmd === cmd.key ? (cmd.dangerous ? C.red : C.blue) : C.text3, transition: 'all 0.15s',
                }}>
                  {cmd.label}
                </button>
              ))}
            </div>
            <div style={{ fontFamily: MONO, fontSize: 9.5, color: C.text4 }}>{cmdDef?.desc}</div>
          </div>

          {/* Params */}
          {cmdDef.params.length > 0 && (
            <div style={{ marginBottom: 16, display: 'flex', gap: 12 }}>
              {cmdDef.params.map(p => (
                <div key={p.k}>
                  <div style={{ fontFamily: MONO, fontSize: 9, color: C.text4, textTransform: 'uppercase', letterSpacing: '0.1em', marginBottom: 5 }}>{p.k}</div>
                  <select value={params[p.k] ?? p.dflt} onChange={e => setParams(prev => ({ ...prev, [p.k]: e.target.value }))} style={{ fontFamily: MONO, fontSize: 11, padding: '6px 12px', borderRadius: 7, border: `1px solid ${C.lineM}`, background: C.bg, color: C.text, cursor: 'pointer', outline: 'none' }}>
                    {p.opts.map(o => <option key={o} value={o}>{o}</option>)}
                  </select>
                </div>
              ))}
            </div>
          )}

          <button onClick={doSend} disabled={selectedIds.length === 0 || sending} style={{
            fontFamily: SERIF, fontWeight: 300, fontSize: 16, fontStyle: 'italic',
            padding: '10px 28px', borderRadius: 10, border: 'none', transition: 'all 0.18s',
            cursor: selectedIds.length === 0 || sending ? 'default' : 'pointer',
            background: cmdDef?.dangerous ? (selectedIds.length > 0 && !sending ? C.red : 'rgba(239,68,68,0.12)')
                      : (selectedIds.length > 0 && !sending ? C.navy : 'rgba(10,37,64,0.07)'),
            color: selectedIds.length > 0 && !sending ? '#fff' : C.text4,
            boxShadow: selectedIds.length > 0 && !sending ? '0 4px 20px rgba(0,0,0,0.15)' : 'none',
          }}>
            {sending ? 'Sending…' : cmdDef?.dangerous ? `Send ${cmdDef.label} (confirm)` : `Send ${cmdDef?.label ?? ''}`}
          </button>
        </div>
      )}

      {/* Confirm modal */}
      {confirmOpen && (
        <div style={{ position: 'fixed', inset: 0, zIndex: 200, display: 'flex', alignItems: 'center', justifyContent: 'center', background: 'rgba(0,0,0,0.4)', backdropFilter: 'blur(4px)' }}>
          <div style={{ background: C.bg, borderRadius: 18, padding: '32px 36px', maxWidth: 400, width: '90%', boxShadow: '0 32px 80px rgba(0,0,0,0.22)', border: `1px solid ${C.lineM}` }}>
            <div style={{ fontFamily: MONO, fontSize: 9.5, color: C.red, textTransform: 'uppercase', letterSpacing: '0.12em', marginBottom: 12 }}>Confirm Dangerous Command</div>
            <div style={{ fontFamily: SERIF, fontSize: 22, fontWeight: 300, color: C.navy, marginBottom: 10 }}>Restart {selectedIds.length} device{selectedIds.length !== 1 ? 's' : ''}?</div>
            <div style={{ fontFamily: MONO, fontSize: 11, color: C.text3, lineHeight: 1.6, marginBottom: 24 }}>
              ambient-radar.service will restart on {selectedIds.join(', ')}. Each device goes offline for ~8 seconds.
            </div>
            <div style={{ display: 'flex', gap: 10 }}>
              <button onClick={() => setConfirmOpen(false)} style={{ fontFamily: MONO, fontSize: 11, padding: '10px 22px', borderRadius: 9, border: `1px solid ${C.line}`, background: C.bg2, color: C.text3, cursor: 'pointer', flex: 1 }}>Cancel</button>
              <button onClick={executeSend} style={{ fontFamily: MONO, fontSize: 11, padding: '10px 22px', borderRadius: 9, border: 'none', background: C.red, color: '#fff', cursor: 'pointer', flex: 1 }}>Restart</button>
            </div>
          </div>
        </div>
      )}

      {/* Command log */}
      {cmdLog.length > 0 && (
        <div style={{ borderTop: `1px solid ${C.line}`, background: '#07101f', borderRadius: '0 0 16px 16px' }}>
          <div style={{ padding: '10px 20px', borderBottom: '1px solid rgba(255,255,255,0.06)', fontFamily: MONO, fontSize: 9.5, color: 'rgba(255,255,255,0.3)', textTransform: 'uppercase', letterSpacing: '0.1em' }}>Command Log</div>
          <div style={{ maxHeight: 260, overflowY: 'auto', padding: '4px 0' }}>
            {cmdLog.map(entry => (
              <div key={entry.id} style={{ padding: '8px 20px', borderBottom: '1px solid rgba(255,255,255,0.04)' }}>
                <div style={{ display: 'flex', alignItems: 'center', gap: 10, marginBottom: 3 }}>
                  <span style={{ fontFamily: MONO, fontSize: 9, color: 'rgba(255,255,255,0.25)' }}>{entry.ts}</span>
                  <span style={{ fontFamily: MONO, fontSize: 9.5, color: entry.status === 'simulated' ? '#60A5FA' : entry.status === 'timeout' ? '#EF4444' : '#F59E0B' }}>{entry.cmd}</span>
                  <span style={{ fontFamily: MONO, fontSize: 9, color: 'rgba(255,255,255,0.3)' }}>→ {entry.deviceIds.join(', ')}</span>
                  <span style={{ marginLeft: 'auto', fontFamily: MONO, fontSize: 8.5, textTransform: 'uppercase', letterSpacing: '0.06em', color: entry.status === 'simulated' ? '#22C55E' : entry.status === 'sending' ? '#60A5FA' : '#EF4444' }}>{entry.status}</span>
                </div>
                {entry.acks.length > 0 && (
                  <div style={{ display: 'flex', flexDirection: 'column', gap: 2, paddingLeft: 8 }}>
                    {entry.acks.map((ack, ai) => (
                      <div key={ai} style={{ display: 'flex', gap: 8 }}>
                        <span style={{ fontFamily: MONO, fontSize: 8.5, color: '#22C55E' }}>✓</span>
                        <span style={{ fontFamily: MONO, fontSize: 8.5, color: 'rgba(255,255,255,0.4)' }}>{ack.deviceId}</span>
                        <span style={{ fontFamily: MONO, fontSize: 8.5, color: 'rgba(255,255,255,0.25)' }}>{ack.latencyMs}ms</span>
                        <span style={{ fontFamily: MONO, fontSize: 8.5, color: 'rgba(255,255,255,0.3)', overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap' }}>{ack.data}</span>
                      </div>
                    ))}
                  </div>
                )}
              </div>
            ))}
          </div>
        </div>
      )}
    </div>
  );
}

// ── Frame Tester ──────────────────────────────────────────────────────────────
function FrameTester() {
  const [config,    setConfig]    = useState<FrameConfig>({ subject: 'MOCAREV-0001', zone: 'A', occupancy: 1, activity: 24, posture: 'Seated' });
  const [trace,     setTrace]     = useState<TraceEntry[]>(TRACE_HOPS.map(h => ({ ...h, status: 'idle' as const })));
  const [running,   setRunning]   = useState(false);
  const [frameNum,  setFrameNum]  = useState(0);

  const deviceId = `DEV-MOH-301-${config.zone}`;
  const topic    = `ambient/${deviceId}/frames`;

  const payload = {
    frame_number:          frameNum,
    device_id:             deviceId,
    subject_id:            config.subject,
    zone:                  config.zone,
    captured_at:           new Date().toISOString(),
    AmbientOccupancy:      config.occupancy,
    AmbientActivityCounts: config.activity,
    AmbientPosture:        config.occupancy ? config.posture : null,
    _test_frame:           true,
  };

  const runTrace = () => {
    if (running) return;
    setRunning(true);
    setFrameNum(n => n + 1);
    setTrace(TRACE_HOPS.map(h => ({ ...h, status: 'idle' as const })));

    let cumMs = 0;
    TRACE_HOPS.forEach((hop, i) => {
      const startMs = cumMs;
      cumMs += hop.ms;
      const endMs = cumMs;
      setTimeout(() => setTrace(prev => prev.map((t, j) => j === i ? { ...t, status: 'running' as const } : t)), startMs);
      setTimeout(() => {
        setTrace(prev => prev.map((t, j) => j === i ? { ...t, status: 'complete' as const, latencyMs: hop.ms } : t));
        if (i === TRACE_HOPS.length - 1) setRunning(false);
      }, endMs);
    });
  };

  const allDone    = trace.every(t => t.status === 'complete');
  const totalMs    = trace.reduce((a, t) => a + (t.latencyMs ?? 0), 0);
  const traceColor = (st: TraceEntry['status']) =>
    st === 'complete' ? { bg: 'rgba(34,197,94,0.07)', border: 'rgba(34,197,94,0.4)', text: C.green }
  : st === 'running'  ? { bg: 'rgba(0,113,227,0.07)',  border: C.blue,               text: C.blue  }
  :                     { bg: C.bg2,                   border: C.line,               text: C.text4 };

  const fields: { label: string; key: keyof FrameConfig; opts: string[] }[] = [
    { label: 'Subject',   key: 'subject',   opts: ROOMS.map(r => r.subject)   },
    { label: 'Zone',      key: 'zone',      opts: ['A','B','C']                },
    { label: 'Occupancy', key: 'occupancy', opts: ['0','1']                    },
    { label: 'Posture',   key: 'posture',   opts: ['Seated','Standing','None'] },
  ];

  return (
    <div style={{ background: C.bg, border: `1px solid ${C.line}`, borderRadius: 16, overflow: 'hidden', boxShadow: '0 2px 12px rgba(0,0,0,0.04)' }}>
      <div style={{ display: 'flex', alignItems: 'center', padding: '16px 24px', borderBottom: `1px solid ${C.line}`, background: C.bg2 }}>
        <div style={{ fontFamily: MONO, fontSize: 10.5, color: C.text4, textTransform: 'uppercase', letterSpacing: '0.12em' }}>End-to-End Frame Tester</div>
        <div style={{ marginLeft: 'auto', display: 'flex', gap: 14, alignItems: 'center' }}>
          {allDone && <span style={{ fontFamily: MONO, fontSize: 9.5, color: C.green }}>✓ {totalMs}ms end-to-end</span>}
          {running && <span style={{ fontFamily: MONO, fontSize: 9.5, color: C.blue }}>Running trace…</span>}
          <span style={{ fontFamily: MONO, fontSize: 9.5, color: C.text4 }}>frame #{frameNum}</span>
        </div>
      </div>

      <div style={{ display: 'flex' }}>
        {/* Config panel */}
        <div style={{ flex: '0 0 320px', padding: '24px', borderRight: `1px solid ${C.line}` }}>
          <div style={{ fontFamily: MONO, fontSize: 9.5, color: C.text4, textTransform: 'uppercase', letterSpacing: '0.1em', marginBottom: 16 }}>Frame Config</div>

          {fields.map(f => (
            <div key={f.key} style={{ marginBottom: 14 }}>
              <div style={{ fontFamily: MONO, fontSize: 9, color: C.text4, textTransform: 'uppercase', letterSpacing: '0.1em', marginBottom: 5 }}>{f.label}</div>
              <select
                value={String(config[f.key])}
                onChange={e => setConfig(p => ({ ...p, [f.key]: f.key === 'occupancy' ? Number(e.target.value) : e.target.value }))}
                style={{ width: '100%', fontFamily: MONO, fontSize: 11, padding: '7px 10px', borderRadius: 7, border: `1px solid ${C.lineM}`, background: C.bg, color: C.text, outline: 'none', cursor: 'pointer' }}
              >
                {f.opts.map(o => <option key={o} value={o}>{o}</option>)}
              </select>
            </div>
          ))}

          <div style={{ marginBottom: 20 }}>
            <div style={{ display: 'flex', justifyContent: 'space-between', marginBottom: 5 }}>
              <div style={{ fontFamily: MONO, fontSize: 9, color: C.text4, textTransform: 'uppercase', letterSpacing: '0.1em' }}>Activity</div>
              <div style={{ fontFamily: MONO, fontSize: 11, color: C.navy }}>{config.activity}</div>
            </div>
            <input type="range" min={0} max={100} value={config.activity}
              onChange={e => setConfig(p => ({ ...p, activity: Number(e.target.value) }))}
              style={{ width: '100%', accentColor: C.navy }}
            />
          </div>

          <button onClick={runTrace} disabled={running} style={{
            width: '100%', fontFamily: SERIF, fontWeight: 300, fontSize: 17, fontStyle: 'italic',
            padding: '12px', borderRadius: 10, cursor: running ? 'default' : 'pointer',
            background: running ? 'rgba(0,113,227,0.1)' : C.navy,
            color: running ? C.blue : '#fff',
            border: `1.5px solid ${running ? C.blue : C.navy}`, transition: 'all 0.18s',
          }}>
            {running ? 'Running…' : 'Send Test Frame'}
          </button>
        </div>

        {/* Right panel */}
        <div style={{ flex: 1, minWidth: 0 }}>
          {/* JSON preview */}
          <div style={{ borderBottom: `1px solid ${C.line}`, background: '#07101f', padding: '14px 20px', maxHeight: 200, overflowY: 'auto' }}>
            <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', marginBottom: 8 }}>
              <div style={{ fontFamily: MONO, fontSize: 9, color: 'rgba(255,255,255,0.25)', textTransform: 'uppercase', letterSpacing: '0.1em' }}>PUBLISH {topic}</div>
              <CopyButton text={JSON.stringify(payload, null, 2)} />
            </div>
            <pre style={{ fontFamily: MONO, fontSize: 10, color: '#A78BFA', margin: 0, whiteSpace: 'pre-wrap', lineHeight: 1.6 }}>
              {JSON.stringify(payload, null, 2)}
            </pre>
          </div>

          {/* Trace hops */}
          <div style={{ padding: '16px 20px' }}>
            <div style={{ fontFamily: MONO, fontSize: 9.5, color: C.text4, textTransform: 'uppercase', letterSpacing: '0.1em', marginBottom: 10 }}>Pipeline Trace</div>
            <div style={{ display: 'flex', flexDirection: 'column', gap: 5 }}>
              {trace.map((hop, i) => {
                const sc = traceColor(hop.status);
                return (
                  <div key={hop.key} style={{ display: 'flex', alignItems: 'center', gap: 12, padding: '9px 12px', borderRadius: 8, background: sc.bg, border: `1px solid ${sc.border}`, transition: 'all 0.25s' }}>
                    <div style={{ fontFamily: MONO, fontSize: 9, color: sc.text, opacity: 0.55, minWidth: 16 }}>{String(i).padStart(2,'0')}</div>
                    <div style={{ flex: 1 }}>
                      <div style={{ fontFamily: MONO, fontSize: 10, color: sc.text, fontWeight: 600 }}>{hop.label}</div>
                      <div style={{ fontFamily: MONO, fontSize: 8.5, color: C.text4 }}>{hop.sub}</div>
                    </div>
                    <div>
                      {hop.status === 'running'  && <span style={{ width: 7, height: 7, borderRadius: '50%', background: C.blue, display: 'inline-block', animation: 'dlpulse 1s ease-in-out infinite' }} />}
                      {hop.status === 'complete' && <span style={{ fontFamily: MONO, fontSize: 10, color: C.green }}>{hop.latencyMs}ms</span>}
                      {hop.status === 'idle'     && <span style={{ fontFamily: MONO, fontSize: 9, color: C.text4 }}>{TRACE_HOPS[i].ms}ms est</span>}
                    </div>
                  </div>
                );
              })}
            </div>
            {allDone && (
              <div style={{ marginTop: 12, padding: '11px 14px', borderRadius: 8, background: 'rgba(34,197,94,0.07)', border: '1px solid rgba(34,197,94,0.3)', fontFamily: MONO, fontSize: 10.5, color: C.green }}>
                ✓ Frame verified in golden_frames · {totalMs.toLocaleString()}ms total
              </div>
            )}
          </div>
        </div>
      </div>
    </div>
  );
}

// ── Health Monitor ────────────────────────────────────────────────────────────
function HealthMonitor({ deviceStates }: { deviceStates: Record<string, DeviceState> }) {
  const onlineIds  = Object.entries(deviceStates).filter(([, s]) => s === 'online').map(([id]) => id);
  const bootingIds = Object.entries(deviceStates).filter(([, s]) => s === 'booting').map(([id]) => id);

  const [healthData,    setHealthData]    = useState<Record<string, DeviceHealth>>({});
  const [shadowDevice,  setShadowDevice]  = useState<string | null>(null);
  const [polling,       setPolling]       = useState(false);

  const onlineStr = onlineIds.join(',');

  // Auto-populate health when devices come online
  useEffect(() => {
    if (!onlineStr) return;
    const ids = onlineStr.split(',');
    const t = setTimeout(() => {
      setHealthData(prev => {
        const next = { ...prev };
        ids.filter(id => !prev[id]).forEach((id, i) => {
          next[id] = {
            fps: 1, mqttState: 'connected',
            uptimeS: Math.floor(Math.random() * 600 + i * 15),
            errorCount: 0,
            lastSeen: new Date().toLocaleTimeString([], { hour: '2-digit', minute: '2-digit', second: '2-digit' }),
            desiredFps: 1, reportedFps: 1, configVersion: 'default-v2',
          };
        });
        return next;
      });
    }, 800);
    return () => clearTimeout(t);
  }, [onlineStr]); // intentional: only re-fire on membership change

  const pollShadows = () => {
    if (polling || onlineIds.length === 0) return;
    setPolling(true);
    setTimeout(() => {
      setHealthData(prev => {
        const next = { ...prev };
        onlineIds.forEach(id => {
          const base = prev[id];
          next[id] = {
            fps: 1, mqttState: 'connected',
            uptimeS: (base?.uptimeS ?? 0) + Math.floor(Math.random() * 15 + 5),
            errorCount: base?.errorCount ?? 0,
            lastSeen: new Date().toLocaleTimeString([], { hour: '2-digit', minute: '2-digit', second: '2-digit' }),
            desiredFps: 1, reportedFps: 1, configVersion: 'default-v2',
          };
        });
        return next;
      });
      setPolling(false);
    }, 800);
  };

  const totalErrors = Object.values(healthData).reduce((a, h) => a + h.errorCount, 0);

  const shadowData = shadowDevice ? {
    desired:  { fps: 1, config: 'default-v2' },
    reported: { fps: healthData[shadowDevice]?.reportedFps ?? 1, config: healthData[shadowDevice]?.configVersion ?? 'default-v2', uptime_s: healthData[shadowDevice]?.uptimeS ?? 0 },
    delta:    {},
  } : null;

  return (
    <div style={{ background: C.bg, border: `1px solid ${C.line}`, borderRadius: 16, overflow: 'hidden', boxShadow: '0 2px 12px rgba(0,0,0,0.04)' }}>
      {/* Header */}
      <div style={{ display: 'flex', alignItems: 'center', padding: '16px 24px', borderBottom: `1px solid ${C.line}`, background: C.bg2 }}>
        <div style={{ fontFamily: MONO, fontSize: 10.5, color: C.text4, textTransform: 'uppercase', letterSpacing: '0.12em' }}>Device Health Monitor</div>
        <div style={{ marginLeft: 'auto', display: 'flex', gap: 12, alignItems: 'center' }}>
          {polling && <span style={{ fontFamily: MONO, fontSize: 9.5, color: C.blue }}>Polling…</span>}
          <button onClick={pollShadows} disabled={polling || onlineIds.length === 0} style={{
            fontFamily: MONO, fontSize: 9.5, padding: '5px 14px', borderRadius: 7,
            border: `1px solid ${C.lineM}`, background: C.bg,
            color: onlineIds.length > 0 && !polling ? C.navy : C.text4,
            cursor: onlineIds.length > 0 && !polling ? 'pointer' : 'default',
          }}>
            Poll Shadows
          </button>
        </div>
      </div>

      {/* Stats bar */}
      <div style={{ display: 'grid', gridTemplateColumns: 'repeat(4, 1fr)', borderBottom: `1px solid ${C.line}` }}>
        {[
          { label: 'Online',         value: onlineIds.length,   color: C.green  },
          { label: 'Booting',        value: bootingIds.length,  color: C.blue   },
          { label: 'Unprovisioned',  value: 36 - Object.keys(deviceStates).length, color: C.text4 },
          { label: 'Errors',         value: totalErrors,        color: totalErrors > 0 ? C.red : C.text4 },
        ].map((stat, i) => (
          <div key={stat.label} style={{ padding: '18px 24px', borderRight: i < 3 ? `1px solid ${C.line}` : 'none' }}>
            <div style={{ fontFamily: MONO, fontSize: 26, color: stat.color, fontWeight: 700, lineHeight: 1 }}>{stat.value}</div>
            <div style={{ fontFamily: MONO, fontSize: 9, color: C.text4, marginTop: 5, textTransform: 'uppercase', letterSpacing: '0.08em' }}>{stat.label}</div>
          </div>
        ))}
      </div>

      {onlineIds.length === 0 ? (
        <div style={{ padding: '48px 24px', textAlign: 'center', fontFamily: MONO, fontSize: 11, color: C.text4 }}>
          Boot devices to populate health data — shadows auto-poll on device online
        </div>
      ) : (
        <div>
          {/* Device table */}
          <table style={{ width: '100%', borderCollapse: 'collapse' }}>
            <thead>
              <tr style={{ background: C.bg2, borderBottom: `1px solid ${C.line}` }}>
                {['Device', 'MQTT', 'FPS', 'Uptime', 'Errors', 'Last Seen', 'Shadow'].map(h => (
                  <th key={h} style={{ fontFamily: MONO, fontSize: 9, color: C.text4, textTransform: 'uppercase', letterSpacing: '0.1em', padding: '9px 16px', textAlign: 'left', fontWeight: 500 }}>{h}</th>
                ))}
              </tr>
            </thead>
            <tbody>
              {onlineIds.map((id, i) => {
                const h = healthData[id];
                const upStr = h ? `${Math.floor(h.uptimeS / 3600)}h ${Math.floor((h.uptimeS % 3600) / 60)}m` : '—';
                return (
                  <tr key={id} style={{ background: i % 2 === 1 ? C.bg2 : C.bg, borderBottom: `1px solid ${C.line}` }}>
                    <td style={{ fontFamily: MONO, fontSize: 10.5, color: C.navy, padding: '10px 16px', fontWeight: 500 }}>DEV-MOH-{id}</td>
                    <td style={{ padding: '10px 16px' }}>
                      <span style={{ fontFamily: MONO, fontSize: 9, color: h ? C.green : C.text4 }}>{h ? '● connected' : '—'}</span>
                    </td>
                    <td style={{ fontFamily: MONO, fontSize: 10.5, color: h ? C.navy : C.text4, padding: '10px 16px' }}>{h ? `${h.fps}fps` : '—'}</td>
                    <td style={{ fontFamily: MONO, fontSize: 10.5, color: C.text3, padding: '10px 16px' }}>{upStr}</td>
                    <td style={{ fontFamily: MONO, fontSize: 10.5, color: h?.errorCount ? C.red : C.text4, padding: '10px 16px' }}>{h ? h.errorCount : '—'}</td>
                    <td style={{ fontFamily: MONO, fontSize: 10.5, color: C.text4, padding: '10px 16px', whiteSpace: 'nowrap' }}>{h?.lastSeen ?? '—'}</td>
                    <td style={{ padding: '10px 16px' }}>
                      {h && (
                        <button onClick={() => setShadowDevice(shadowDevice === id ? null : id)} style={{
                          fontFamily: MONO, fontSize: 8.5, padding: '3px 9px', borderRadius: 5, cursor: 'pointer',
                          border: `1px solid ${shadowDevice === id ? C.blue : C.line}`,
                          background: shadowDevice === id ? 'rgba(0,113,227,0.08)' : C.bg2,
                          color: shadowDevice === id ? C.blue : C.text4,
                        }}>
                          {shadowDevice === id ? 'Hide' : 'View'}
                        </button>
                      )}
                    </td>
                  </tr>
                );
              })}
            </tbody>
          </table>

          {/* Shadow viewer */}
          {shadowDevice && shadowData && (
            <div style={{ borderTop: `1px solid ${C.line}`, background: '#07101f', padding: '16px 20px' }}>
              <div style={{ display: 'flex', alignItems: 'center', gap: 12, marginBottom: 12 }}>
                <div style={{ fontFamily: MONO, fontSize: 9.5, color: 'rgba(255,255,255,0.3)', textTransform: 'uppercase', letterSpacing: '0.1em' }}>
                  IoT Shadow — DEV-MOH-{shadowDevice}
                </div>
                <div style={{ marginLeft: 'auto' }}><CopyButton text={JSON.stringify(shadowData, null, 2)} /></div>
              </div>
              <div style={{ display: 'grid', gridTemplateColumns: 'repeat(3, 1fr)', gap: 14 }}>
                {(['desired','reported','delta'] as const).map(key => {
                  const data = shadowData[key];
                  const col  = key === 'desired' ? '#60A5FA' : key === 'reported' ? '#34D399' : '#F59E0B';
                  return (
                    <div key={key}>
                      <div style={{ fontFamily: MONO, fontSize: 9, color: col, textTransform: 'uppercase', letterSpacing: '0.1em', marginBottom: 6 }}>{key}</div>
                      <pre style={{ fontFamily: MONO, fontSize: 10, color: col, margin: 0, background: 'rgba(255,255,255,0.03)', borderRadius: 7, padding: '10px 12px', whiteSpace: 'pre-wrap' }}>
                        {Object.keys(data).length > 0 ? JSON.stringify(data, null, 2) : '{}'}
                      </pre>
                    </div>
                  );
                })}
              </div>
            </div>
          )}
        </div>
      )}
    </div>
  );
}

// ── Heatmap helpers ───────────────────────────────────────────────────────────
type ZoneSnap = { occupancy: number; activity: number; posture: string | null; frame: number };

function heatBg(activity: number, occupancy: number): string {
  if (!occupancy || activity === 0) return C.bg2;
  if (activity < 15) return 'rgba(6,182,212,0.1)';
  if (activity < 30) return 'rgba(0,113,227,0.13)';
  if (activity < 50) return 'rgba(180,83,9,0.13)';
  return 'rgba(239,68,68,0.18)';
}
function heatBorder(activity: number, occupancy: number): string {
  if (!occupancy || activity === 0) return C.line;
  if (activity < 15) return 'rgba(6,182,212,0.28)';
  if (activity < 30) return 'rgba(0,113,227,0.32)';
  if (activity < 50) return 'rgba(180,83,9,0.35)';
  return 'rgba(239,68,68,0.38)';
}

// ── CDK deploy data ────────────────────────────────────────────────────────────
interface CfEvent { ts: string; resource: string; resourceType: string; action: string; status: 'IN_PROGRESS'|'COMPLETE'|'FAILED'; }

const CF_SCRIPT = [
  { delay: 0,     resource: 'Ambient-dev-Iot',        type: 'AWS::CloudFormation::Stack',    action: 'UPDATE', status: 'IN_PROGRESS' },
  { delay: 900,   resource: 'AmbientDeviceType',       type: 'AWS::IoT::ThingType',           action: 'CREATE', status: 'IN_PROGRESS' },
  { delay: 1700,  resource: 'AmbientDevicePolicy',     type: 'AWS::IoT::Policy',              action: 'CREATE', status: 'IN_PROGRESS' },
  { delay: 2400,  resource: 'AmbientDeviceType',       type: 'AWS::IoT::ThingType',           action: 'CREATE', status: 'COMPLETE'    },
  { delay: 3000,  resource: 'AmbientFrameTopicRule',   type: 'AWS::IoT::TopicRule',           action: 'CREATE', status: 'IN_PROGRESS' },
  { delay: 3500,  resource: 'AmbientCommandTopicRule', type: 'AWS::IoT::TopicRule',           action: 'CREATE', status: 'IN_PROGRESS' },
  { delay: 3900,  resource: 'AmbientDevicePolicy',     type: 'AWS::IoT::Policy',              action: 'CREATE', status: 'COMPLETE'    },
  { delay: 4700,  resource: 'IotCertGenerator',        type: 'AWS::Lambda::Function',         action: 'CREATE', status: 'IN_PROGRESS' },
  { delay: 5100,  resource: 'AmbientFrameTopicRule',   type: 'AWS::IoT::TopicRule',           action: 'CREATE', status: 'COMPLETE'    },
  { delay: 5500,  resource: 'AmbientCommandTopicRule', type: 'AWS::IoT::TopicRule',           action: 'CREATE', status: 'COMPLETE'    },
  { delay: 6200,  resource: 'IotProvisioner',          type: 'AWS::Lambda::Function',         action: 'CREATE', status: 'IN_PROGRESS' },
  { delay: 6800,  resource: 'IotCertGenerator',        type: 'AWS::Lambda::Function',         action: 'CREATE', status: 'COMPLETE'    },
  { delay: 7300,  resource: 'AmbientIotDomain',        type: 'AWS::IoT::DomainConfiguration', action: 'CREATE', status: 'IN_PROGRESS' },
  { delay: 8100,  resource: 'IotProvisioner',          type: 'AWS::Lambda::Function',         action: 'CREATE', status: 'COMPLETE'    },
  { delay: 8700,  resource: 'AmbientDeviceRegistry',   type: 'AWS::DynamoDB::Table',          action: 'UPDATE', status: 'IN_PROGRESS' },
  { delay: 9500,  resource: 'AmbientIotDomain',        type: 'AWS::IoT::DomainConfiguration', action: 'CREATE', status: 'COMPLETE'    },
  { delay: 10300, resource: 'AmbientDeviceRegistry',   type: 'AWS::DynamoDB::Table',          action: 'UPDATE', status: 'COMPLETE'    },
  { delay: 10900, resource: 'Ambient-dev-Iot',         type: 'AWS::CloudFormation::Stack',    action: 'UPDATE', status: 'COMPLETE'    },
] as const;

const STACK_OUTPUTS = [
  { key: 'IotEndpoint',      value: 'a2xyz7abc8def9.iot.us-east-1.amazonaws.com'                                      },
  { key: 'ThingType',        value: 'ambient-device-type'                                                              },
  { key: 'DevicePolicy',     value: 'arn:aws:iot:us-east-1:741448953538:policy/ambient-device-policy'                  },
  { key: 'FrameTopicRule',   value: 'arn:aws:iot:us-east-1:741448953538:rule/ambient_frame_ingest'                     },
  { key: 'CommandTopicRule', value: 'arn:aws:iot:us-east-1:741448953538:rule/ambient_command_route'                    },
  { key: 'CertGeneratorFn',  value: 'arn:aws:lambda:us-east-1:741448953538:function:Ambient-dev-Iot-IotCertGenerator'  },
] as const;

// ── Radar profile helpers ─────────────────────────────────────────────────────
interface RadarParams { rangeM: number; fps: 1|2|5|10; sensitivity: 'low'|'medium'|'high'; clutterRemoval: boolean; txAntennas: 1|2|3; }

function buildRadarCfg(p: RadarParams): string {
  const period     = Math.round(1000 / p.fps);
  const rampEnd    = (p.rangeM * 7.14 + 7).toFixed(2);
  const adcSamples = p.rangeM < 1.5 ? 128 : 256;
  const sampRate   = p.rangeM < 1.5 ? 3000 : 5209;
  const cfarR      = p.sensitivity === 'low' ? 15 : p.sensitivity === 'medium' ? 10 : 6;
  const cfarD      = p.sensitivity === 'low' ? 15 : p.sensitivity === 'medium' ? 12 : 8;
  const txMask     = p.txAntennas === 1 ? 1 : p.txAntennas === 2 ? 3 : 7;
  const clutter    = p.clutterRemoval ? 1 : 0;
  return [
    'sensorStop', 'flushCfg',
    'dfeDataOutputMode 1',
    `channelCfg 15 ${txMask} 0`,
    'adcCfg 2 1', 'adcbufCfg -1 0 1 1 1',
    `profileCfg 0 60.75 7 7 ${rampEnd} 0 0 70.295 1 ${adcSamples} ${sampRate} 0 0 30`,
    'chirpCfg 0 0 0 0 0 0 0 1',
    ...(p.txAntennas > 1 ? ['chirpCfg 1 1 0 0 0 0 0 2'] : []),
    ...(p.txAntennas > 2 ? ['chirpCfg 2 2 0 0 0 0 0 4'] : []),
    `frameCfg 0 ${p.txAntennas - 1} 128 0 ${period} 1 0`,
    'lowPower 0 0', 'guiMonitor 0 1 0 0 0 0 1',
    `cfarCfg -1 0 2 8 4 3 0 ${cfarR} 1`,
    `cfarCfg -1 1 0 4 2 3 1 ${cfarD} 1`,
    'multiObjBeamForming -1 1 0.5',
    `clutterRemoval -1 ${clutter}`,
    'calibDcRangeSig -1 0 -5 8 256',
    'extendedMaxVelocity -1 0', 'lvdsStreamCfg -1 0 0 0',
    'compRangeBiasAndRxChanPhase 0.0 1 0 1 0 1 0 1 0 1 0 1 0 1 0 1 0 1 0 1 0 1 0 1 0',
    'measureRangeBiasAndRxChanPhase 0 1.5 0.2',
    'CQRxSatMonitor 0 3 4 99 0', 'CQSigImgMonitor 0 127 4', 'analogMonitor 0 0',
    'sensorStart',
  ].join('\n');
}

// ── Heatmap Panel ─────────────────────────────────────────────────────────────
function HeatmapPanel({ deviceStates, mqttActive }: { deviceStates: Record<string, DeviceState>; mqttActive: boolean }) {
  const [zoneData, setZoneData] = useState<Record<string, ZoneSnap>>({});
  const frameRef       = useRef(0);
  const dsRef          = useRef(deviceStates);
  useEffect(() => { dsRef.current = deviceStates; }, [deviceStates]);

  useEffect(() => {
    if (!mqttActive) return;
    const iv = setInterval(() => {
      frameRef.current++;
      const online = Object.entries(dsRef.current).filter(([, s]) => s === 'online').map(([k]) => k);
      if (!online.length) return;
      setZoneData(prev => {
        const next = { ...prev };
        online.forEach(key => {
          const occ = Math.random() > 0.3 ? 1 : 0;
          next[key] = {
            occupancy: occ,
            activity:  occ ? ACTS[Math.floor(Math.random() * ACTS.length)] : 0,
            posture:   occ ? POSTURES[Math.floor(Math.random() * POSTURES.length)] : null,
            frame:     frameRef.current,
          };
        });
        return next;
      });
    }, 1000);
    return () => clearInterval(iv);
  }, [mqttActive]);

  const occupied = Object.values(zoneData).filter(z => z.occupancy === 1).length;
  const vals     = Object.values(zoneData);
  const avgAct   = vals.length ? Math.round(vals.reduce((a, z) => a + z.activity, 0) / vals.length) : 0;

  return (
    <div style={{ background: C.bg, border: `1px solid ${C.line}`, borderRadius: 16, overflow: 'hidden', boxShadow: '0 2px 12px rgba(0,0,0,0.04)' }}>
      <div style={{ display: 'flex', alignItems: 'center', padding: '16px 24px', borderBottom: `1px solid ${C.line}`, background: C.bg2 }}>
        <div style={{ fontFamily: MONO, fontSize: 10.5, color: C.text4, textTransform: 'uppercase', letterSpacing: '0.12em' }}>Live Occupancy Heatmap</div>
        <div style={{ marginLeft: 'auto', display: 'flex', gap: 20, alignItems: 'center' }}>
          {mqttActive ? (
            <>
              <span style={{ fontFamily: MONO, fontSize: 9.5, color: C.green, display: 'flex', alignItems: 'center', gap: 5 }}>
                <span style={{ width: 6, height: 6, borderRadius: '50%', background: C.green, display: 'inline-block', animation: 'dlpulse 1.4s ease-in-out infinite' }} />
                {occupied} occupied
              </span>
              <span style={{ fontFamily: MONO, fontSize: 9.5, color: C.text4 }}>avg activity {avgAct}</span>
              <span style={{ fontFamily: MONO, fontSize: 9.5, color: C.text4 }}>frame #{frameRef.current}</span>
            </>
          ) : (
            <span style={{ fontFamily: MONO, fontSize: 9.5, color: C.text4 }}>Boot a device to stream occupancy data</span>
          )}
        </div>
      </div>

      {/* Legend */}
      <div style={{ display: 'flex', gap: 18, padding: '10px 24px', borderBottom: `1px solid ${C.line}`, flexWrap: 'wrap' }}>
        {[
          { bg: C.bg2,                   border: C.line,                    label: 'Empty / offline'  },
          { bg: 'rgba(6,182,212,0.1)',   border: 'rgba(6,182,212,0.28)',   label: '< 15 · minimal'  },
          { bg: 'rgba(0,113,227,0.13)',  border: 'rgba(0,113,227,0.32)',   label: '15–30 · low'     },
          { bg: 'rgba(180,83,9,0.13)',   border: 'rgba(180,83,9,0.35)',    label: '30–50 · moderate' },
          { bg: 'rgba(239,68,68,0.18)',  border: 'rgba(239,68,68,0.38)',   label: '50+ · peak'       },
        ].map(l => (
          <div key={l.label} style={{ display: 'flex', alignItems: 'center', gap: 5 }}>
            <div style={{ width: 13, height: 13, borderRadius: 3, background: l.bg, border: `1px solid ${l.border}` }} />
            <span style={{ fontFamily: MONO, fontSize: 9, color: C.text4 }}>{l.label}</span>
          </div>
        ))}
      </div>

      {/* Grid */}
      <div style={{ padding: '20px 24px' }}>
        <div style={{ display: 'grid', gridTemplateColumns: '72px 1fr 1fr 1fr', gap: 6, marginBottom: 6 }}>
          <div />
          {ZONES.map(z => (
            <div key={z.s} style={{ fontFamily: MONO, fontSize: 9, color: z.color, textTransform: 'uppercase', letterSpacing: '0.1em', textAlign: 'center', padding: '4px 0' }}>
              {z.s} · {z.label}
            </div>
          ))}
        </div>
        {ROOMS.map(rm => (
          <div key={rm.room} style={{ display: 'grid', gridTemplateColumns: '72px 1fr 1fr 1fr', gap: 6, marginBottom: 6 }}>
            <div style={{ display: 'flex', flexDirection: 'column', alignItems: 'flex-end', justifyContent: 'center', paddingRight: 10 }}>
              <div style={{ fontFamily: MONO, fontSize: 14, color: C.navy, fontWeight: 700, lineHeight: 1 }}>{rm.room}</div>
              <div style={{ fontFamily: MONO, fontSize: 7.5, color: C.text4, marginTop: 2 }}>{rm.subject.slice(-4)}</div>
            </div>
            {ZONES.map(z => {
              const key  = `${rm.room}-${z.s}`;
              const data = zoneData[key];
              const st   = deviceStates[key];
              const bg   = st === 'online' && data ? heatBg(data.activity, data.occupancy)     : C.bg2;
              const bord = st === 'online' && data ? heatBorder(data.activity, data.occupancy) : C.line;
              const actColor = !data || !data.occupancy ? C.text4
                : data.activity < 15 ? '#06B6D4'
                : data.activity < 30 ? C.blue
                : data.activity < 50 ? C.amber
                : C.red;
              return (
                <div key={z.s} style={{
                  padding: '10px 12px', borderRadius: 9,
                  border: `1px solid ${bord}`, background: bg,
                  transition: 'background 0.7s ease, border-color 0.7s ease',
                  minHeight: 68, display: 'flex', flexDirection: 'column', justifyContent: 'space-between',
                }}>
                  <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center' }}>
                    <span style={{ fontFamily: MONO, fontSize: 8.5, color: z.color, fontWeight: 700 }}>{z.s}</span>
                    {data?.occupancy === 1 && <span style={{ fontFamily: MONO, fontSize: 8, color: C.green }}>●</span>}
                    {st === 'booting' && <span style={{ fontFamily: MONO, fontSize: 7.5, color: C.blue, animation: 'dlpulse 1.2s ease-in-out infinite' }}>…</span>}
                  </div>
                  {st === 'online' && data ? (
                    <div>
                      <div style={{ fontFamily: MONO, fontSize: 18, color: actColor, fontWeight: 700, lineHeight: 1 }}>{data.activity}</div>
                      <div style={{ fontFamily: MONO, fontSize: 8, color: C.text4, marginTop: 2 }}>{data.posture ?? 'empty'}</div>
                    </div>
                  ) : (
                    <div style={{ fontFamily: MONO, fontSize: 8.5, color: C.text4 }}>
                      {st === 'booting' ? 'boot…' : '—'}
                    </div>
                  )}
                </div>
              );
            })}
          </div>
        ))}
      </div>
    </div>
  );
}

// ── CDK Deploy Terminal ───────────────────────────────────────────────────────
function CdkDeployTerminal() {
  const [events,   setEvents]   = useState<CfEvent[]>([]);
  const [deploying,setDeploying] = useState(false);
  const [done,     setDone]     = useState(false);
  const [outputs,  setOutputs]  = useState(false);
  const timerRefs  = useRef<ReturnType<typeof setTimeout>[]>([]);
  const endRef     = useRef<HTMLDivElement>(null);
  useEffect(() => { endRef.current?.scrollIntoView({ behavior: 'smooth' }); }, [events]);

  const reset = () => {
    timerRefs.current.forEach(t => clearTimeout(t));
    timerRefs.current = [];
    setEvents([]); setDeploying(false); setDone(false); setOutputs(false);
  };

  const deploy = () => {
    if (deploying) return;
    reset();
    setDeploying(true);
    timerRefs.current = CF_SCRIPT.map(step => setTimeout(() => {
      const ts = new Date().toISOString().replace('T', ' ').slice(0, 19);
      setEvents(prev => [...prev, { ts, resource: step.resource, resourceType: step.type, action: step.action, status: step.status as CfEvent['status'] }]);
      if (step.status === 'COMPLETE' && step.resource === 'Ambient-dev-Iot') {
        setDeploying(false); setDone(true);
        setTimeout(() => setOutputs(true), 500);
      }
    }, step.delay));
  };

  const statusColor = (s: CfEvent['status']) =>
    s === 'COMPLETE' ? '#22C55E' : s === 'FAILED' ? '#EF4444' : '#F59E0B';

  const progress = CF_SCRIPT.length > 0 ? events.length / CF_SCRIPT.length : 0;

  return (
    <div style={{ background: C.bg, border: `1px solid ${C.line}`, borderRadius: 16, overflow: 'hidden', boxShadow: '0 2px 12px rgba(0,0,0,0.04)' }}>
      <div style={{ display: 'flex', alignItems: 'center', padding: '16px 24px', borderBottom: `1px solid ${C.line}`, background: C.bg2 }}>
        <div style={{ fontFamily: MONO, fontSize: 10.5, color: C.text4, textTransform: 'uppercase', letterSpacing: '0.12em' }}>CDK Deploy Terminal</div>
        <div style={{ marginLeft: 'auto', display: 'flex', gap: 10, alignItems: 'center' }}>
          {done && <span style={{ fontFamily: MONO, fontSize: 9.5, color: C.green }}>✓ UPDATE_COMPLETE</span>}
          {deploying && <span style={{ fontFamily: MONO, fontSize: 9.5, color: C.amber }}>Deploying…</span>}
          {events.length > 0 && !deploying && (
            <button onClick={reset} style={{ fontFamily: MONO, fontSize: 9.5, padding: '4px 10px', borderRadius: 5, border: `1px solid ${C.line}`, background: C.bg, color: C.text4, cursor: 'pointer' }}>Reset</button>
          )}
          <button onClick={deploy} disabled={deploying} style={{
            fontFamily: SERIF, fontWeight: 300, fontSize: 15, fontStyle: 'italic',
            padding: '7px 20px', borderRadius: 9, border: 'none', cursor: deploying ? 'default' : 'pointer',
            background: deploying ? 'rgba(180,83,9,0.1)' : done ? 'rgba(34,197,94,0.1)' : C.navy,
            color: deploying ? C.amber : done ? C.green : '#fff', transition: 'all 0.18s',
          }}>
            {deploying ? 'Deploying…' : done ? 'Deployed ✓' : 'Deploy Stack'}
          </button>
        </div>
      </div>

      {/* Terminal chrome */}
      <div style={{ display: 'flex', alignItems: 'center', gap: 7, padding: '10px 16px', background: '#1A1E26', borderBottom: '1px solid rgba(255,255,255,0.06)' }}>
        <span style={{ width: 10, height: 10, borderRadius: '50%', background: '#FF5F57', display: 'inline-block' }} />
        <span style={{ width: 10, height: 10, borderRadius: '50%', background: '#FFBD2E', display: 'inline-block' }} />
        <span style={{ width: 10, height: 10, borderRadius: '50%', background: done ? '#27C93F' : '#555', display: 'inline-block' }} />
        <span style={{ fontFamily: MONO, fontSize: 10, color: 'rgba(255,255,255,0.35)', marginLeft: 8 }}>
          cdk deploy Ambient-dev-Iot --profile pilot
        </span>
        {events.length > 0 && (
          <div style={{ marginLeft: 'auto', width: 120, height: 4, borderRadius: 2, background: 'rgba(255,255,255,0.1)', overflow: 'hidden' }}>
            <div style={{ width: `${progress * 100}%`, height: '100%', background: done ? '#22C55E' : '#F59E0B', borderRadius: 2, transition: 'width 0.4s ease' }} />
          </div>
        )}
      </div>

      <div style={{ background: '#0C1117', minHeight: 200, maxHeight: 360, overflowY: 'auto', padding: '14px 18px', fontFamily: MONO, fontSize: 11, lineHeight: 1.7 }}>
        {events.length === 0 ? (
          <div style={{ color: 'rgba(255,255,255,0.2)' }}>
            <span style={{ color: '#3DCC91' }}>$ </span>
            Click <span style={{ color: '#60A5FA' }}>Deploy Stack</span> to simulate{' '}
            <span style={{ color: '#F59E0B' }}>cdk deploy Ambient-dev-Iot</span>
          </div>
        ) : (
          <>
            <div style={{ color: '#3DCC91', marginBottom: 10 }}>$ cdk deploy Ambient-dev-Iot --profile pilot</div>
            <div style={{ color: '#F59E0B', marginBottom: 12, fontSize: 10 }}>✨  Deploying Ambient-dev-Iot (741448953538/us-east-1)</div>
            {events.map((ev, i) => (
              <div key={i} style={{ display: 'flex', gap: 12, alignItems: 'baseline', marginBottom: 2 }}>
                <span style={{ color: 'rgba(255,255,255,0.2)', flexShrink: 0, fontSize: 10 }}>{ev.ts}</span>
                <span style={{ color: statusColor(ev.status), flexShrink: 0, minWidth: 130, fontSize: 10 }}>{ev.action}_{ev.status}</span>
                <span style={{ color: 'rgba(255,255,255,0.6)', flexShrink: 0 }}>{ev.resource}</span>
                <span style={{ color: 'rgba(255,255,255,0.22)', fontSize: 10 }}>{ev.resourceType}</span>
              </div>
            ))}
            {done && <div style={{ color: '#22C55E', marginTop: 10 }}>✅  Ambient-dev-Iot: deployable change was deployed successfully</div>}
          </>
        )}
        <div ref={endRef} />
      </div>

      {/* Stack outputs */}
      {outputs && (
        <div style={{ padding: '20px 24px', borderTop: `1px solid ${C.line}` }}>
          <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', marginBottom: 14 }}>
            <div style={{ fontFamily: MONO, fontSize: 9.5, color: C.text4, textTransform: 'uppercase', letterSpacing: '0.1em' }}>Stack Outputs — Ambient-dev-Iot</div>
            <CopyButton text={STACK_OUTPUTS.map(o => `${o.key}: ${o.value}`).join('\n')} />
          </div>
          <div style={{ display: 'flex', flexDirection: 'column', gap: 7 }}>
            {STACK_OUTPUTS.map(o => (
              <div key={o.key} style={{ display: 'flex', gap: 14, alignItems: 'baseline', padding: '8px 14px', borderRadius: 8, background: C.bg2, border: `1px solid ${C.line}` }}>
                <span style={{ fontFamily: MONO, fontSize: 9.5, color: C.text4, minWidth: 140, flexShrink: 0, textTransform: 'uppercase', letterSpacing: '0.05em' }}>{o.key}</span>
                <span style={{ fontFamily: MONO, fontSize: 10.5, color: C.navy, wordBreak: 'break-all' }}>{o.value}</span>
              </div>
            ))}
          </div>
          <div style={{ marginTop: 14, padding: '11px 14px', borderRadius: 9, background: 'rgba(34,197,94,0.06)', border: '1px solid rgba(34,197,94,0.25)', fontFamily: MONO, fontSize: 10.5, color: C.green }}>
            ✓ Ambient-dev-Iot is live — proceed to cert generation and thing registration
          </div>
        </div>
      )}
    </div>
  );
}

// ── Radar Profile Editor ──────────────────────────────────────────────────────
function RadarProfileEditor() {
  const [params,   setParams]   = useState<RadarParams>({ rangeM: 6, fps: 1, sensitivity: 'medium', clutterRemoval: false, txAntennas: 3 });
  const [pushing,  setPushing]  = useState(false);
  const [pushDone, setPushDone] = useState(false);
  const [pushLine, setPushLine] = useState('');
  const [pushPct,  setPushPct]  = useState(0);
  const pushTimers = useRef<ReturnType<typeof setTimeout>[]>([]);

  const cfg      = buildRadarCfg(params);
  const cfgLines = cfg.split('\n');

  const doPush = () => {
    if (pushing) return;
    pushTimers.current.forEach(t => clearTimeout(t));
    pushTimers.current = [];
    setPushing(true); setPushDone(false); setPushPct(0); setPushLine('');
    const lineMs = Math.round(2200 / cfgLines.length);
    cfgLines.forEach((line, i) => {
      const t = setTimeout(() => {
        setPushLine(line);
        setPushPct(Math.round(((i + 1) / cfgLines.length) * 100));
        if (i === cfgLines.length - 1) { setPushing(false); setPushDone(true); }
      }, i * lineMs);
      pushTimers.current.push(t);
    });
  };

  const lineColor = (line: string): string => {
    const cmd = line.split(' ')[0];
    if (cmd === 'sensorStart' || cmd === 'sensorStop') return '#EF4444';
    if (cmd === 'frameCfg' || cmd === 'profileCfg')    return '#60A5FA';
    if (cmd === 'cfarCfg')                             return '#F59E0B';
    if (cmd === 'chirpCfg')                            return '#A78BFA';
    if (cmd === 'clutterRemoval')                      return '#34D399';
    return 'rgba(255,255,255,0.45)';
  };

  return (
    <div style={{ background: C.bg, border: `1px solid ${C.line}`, borderRadius: 16, overflow: 'hidden', boxShadow: '0 2px 12px rgba(0,0,0,0.04)' }}>
      <div style={{ display: 'flex', alignItems: 'center', padding: '16px 24px', borderBottom: `1px solid ${C.line}`, background: C.bg2 }}>
        <div style={{ fontFamily: MONO, fontSize: 10.5, color: C.text4, textTransform: 'uppercase', letterSpacing: '0.12em' }}>IWR6843AOP Radar Profile Editor</div>
        <div style={{ marginLeft: 'auto', display: 'flex', gap: 12, alignItems: 'center' }}>
          <span style={{ fontFamily: MONO, fontSize: 9.5, color: C.text4 }}>{cfgLines.length} lines · profile.cfg</span>
          <CopyButton text={cfg} />
          <button onClick={doPush} disabled={pushing} style={{
            fontFamily: SERIF, fontWeight: 300, fontSize: 15, fontStyle: 'italic',
            padding: '7px 20px', borderRadius: 9, border: 'none', cursor: pushing ? 'default' : 'pointer',
            background: pushing ? 'rgba(0,113,227,0.1)' : pushDone ? 'rgba(34,197,94,0.1)' : C.navy,
            color: pushing ? C.blue : pushDone ? C.green : '#fff', transition: 'all 0.18s',
          }}>
            {pushing ? 'Sending…' : pushDone ? 'Sent ✓' : 'Push to Device'}
          </button>
        </div>
      </div>

      <div style={{ display: 'flex' }}>
        {/* Controls */}
        <div style={{ flex: '0 0 300px', padding: '24px', borderRight: `1px solid ${C.line}` }}>
          <div style={{ fontFamily: MONO, fontSize: 9.5, color: C.text4, textTransform: 'uppercase', letterSpacing: '0.1em', marginBottom: 18 }}>Parameters</div>

          {/* Range presets */}
          <div style={{ marginBottom: 18 }}>
            <div style={{ fontFamily: MONO, fontSize: 9, color: C.text4, textTransform: 'uppercase', letterSpacing: '0.1em', marginBottom: 8 }}>Max Range</div>
            <div style={{ display: 'flex', gap: 5, flexWrap: 'wrap' }}>
              {[0.5, 1, 2, 3, 4, 6, 8].map(r => (
                <button key={r} onClick={() => setParams(p => ({ ...p, rangeM: r }))} style={{
                  fontFamily: MONO, fontSize: 10, padding: '5px 10px', borderRadius: 6, cursor: 'pointer',
                  border: `1px solid ${params.rangeM === r ? C.blue : C.line}`,
                  background: params.rangeM === r ? 'rgba(0,113,227,0.1)' : C.bg2,
                  color: params.rangeM === r ? C.blue : C.text3, transition: 'all 0.12s',
                }}>{r}m</button>
              ))}
            </div>
          </div>

          {/* Frame rate */}
          <div style={{ marginBottom: 18 }}>
            <div style={{ fontFamily: MONO, fontSize: 9, color: C.text4, textTransform: 'uppercase', letterSpacing: '0.1em', marginBottom: 8 }}>Frame Rate</div>
            <div style={{ display: 'flex', gap: 5 }}>
              {([1, 2, 5, 10] as const).map(fps => (
                <button key={fps} onClick={() => setParams(p => ({ ...p, fps }))} style={{
                  fontFamily: MONO, fontSize: 10, padding: '5px 12px', borderRadius: 6, cursor: 'pointer',
                  border: `1px solid ${params.fps === fps ? C.navy : C.line}`,
                  background: params.fps === fps ? 'rgba(10,37,64,0.08)' : C.bg2,
                  color: params.fps === fps ? C.navy : C.text3, transition: 'all 0.12s',
                }}>{fps}fps</button>
              ))}
            </div>
          </div>

          {/* CFAR sensitivity */}
          <div style={{ marginBottom: 18 }}>
            <div style={{ fontFamily: MONO, fontSize: 9, color: C.text4, textTransform: 'uppercase', letterSpacing: '0.1em', marginBottom: 8 }}>CFAR Sensitivity</div>
            <div style={{ display: 'flex', gap: 5 }}>
              {(['low','medium','high'] as const).map(s => (
                <button key={s} onClick={() => setParams(p => ({ ...p, sensitivity: s }))} style={{
                  fontFamily: MONO, fontSize: 10, padding: '5px 12px', borderRadius: 6, cursor: 'pointer', textTransform: 'capitalize',
                  border: `1px solid ${params.sensitivity === s ? C.amber : C.line}`,
                  background: params.sensitivity === s ? 'rgba(180,83,9,0.08)' : C.bg2,
                  color: params.sensitivity === s ? C.amber : C.text3, transition: 'all 0.12s',
                }}>{s}</button>
              ))}
            </div>
          </div>

          {/* TX antennas */}
          <div style={{ marginBottom: 18 }}>
            <div style={{ fontFamily: MONO, fontSize: 9, color: C.text4, textTransform: 'uppercase', letterSpacing: '0.1em', marginBottom: 8 }}>TX Antennas</div>
            <div style={{ display: 'flex', gap: 5 }}>
              {([1, 2, 3] as const).map(n => (
                <button key={n} onClick={() => setParams(p => ({ ...p, txAntennas: n }))} style={{
                  fontFamily: MONO, fontSize: 10, padding: '5px 12px', borderRadius: 6, cursor: 'pointer',
                  border: `1px solid ${params.txAntennas === n ? '#8B5CF6' : C.line}`,
                  background: params.txAntennas === n ? 'rgba(139,92,246,0.08)' : C.bg2,
                  color: params.txAntennas === n ? '#8B5CF6' : C.text3, transition: 'all 0.12s',
                }}>{n} TX</button>
              ))}
            </div>
          </div>

          {/* Clutter removal */}
          <div style={{ marginBottom: 20 }}>
            <div style={{ fontFamily: MONO, fontSize: 9, color: C.text4, textTransform: 'uppercase', letterSpacing: '0.1em', marginBottom: 8 }}>Static Clutter Removal</div>
            <button onClick={() => setParams(p => ({ ...p, clutterRemoval: !p.clutterRemoval }))} style={{
              fontFamily: MONO, fontSize: 10, padding: '6px 16px', borderRadius: 8, cursor: 'pointer',
              border: `1px solid ${params.clutterRemoval ? C.green : C.line}`,
              background: params.clutterRemoval ? 'rgba(34,197,94,0.08)' : C.bg2,
              color: params.clutterRemoval ? C.green : C.text3, transition: 'all 0.15s',
            }}>
              {params.clutterRemoval ? '● Enabled' : '○ Disabled'}
            </button>
          </div>

          {/* Derived values */}
          <div style={{ borderTop: `1px solid ${C.line}`, paddingTop: 16, display: 'flex', flexDirection: 'column', gap: 9 }}>
            {[
              { label: 'Frame period',    value: `${Math.round(1000 / params.fps)}ms`                                                },
              { label: 'Ramp end time',   value: `${(params.rangeM * 7.14 + 7).toFixed(1)}μs`                                       },
              { label: 'ADC samples',     value: `${params.rangeM < 1.5 ? 128 : 256}`                                               },
              { label: 'CFAR-R thresh',   value: params.sensitivity === 'low' ? '15' : params.sensitivity === 'medium' ? '10' : '6' },
            ].map(d => (
              <div key={d.label} style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'baseline' }}>
                <span style={{ fontFamily: MONO, fontSize: 9, color: C.text4, textTransform: 'uppercase', letterSpacing: '0.06em' }}>{d.label}</span>
                <span style={{ fontFamily: MONO, fontSize: 10.5, color: C.navy }}>{d.value}</span>
              </div>
            ))}
          </div>
        </div>

        {/* Config preview */}
        <div style={{ flex: 1, minWidth: 0, background: '#07101f', display: 'flex', flexDirection: 'column' }}>
          <div style={{ display: 'flex', alignItems: 'center', gap: 8, padding: '10px 18px', borderBottom: '1px solid rgba(255,255,255,0.07)' }}>
            <span style={{ fontFamily: MONO, fontSize: 9.5, color: 'rgba(255,255,255,0.3)' }}>profile.cfg</span>
            <span style={{ fontFamily: MONO, fontSize: 8.5, color: 'rgba(255,255,255,0.16)' }}>{cfgLines.length} lines</span>
          </div>
          <div style={{ flex: 1, overflowY: 'auto', padding: '12px 18px', fontFamily: MONO, fontSize: 11, lineHeight: 1.9 }}>
            {cfgLines.map((line, i) => {
              const col = lineColor(line);
              const cmd = line.split(' ')[0];
              return (
                <div key={i} style={{ display: 'flex', gap: 14 }}>
                  <span style={{ color: 'rgba(255,255,255,0.15)', minWidth: 22, textAlign: 'right', userSelect: 'none', fontSize: 10 }}>{i + 1}</span>
                  <span>
                    <span style={{ color: col }}>{cmd}</span>
                    <span style={{ color: 'rgba(255,255,255,0.3)' }}>{line.slice(cmd.length)}</span>
                  </span>
                </div>
              );
            })}
          </div>
          {(pushing || pushDone) && (
            <div style={{ borderTop: '1px solid rgba(255,255,255,0.07)', padding: '12px 18px' }}>
              <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', marginBottom: 6 }}>
                <span style={{ fontFamily: MONO, fontSize: 9.5, color: pushDone ? '#22C55E' : '#60A5FA', overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap', maxWidth: '80%' }}>
                  {pushDone ? '✓ All commands applied — sensor active' : `> ${pushLine}`}
                </span>
                <span style={{ fontFamily: MONO, fontSize: 9.5, color: 'rgba(255,255,255,0.3)' }}>{pushPct}%</span>
              </div>
              <div style={{ height: 4, borderRadius: 2, background: 'rgba(255,255,255,0.1)', overflow: 'hidden' }}>
                <div style={{ width: `${pushPct}%`, height: '100%', borderRadius: 2, background: pushDone ? '#22C55E' : '#60A5FA', transition: 'width 0.12s ease' }} />
              </div>
            </div>
          )}
        </div>
      </div>
    </div>
  );
}

// ── §13 Fall Alert Console ────────────────────────────────────────────────────
type AlertType = 'fall' | 'nomovement' | 'proximity';
interface AlertChainStep { key: string; label: string; sub: string; ms: number; color: string; }
interface AlertEvent { id: string; ts: string; room: string; zone: string; type: AlertType; acked: boolean; totalMs: number; }

const ALERT_CHAIN_DEF: AlertChainStep[] = [
  { key: 'radar',   label: 'Radar Detection', sub: 'IWR6843AOP point cloud',   ms: 0,   color: '#06B6D4' },
  { key: 'mqtt',    label: 'MQTT Publish',    sub: 'ambient/{device}/alerts',  ms: 55,  color: '#0071E3' },
  { key: 'iotcore', label: 'IoT Core Rule',   sub: 'fall-alert-rule → Lambda', ms: 14,  color: '#0071E3' },
  { key: 'lambda',  label: 'Lambda Handler',  sub: 'fall-alert-handler',       ms: 180, color: '#8B5CF6' },
  { key: 'sns',     label: 'SNS Publish',     sub: 'ambient-fall-alerts',      ms: 95,  color: '#8B5CF6' },
  { key: 'gchat',   label: 'Google Chat',     sub: 'Webhook · cardsV2',        ms: 120, color: '#22C55E' },
];

const ALERT_META: Record<AlertType, { label: string; color: string }> = {
  fall:       { label: 'Fall Detected',   color: '#EF4444' },
  nomovement: { label: 'No Movement',     color: '#B45309' },
  proximity:  { label: 'Near Boundary',   color: '#5B21B6' },
};

function makeGchatPayload(room: string, zone: string, type: AlertType): object {
  const meta = ALERT_META[type];
  const device = `DEV-MOH-${room}-${zone}`;
  return {
    cardsV2: [{
      cardId: `alert-${Date.now()}`,
      card: {
        header: { title: meta.label, subtitle: `${device} · Room ${room}` },
        sections: [{
          widgets: [
            { decoratedText: { text: `Zone ${zone} · ${new Date().toISOString()}` } },
            { decoratedText: { text: 'Facility: Mount Olivet Home' } },
            { buttonList: { buttons: [{ text: 'View Dashboard', url: 'https://ellamemory.com' }] } },
          ],
        }],
      },
    }],
  };
}

function AlertConsole() {
  const ROOMS_LIST = ROOMS.map(r => r.room);
  const [selRoom, setSelRoom] = useState('301');
  const [selZone, setSelZone] = useState('A');
  const [selType, setSelType] = useState<AlertType>('fall');
  const [chainStep, setChainStep] = useState(-1);
  const [events, setEvents] = useState<AlertEvent[]>([]);
  const [gchatJson, setGchatJson] = useState('');
  const chainTimers = useRef<ReturnType<typeof setTimeout>[]>([]);

  function clearChainTimers() {
    chainTimers.current.forEach(t => clearTimeout(t));
    chainTimers.current = [];
  }

  function triggerAlert() {
    if (chainStep >= 0 && chainStep < ALERT_CHAIN_DEF.length) return;
    clearChainTimers();
    const payload = makeGchatPayload(selRoom, selZone, selType as AlertType);
    setGchatJson(JSON.stringify(payload, null, 2));

    const DWELL = 400;
    let cumMs = 0;
    const delays: number[] = [];
    ALERT_CHAIN_DEF.forEach(step => {
      delays.push(cumMs + step.ms);
      cumMs = delays[delays.length - 1] + DWELL;
    });

    delays.forEach((ms, i) => {
      const t = setTimeout(() => setChainStep(i), ms);
      chainTimers.current.push(t);
    });

    const doneT = setTimeout(() => {
      setEvents(prev => [{
        id: `${Date.now()}`,
        ts: new Date().toLocaleTimeString(),
        room: selRoom, zone: selZone,
        type: selType,
        acked: false,
        totalMs: cumMs,
      }, ...prev].slice(0, 15));
      setChainStep(ALERT_CHAIN_DEF.length);
    }, cumMs);
    chainTimers.current.push(doneT);
  }

  const running = chainStep >= 0 && chainStep < ALERT_CHAIN_DEF.length;
  const chainDone = chainStep === ALERT_CHAIN_DEF.length;

  return (
    <div style={{ display: 'grid', gridTemplateColumns: '1fr 1fr', gap: 20 }}>
      {/* Left: trigger + chain */}
      <div style={{ background: '#07101f', borderRadius: 16, overflow: 'hidden', border: '1px solid rgba(255,255,255,0.07)' }}>
        <div style={{ padding: '16px 20px', borderBottom: '1px solid rgba(255,255,255,0.07)' }}>
          <div style={{ fontFamily: MONO, fontSize: 10, color: 'rgba(255,255,255,0.4)', letterSpacing: '0.12em', textTransform: 'uppercase', marginBottom: 14 }}>Alert Trigger</div>
          <div style={{ display: 'flex', gap: 8, marginBottom: 12 }}>
            <select value={selRoom} onChange={e => setSelRoom(e.target.value)}
              style={{ fontFamily: MONO, fontSize: 11, background: 'rgba(255,255,255,0.06)', color: '#E0E0E0', border: '1px solid rgba(255,255,255,0.1)', borderRadius: 7, padding: '6px 10px', flex: 1 }}>
              {ROOMS_LIST.map(r => <option key={r} value={r}>Room {r}</option>)}
            </select>
            <select value={selZone} onChange={e => setSelZone(e.target.value)}
              style={{ fontFamily: MONO, fontSize: 11, background: 'rgba(255,255,255,0.06)', color: '#E0E0E0', border: '1px solid rgba(255,255,255,0.1)', borderRadius: 7, padding: '6px 10px', flex: 1 }}>
              {ZONES.map(z => <option key={z.s} value={z.s}>Zone {z.s} — {z.label}</option>)}
            </select>
          </div>
          <div style={{ display: 'flex', gap: 8, marginBottom: 16, flexWrap: 'wrap' }}>
            {(['fall','nomovement','proximity'] as AlertType[]).map(t => (
              <button key={t} onClick={() => setSelType(t)}
                style={{
                  fontFamily: MONO, fontSize: 10, padding: '6px 12px', borderRadius: 7, cursor: 'pointer',
                  background: selType === t ? `${ALERT_META[t].color}20` : 'rgba(255,255,255,0.04)',
                  border: `1px solid ${selType === t ? ALERT_META[t].color : 'rgba(255,255,255,0.1)'}`,
                  color: selType === t ? ALERT_META[t].color : 'rgba(255,255,255,0.4)',
                  transition: 'all 0.15s',
                }}>
                {ALERT_META[t].label}
              </button>
            ))}
          </div>
          <button onClick={triggerAlert} disabled={running}
            style={{
              width: '100%', fontFamily: SERIF, fontStyle: 'italic', fontWeight: 300, fontSize: 16,
              padding: '11px 20px', borderRadius: 10, cursor: running ? 'default' : 'pointer',
              background: running ? 'rgba(239,68,68,0.12)' : chainDone ? 'rgba(34,197,94,0.1)' : 'rgba(239,68,68,0.85)',
              color: running ? '#EF4444' : chainDone ? '#22C55E' : '#fff',
              border: `1.5px solid ${running ? '#EF4444' : chainDone ? '#22C55E' : 'rgba(239,68,68,0.7)'}`,
              transition: 'all 0.2s',
            }}>
            {running ? 'Propagating…' : chainDone ? 'Alert Sent ✓' : 'Trigger Alert'}
          </button>
        </div>

        {/* Chain visualization */}
        <div style={{ padding: '16px 20px' }}>
          <div style={{ fontFamily: MONO, fontSize: 10, color: 'rgba(255,255,255,0.4)', letterSpacing: '0.12em', textTransform: 'uppercase', marginBottom: 12 }}>Propagation Chain</div>
          {ALERT_CHAIN_DEF.map((step, i) => {
            const isActive = chainStep === i;
            const isDone   = chainStep > i && chainStep >= 0;
            return (
              <Fragment key={step.key}>
                <div style={{
                  display: 'flex', alignItems: 'center', gap: 12, padding: '10px 12px', borderRadius: 10,
                  background: isActive ? `${step.color}15` : isDone ? 'rgba(34,197,94,0.06)' : 'rgba(255,255,255,0.02)',
                  border: `1px solid ${isActive ? step.color : isDone ? '#22C55E40' : 'rgba(255,255,255,0.04)'}`,
                  boxShadow: isActive ? `0 0 16px ${step.color}28` : 'none',
                  transition: 'all 0.3s',
                }}>
                  <div style={{
                    width: 26, height: 26, borderRadius: '50%', flexShrink: 0,
                    display: 'flex', alignItems: 'center', justifyContent: 'center',
                    fontFamily: MONO, fontSize: 9.5, fontWeight: 600,
                    background: isActive ? step.color : isDone ? '#22C55E' : 'rgba(255,255,255,0.07)',
                    color: (isActive || isDone) ? '#fff' : 'rgba(255,255,255,0.3)',
                    transition: 'all 0.3s',
                  }}>
                    {isDone ? '✓' : String(i + 1)}
                  </div>
                  <div style={{ flex: 1, minWidth: 0 }}>
                    <div style={{ fontFamily: MONO, fontSize: 10.5, color: isActive ? step.color : isDone ? '#22C55E' : 'rgba(255,255,255,0.5)', transition: 'color 0.3s' }}>{step.label}</div>
                    <div style={{ fontFamily: MONO, fontSize: 9, color: 'rgba(255,255,255,0.28)', marginTop: 1 }}>{step.sub}</div>
                  </div>
                  {step.ms > 0 && (
                    <span style={{ fontFamily: MONO, fontSize: 9, color: isDone ? '#22C55E50' : isActive ? `${step.color}90` : 'rgba(255,255,255,0.2)', flexShrink: 0 }}>+{step.ms}ms</span>
                  )}
                </div>
                {i < ALERT_CHAIN_DEF.length - 1 && (
                  <div style={{ marginLeft: 24, width: 2, height: 9, background: isDone ? '#22C55E30' : 'rgba(255,255,255,0.05)', transition: 'background 0.3s' }} />
                )}
              </Fragment>
            );
          })}
        </div>
      </div>

      {/* Right: JSON preview + history */}
      <div style={{ display: 'flex', flexDirection: 'column', gap: 16 }}>
        <div style={{ background: '#07101f', borderRadius: 16, overflow: 'hidden', border: '1px solid rgba(255,255,255,0.07)' }}>
          <div style={{ padding: '10px 16px', borderBottom: '1px solid rgba(255,255,255,0.07)', display: 'flex', justifyContent: 'space-between', alignItems: 'center' }}>
            <span style={{ fontFamily: MONO, fontSize: 10, color: 'rgba(255,255,255,0.35)', letterSpacing: '0.12em', textTransform: 'uppercase' }}>Google Chat Payload</span>
            {gchatJson && <CopyButton text={gchatJson} />}
          </div>
          <pre style={{ margin: 0, padding: '14px 16px', fontFamily: MONO, fontSize: 10, lineHeight: 1.6, color: '#8DC891', background: 'transparent', overflowX: 'auto', maxHeight: 260, overflowY: 'auto' }}>
            {gchatJson || '// Click "Trigger Alert" to preview payload'}
          </pre>
        </div>

        <div style={{ background: C.bg2, borderRadius: 16, overflow: 'hidden', border: `1px solid ${C.line}`, flex: 1 }}>
          <div style={{ padding: '10px 16px', borderBottom: `1px solid ${C.line}` }}>
            <span style={{ fontFamily: MONO, fontSize: 10, color: C.text4, letterSpacing: '0.12em', textTransform: 'uppercase' }}>Alert History</span>
          </div>
          <div style={{ maxHeight: 260, overflowY: 'auto' }}>
            {events.length === 0 ? (
              <div style={{ padding: '28px 16px', textAlign: 'center', fontFamily: MONO, fontSize: 10, color: C.text4 }}>No alerts yet</div>
            ) : events.map(ev => (
              <div key={ev.id} style={{
                display: 'flex', alignItems: 'center', gap: 10, padding: '10px 16px',
                borderBottom: `1px solid ${C.line}`, opacity: ev.acked ? 0.45 : 1,
              }}>
                <span style={{ fontFamily: MONO, fontSize: 9.5, color: C.text4, flexShrink: 0 }}>{ev.ts}</span>
                <span style={{ fontFamily: MONO, fontSize: 9.5, padding: '2px 7px', borderRadius: 5, background: `${ALERT_META[ev.type].color}15`, color: ALERT_META[ev.type].color, flexShrink: 0 }}>
                  {ALERT_META[ev.type].label}
                </span>
                <span style={{ fontFamily: MONO, fontSize: 9.5, color: C.text3, flex: 1, minWidth: 0 }}>Room {ev.room} · Zone {ev.zone}</span>
                <span style={{ fontFamily: MONO, fontSize: 9, color: C.text4, flexShrink: 0 }}>{ev.totalMs}ms</span>
                {!ev.acked ? (
                  <button onClick={() => setEvents(prev => prev.map(e => e.id === ev.id ? { ...e, acked: true } : e))}
                    style={{ fontFamily: MONO, fontSize: 9, padding: '3px 8px', borderRadius: 5, cursor: 'pointer', background: C.bg3, color: C.text3, border: `1px solid ${C.line}`, flexShrink: 0 }}>
                    ACK
                  </button>
                ) : (
                  <span style={{ fontFamily: MONO, fontSize: 9, color: C.green, flexShrink: 0 }}>✓</span>
                )}
              </div>
            ))}
          </div>
        </div>
      </div>
    </div>
  );
}

// ── §14 Device Log Streamer ────────────────────────────────────────────────────
type LogLevel = 'DEBUG' | 'INFO' | 'WARN' | 'ERROR';
interface LogLine { id: number; ts: string; level: LogLevel; service: string; msg: string; }
interface LogTemplate { weight: number; level: LogLevel; service: string; tpl: (d: string) => string; }

const LOG_LEVEL_COLOR: Record<LogLevel, string> = {
  DEBUG: 'rgba(255,255,255,0.32)',
  INFO:  '#60A5FA',
  WARN:  '#F59E0B',
  ERROR: '#EF4444',
};

const LOG_TEMPLATES: LogTemplate[] = [
  { weight: 35, level: 'DEBUG', service: 'radar', tpl: d => `device=${d} frame_rx points=14 targets=1 range_m=1.83 vel_mps=0.02` },
  { weight: 28, level: 'INFO',  service: 'mqtt',  tpl: d => `publish device=${d} topic=ambient/${d}/frames qos=1 msg_id=${Math.floor(Math.random()*9000)+1000} latency_ms=${Math.floor(Math.random()*12)+3}` },
  { weight: 15, level: 'DEBUG', service: 'uart',  tpl: d => `uart_rx device=${d} bytes=256 cmd=frameTrigger seq=${Math.floor(Math.random()*900)+100}` },
  { weight: 12, level: 'DEBUG', service: 'radar', tpl: d => `cfg_loaded device=${d} profile=room_occupancy range=4.5m frame_ms=1000` },
  { weight:  5, level: 'INFO',  service: 'mqtt',  tpl: d => `keepalive device=${d} ping interval_s=30` },
  { weight:  4, level: 'WARN',  service: 'radar', tpl: d => `snr_low device=${d} points=3 targets=0 snr_db=12.4 threshold=15.0` },
  { weight:  1, level: 'ERROR', service: 'uart',  tpl: d => `uart_timeout device=${d} cmd=getVersion retries=1 recovered=true` },
];

function pickLog(): LogTemplate {
  const total = LOG_TEMPLATES.reduce((s, t) => s + t.weight, 0);
  let r = Math.random() * total;
  for (const t of LOG_TEMPLATES) { r -= t.weight; if (r <= 0) return t; }
  return LOG_TEMPLATES[0];
}

function DeviceLogStreamer({ deviceStates }: { deviceStates: Record<string, DeviceState> }) {
  const onlineIds = Object.entries(deviceStates).filter(([, s]) => s === 'online').map(([id]) => id);
  const [selDevice, setSelDevice] = useState('');
  const [levelFilter, setLevelFilter] = useState<Set<LogLevel>>(new Set(['DEBUG','INFO','WARN','ERROR']));
  const [paused, setPaused] = useState(false);
  const [lines, setLines] = useState<LogLine[]>([]);
  const pausedRef = useRef(false);
  const logIdRef  = useRef(0);
  const logEndRef = useRef<HTMLDivElement | null>(null);
  const intervalRef = useRef<ReturnType<typeof setInterval> | null>(null);

  useEffect(() => { pausedRef.current = paused; }, [paused]);

  // eslint-disable-next-line react-hooks/exhaustive-deps
  useEffect(() => {
    if (onlineIds.length > 0 && (!selDevice || !onlineIds.includes(selDevice))) {
      setSelDevice(onlineIds[0]);
      setLines([]);
    }
    if (onlineIds.length === 0) { setSelDevice(''); setLines([]); }
  }, [onlineIds.join(',')]); // stable dep — only fires when device membership changes

  useEffect(() => {
    if (!selDevice) {
      if (intervalRef.current) { clearInterval(intervalRef.current); intervalRef.current = null; }
      return;
    }
    setLines([]);
    if (intervalRef.current) clearInterval(intervalRef.current);
    intervalRef.current = setInterval(() => {
      if (pausedRef.current) return;
      const tmpl = pickLog();
      const line: LogLine = {
        id: ++logIdRef.current,
        ts: new Date().toISOString().slice(11, 23),
        level: tmpl.level,
        service: tmpl.service,
        msg: tmpl.tpl(selDevice),
      };
      setLines(prev => [...prev, line].slice(-200));
    }, 1000);
    return () => { if (intervalRef.current) { clearInterval(intervalRef.current); intervalRef.current = null; } };
  }, [selDevice]);

  useEffect(() => {
    if (!paused) logEndRef.current?.scrollIntoView({ behavior: 'smooth' });
  }, [lines, paused]);

  function toggleLevel(lvl: LogLevel) {
    setLevelFilter(prev => {
      const next = new Set(prev);
      if (next.has(lvl)) { if (next.size > 1) next.delete(lvl); } else next.add(lvl);
      return next;
    });
  }

  const filtered = lines.filter(l => levelFilter.has(l.level));

  return (
    <div style={{ background: '#07101f', borderRadius: 16, overflow: 'hidden', border: '1px solid rgba(255,255,255,0.07)' }}>
      <div style={{ padding: '12px 16px', borderBottom: '1px solid rgba(255,255,255,0.07)', display: 'flex', alignItems: 'center', gap: 10, flexWrap: 'wrap' }}>
        <span style={{ fontFamily: MONO, fontSize: 9.5, color: 'rgba(255,255,255,0.28)', letterSpacing: '0.08em' }}>journalctl -u ambient-radar.service -f</span>
        <div style={{ marginLeft: 'auto', display: 'flex', gap: 7, alignItems: 'center', flexWrap: 'wrap' }}>
          {onlineIds.length === 0 ? (
            <span style={{ fontFamily: MONO, fontSize: 9.5, color: 'rgba(255,255,255,0.22)' }}>No devices online — boot first</span>
          ) : (
            <select value={selDevice} onChange={e => setSelDevice(e.target.value)}
              style={{ fontFamily: MONO, fontSize: 10, background: 'rgba(255,255,255,0.06)', color: '#E0E0E0', border: '1px solid rgba(255,255,255,0.1)', borderRadius: 6, padding: '5px 10px' }}>
              {onlineIds.map(id => <option key={id} value={id}>DEV-MOH-{id}</option>)}
            </select>
          )}
          {(['DEBUG','INFO','WARN','ERROR'] as LogLevel[]).map(lvl => (
            <button key={lvl} onClick={() => toggleLevel(lvl)}
              style={{
                fontFamily: MONO, fontSize: 9, padding: '4px 8px', borderRadius: 5, cursor: 'pointer',
                background: levelFilter.has(lvl) ? `${LOG_LEVEL_COLOR[lvl]}25` : 'rgba(255,255,255,0.03)',
                border: `1px solid ${levelFilter.has(lvl) ? LOG_LEVEL_COLOR[lvl] : 'rgba(255,255,255,0.08)'}`,
                color: levelFilter.has(lvl) ? LOG_LEVEL_COLOR[lvl] : 'rgba(255,255,255,0.22)',
                transition: 'all 0.15s',
              }}>{lvl}</button>
          ))}
          <button onClick={() => setPaused(p => !p)}
            style={{ fontFamily: MONO, fontSize: 9, padding: '4px 10px', borderRadius: 5, cursor: 'pointer', background: paused ? 'rgba(96,165,250,0.12)' : 'rgba(255,255,255,0.04)', border: `1px solid ${paused ? '#60A5FA' : 'rgba(255,255,255,0.1)'}`, color: paused ? '#60A5FA' : 'rgba(255,255,255,0.35)', transition: 'all 0.15s' }}>
            {paused ? '▶ Resume' : '⏸ Pause'}
          </button>
          <button onClick={() => setLines([])}
            style={{ fontFamily: MONO, fontSize: 9, padding: '4px 10px', borderRadius: 5, cursor: 'pointer', background: 'rgba(255,255,255,0.03)', border: '1px solid rgba(255,255,255,0.07)', color: 'rgba(255,255,255,0.28)' }}>
            Clear
          </button>
        </div>
      </div>
      <div style={{ height: 340, overflowY: 'auto', padding: '10px 0' }}>
        {filtered.length === 0 && (
          <div style={{ padding: '16px 18px', fontFamily: MONO, fontSize: 10.5, color: 'rgba(255,255,255,0.2)' }}>
            {onlineIds.length === 0 ? '$ waiting for devices...' : '$ starting stream...'}
          </div>
        )}
        {filtered.map(line => (
          <div key={line.id} style={{ display: 'flex', gap: 14, padding: '1px 18px', alignItems: 'baseline', fontFamily: MONO, fontSize: 10.5, lineHeight: 1.75 }}>
            <span style={{ color: 'rgba(255,255,255,0.22)', flexShrink: 0, fontSize: 10 }}>{line.ts}</span>
            <span style={{ color: LOG_LEVEL_COLOR[line.level], width: 38, flexShrink: 0 }}>{line.level}</span>
            <span style={{ color: '#8B5CF6', flexShrink: 0 }}>{line.service}</span>
            <span style={{ color: 'rgba(255,255,255,0.65)' }}>{line.msg}</span>
          </div>
        ))}
        <div ref={logEndRef} />
      </div>
    </div>
  );
}

// ── §15 Provisioning Batch Runner ─────────────────────────────────────────────
type ProvStep = 'serial' | 'devid' | 'cert' | 'thing' | 'policy' | 'envflash' | 'firstframe';
type ProvStatus = 'idle' | 'running' | 'done' | 'error';
interface ProvDeviceRow { serial: string; steps: Record<ProvStep, ProvStatus>; }

const PROV_STEPS: { key: ProvStep; label: string; ms: number; abbr: string }[] = [
  { key: 'serial',     label: 'Serial',      ms:   50, abbr: 'SER' },
  { key: 'devid',      label: 'Device ID',   ms:  200, abbr: 'ID'  },
  { key: 'cert',       label: 'Certificate', ms: 1100, abbr: 'TLS' },
  { key: 'thing',      label: 'IoT Thing',   ms:  650, abbr: 'IOT' },
  { key: 'policy',     label: 'Policy',      ms:  320, abbr: 'POL' },
  { key: 'envflash',   label: 'Env Flash',   ms:  480, abbr: 'ENV' },
  { key: 'firstframe', label: 'First Frame', ms: 1800, abbr: 'FRM' },
];

const ALL_DEVICE_IDS = ROOMS.flatMap(rm => ZONES.map(z => `${rm.room}-${z.s}`));

function mockSerial(i: number): string {
  const h = ((i * 0x4a7f) + 0x1337).toString(16).padStart(4, '0').slice(-4).toUpperCase();
  return `AMB-EVT01-${h}-${String(i + 1).padStart(2, '0')}`;
}

function initProvSteps(): Record<ProvStep, ProvStatus> {
  return Object.fromEntries(PROV_STEPS.map(s => [s.key, 'idle' as ProvStatus])) as Record<ProvStep, ProvStatus>;
}

function ProvisionBatchRunner() {
  const [serials, setSerials] = useState('');
  const [running, setRunning] = useState(false);
  const [done, setDone] = useState(false);
  const [provStates, setProvStates] = useState<Record<string, ProvDeviceRow>>({});
  const [elapsedMs, setElapsedMs] = useState(0);
  const batchTimers  = useRef<ReturnType<typeof setTimeout>[]>([]);
  const elapsedTimer = useRef<ReturnType<typeof setInterval> | null>(null);

  function clearBatch() {
    batchTimers.current.forEach(t => clearTimeout(t));
    batchTimers.current = [];
    if (elapsedTimer.current) { clearInterval(elapsedTimer.current); elapsedTimer.current = null; }
  }

  function fillMock() {
    setSerials(ALL_DEVICE_IDS.map((_, i) => mockSerial(i)).join('\n'));
  }

  function runBatch() {
    if (running) return;
    clearBatch();
    setDone(false);
    setElapsedMs(0);

    const initial: Record<string, ProvDeviceRow> = {};
    ALL_DEVICE_IDS.forEach((id, i) => {
      initial[id] = { serial: mockSerial(i), steps: initProvSteps() };
    });
    setProvStates(initial);
    setRunning(true);

    const startTime = Date.now();
    elapsedTimer.current = setInterval(() => setElapsedMs(Date.now() - startTime), 100);

    const STAGGER = 100;
    ALL_DEVICE_IDS.forEach((devId, di) => {
      let cumMs = di * STAGGER;
      PROV_STEPS.forEach(step => {
        const runAt  = cumMs;
        const doneAt = cumMs + step.ms;
        const rt = setTimeout(() => {
          setProvStates(prev => {
            const d = prev[devId];
            if (!d) return prev;
            return { ...prev, [devId]: { ...d, steps: { ...d.steps, [step.key]: 'running' as ProvStatus } } };
          });
        }, runAt);
        const dt = setTimeout(() => {
          setProvStates(prev => {
            const d = prev[devId];
            if (!d) return prev;
            return { ...prev, [devId]: { ...d, steps: { ...d.steps, [step.key]: 'done' as ProvStatus } } };
          });
        }, doneAt);
        batchTimers.current.push(rt, dt);
        cumMs = doneAt + 50;
      });
    });

    const lastStagger = (ALL_DEVICE_IDS.length - 1) * STAGGER;
    let singleMs = 0;
    PROV_STEPS.forEach(s => { singleMs += s.ms + 50; });
    const totalMs = lastStagger + singleMs;
    const finT = setTimeout(() => {
      if (elapsedTimer.current) { clearInterval(elapsedTimer.current); elapsedTimer.current = null; }
      setRunning(false);
      setDone(true);
    }, totalMs + 300);
    batchTimers.current.push(finT);
  }

  const doneCount = Object.values(provStates).filter(d => d.steps.firstframe === 'done').length;
  const hasMatrix = Object.keys(provStates).length > 0;

  function stepColor(status: ProvStatus): string {
    if (status === 'done')    return '#22C55E';
    if (status === 'running') return '#60A5FA';
    if (status === 'error')   return '#EF4444';
    return 'rgba(0,0,0,0.06)';
  }

  return (
    <div style={{ display: 'flex', flexDirection: 'column', gap: 20 }}>
      <div style={{ display: 'grid', gridTemplateColumns: '1fr auto', gap: 16, alignItems: 'start' }}>
        <div>
          <div style={{ fontFamily: MONO, fontSize: 9.5, color: C.text4, textTransform: 'uppercase', letterSpacing: '0.1em', marginBottom: 8 }}>PCB Serials (36 expected)</div>
          <textarea
            value={serials}
            onChange={e => setSerials(e.target.value)}
            placeholder={'AMB-EVT01-XXXX-01\nAMB-EVT01-XXXX-02\n...'}
            rows={5}
            style={{
              width: '100%', fontFamily: MONO, fontSize: 10, padding: '10px 12px',
              background: C.bg2, color: C.text, border: `1px solid ${C.line}`,
              borderRadius: 10, resize: 'vertical', boxSizing: 'border-box', lineHeight: 1.6,
            }}
          />
        </div>
        <div style={{ display: 'flex', flexDirection: 'column', gap: 8, paddingTop: 24 }}>
          <button onClick={fillMock}
            style={{ fontFamily: MONO, fontSize: 10.5, padding: '10px 18px', borderRadius: 9, cursor: 'pointer', background: C.bg2, border: `1px solid ${C.line}`, color: C.text3, whiteSpace: 'nowrap' }}>
            Fill Mock Serials
          </button>
          <button onClick={runBatch} disabled={running}
            style={{
              fontFamily: SERIF, fontStyle: 'italic', fontWeight: 300, fontSize: 16,
              padding: '10px 18px', borderRadius: 9, cursor: running ? 'default' : 'pointer',
              background: running ? 'rgba(0,113,227,0.1)' : done ? 'rgba(34,197,94,0.1)' : C.navy,
              color: running ? C.blue : done ? C.green : '#fff',
              border: `1.5px solid ${running ? C.blue : done ? C.green : C.navy}`,
              transition: 'all 0.2s', whiteSpace: 'nowrap',
            }}>
            {running ? `Running… ${doneCount}/36` : done ? 'Batch Done ✓' : 'Run Batch'}
          </button>
          {(running || done) && (
            <div style={{ fontFamily: MONO, fontSize: 9.5, color: C.text4, textAlign: 'center' }}>
              {running ? `${(elapsedMs / 1000).toFixed(1)}s elapsed` : `${(elapsedMs / 1000).toFixed(1)}s total`}
            </div>
          )}
        </div>
      </div>

      {hasMatrix && (
        <div style={{ background: C.bg2, borderRadius: 14, overflow: 'hidden', border: `1px solid ${C.line}` }}>
          <div style={{ padding: '10px 16px', borderBottom: `1px solid ${C.line}`, display: 'flex', alignItems: 'center', gap: 14 }}>
            <span style={{ fontFamily: MONO, fontSize: 10, color: C.text4, textTransform: 'uppercase', letterSpacing: '0.1em' }}>Provisioning Matrix · 36 devices × 7 steps</span>
            <div style={{ display: 'flex', gap: 10, marginLeft: 'auto', alignItems: 'center' }}>
              {([['rgba(0,0,0,0.06)','idle'],['#60A5FA','running'],['#22C55E','done']] as [string,string][]).map(([color, label]) => (
                <div key={label} style={{ display: 'flex', alignItems: 'center', gap: 5 }}>
                  <div style={{ width: 10, height: 10, borderRadius: 2, background: color, border: color === 'rgba(0,0,0,0.06)' ? `1px solid ${C.line}` : 'none' }} />
                  <span style={{ fontFamily: MONO, fontSize: 9, color: C.text4 }}>{label}</span>
                </div>
              ))}
              <span style={{ fontFamily: MONO, fontSize: 9.5, color: C.green, marginLeft: 6 }}>{doneCount}/36</span>
            </div>
          </div>
          <div style={{ overflowX: 'auto', padding: '12px 16px' }}>
            <div style={{ minWidth: 380 }}>
              <div style={{ display: 'flex', gap: 4, marginBottom: 6, paddingLeft: 56 }}>
                {PROV_STEPS.map(s => (
                  <div key={s.key} style={{ width: 30, textAlign: 'center', fontFamily: MONO, fontSize: 8.5, color: C.text4, flexShrink: 0 }}>{s.abbr}</div>
                ))}
              </div>
              {ALL_DEVICE_IDS.map(id => {
                const row = provStates[id];
                return (
                  <div key={id} style={{ display: 'flex', alignItems: 'center', gap: 4, marginBottom: 3 }}>
                    <div style={{ width: 52, fontFamily: MONO, fontSize: 8.5, color: C.text4, flexShrink: 0, textAlign: 'right', paddingRight: 6 }}>{id}</div>
                    {PROV_STEPS.map(s => {
                      const status = row?.steps[s.key] ?? 'idle';
                      return (
                        <div key={s.key} style={{
                          width: 30, height: 13, borderRadius: 3, flexShrink: 0,
                          background: stepColor(status),
                          border: status === 'idle' ? `1px solid ${C.line}` : 'none',
                          transition: 'background 0.18s',
                          animation: status === 'running' ? 'dlprovrun 0.8s ease-in-out infinite' : 'none',
                        }} />
                      );
                    })}
                  </div>
                );
              })}
            </div>
          </div>
        </div>
      )}
    </div>
  );
}

// ── §16 Athena Query Console ──────────────────────────────────────────────────
interface AthenaCol   { name: string; type: string; }
interface AthenaTbl   { id: string; label: string; desc: string; schema: AthenaCol[]; preset: string; }
interface AthenaState { status: 'idle'|'scanning'|'done'; scannedMb: number; durationMs: number; rows: Record<string,string>[]; }

const ATHENA_TABLES: AthenaTbl[] = [
  {
    id: 'frames', label: 'v_ambient_frames', desc: 'Raw radar frame telemetry — 1fps per device',
    schema: [
      { name: 'device_id',   type: 'varchar'   },
      { name: 'facility',    type: 'varchar'   },
      { name: 'room',        type: 'varchar'   },
      { name: 'zone',        type: 'varchar'   },
      { name: 'ts',          type: 'timestamp' },
      { name: 'occupancy',   type: 'tinyint'   },
      { name: 'activity',    type: 'float'     },
      { name: 'posture',     type: 'varchar'   },
      { name: 'point_count', type: 'int'       },
      { name: 'range_m',     type: 'float'     },
      { name: 'vel_mps',     type: 'float'     },
      { name: 'snr_db',      type: 'float'     },
    ],
    preset: `SELECT device_id, room, zone, occupancy, activity, posture\nFROM "ambient_db"."v_ambient_frames"\nWHERE facility = 'MOH'\n  AND date = current_date\nORDER BY ts DESC\nLIMIT 20`,
  },
  {
    id: 'alerts', label: 'v_ambient_fall_alerts', desc: 'Fall alert events enriched with subject ID',
    schema: [
      { name: 'alert_id',   type: 'varchar'   },
      { name: 'device_id',  type: 'varchar'   },
      { name: 'subject_id', type: 'varchar'   },
      { name: 'room',       type: 'varchar'   },
      { name: 'zone',       type: 'varchar'   },
      { name: 'alert_type', type: 'varchar'   },
      { name: 'ts',         type: 'timestamp' },
      { name: 'resolved',   type: 'boolean'   },
      { name: 'ack_ms',     type: 'int'       },
    ],
    preset: `SELECT subject_id, room, zone, alert_type, ts\nFROM "ambient_db"."v_ambient_fall_alerts"\nWHERE facility = 'MOH'\n  AND resolved = false\nORDER BY ts DESC\nLIMIT 10`,
  },
];

function makeFrameRows(n: number): Record<string,string>[] {
  const rooms    = ['301','302','303','304','305','306'];
  const postures = ['seated','standing','lying','unknown'];
  return Array.from({ length: n }, (_, i) => {
    const room = rooms[i % rooms.length];
    const zone = ZONES[i % ZONES.length].s;
    const occ  = Math.random() > 0.2 ? '1' : '0';
    return {
      device_id:   `DEV-MOH-${room}-${zone}`,
      facility:    'MOH', room, zone,
      ts:          `2026-05-23 ${String(10 + Math.floor(i / 4)).padStart(2,'0')}:${String((i * 15) % 60).padStart(2,'0')}:00`,
      occupancy:   occ,
      activity:    (Math.random() * 0.9 + 0.05).toFixed(3),
      posture:     occ === '1' ? postures[Math.floor(Math.random() * 3)] : 'unknown',
      point_count: String(Math.floor(Math.random() * 18 + 4)),
      range_m:     (Math.random() * 3.2 + 0.5).toFixed(2),
      vel_mps:     (Math.random() * 0.4).toFixed(3),
      snr_db:      (Math.random() * 8 + 14).toFixed(1),
    };
  });
}

function makeAlertRows(n: number): Record<string,string>[] {
  const rooms = ['301','303','307','309','311'];
  const types = ['fall','nomovement','proximity'];
  return Array.from({ length: n }, (_, i) => {
    const room = rooms[i % rooms.length];
    const zone = ZONES[i % ZONES.length].s;
    return {
      alert_id:   `ALT-${(0x8a1f + i).toString(16).toUpperCase().padStart(6, '0')}`,
      device_id:  `DEV-MOH-${room}-${zone}`,
      subject_id: `MOCAREV-${String(i + 1).padStart(4, '0')}`,
      room, zone,
      alert_type: types[i % types.length],
      ts:         `2026-05-23 09:${String(i * 7 + 12).padStart(2,'0')}:${String((i * 11) % 60).padStart(2,'0')}`,
      resolved:   i % 3 === 0 ? 'true' : 'false',
      ack_ms:     i % 3 === 0 ? String(Math.floor(Math.random() * 4000 + 800)) : '',
    };
  });
}

function AthenaQueryConsole() {
  const [selTable, setSelTable] = useState('frames');
  const [sql, setSql]           = useState(ATHENA_TABLES[0].preset);
  const [result, setResult]     = useState<AthenaState>({ status: 'idle', scannedMb: 0, durationMs: 0, rows: [] });
  const [schemaOpen, setSchemaOpen] = useState(true);
  const [scanPct, setScanPct]   = useState(0);
  const scanTimers = useRef<ReturnType<typeof setTimeout>[]>([]);

  const tbl = ATHENA_TABLES.find(t => t.id === selTable) ?? ATHENA_TABLES[0];

  function selectTable(id: string) {
    const t = ATHENA_TABLES.find(x => x.id === id);
    if (!t) return;
    setSelTable(id);
    setSql(t.preset);
    setResult({ status: 'idle', scannedMb: 0, durationMs: 0, rows: [] });
    setScanPct(0);
  }

  function runQuery() {
    if (result.status === 'scanning') return;
    scanTimers.current.forEach(t => clearTimeout(t));
    scanTimers.current = [];
    setScanPct(0);
    const mb  = parseFloat((Math.random() * 6 + 1.4).toFixed(1));
    const dur = Math.floor(Math.random() * 800 + 900);
    setResult({ status: 'scanning', scannedMb: mb, durationMs: dur, rows: [] });

    for (let pct = 5; pct <= 100; pct += 5) {
      const t = setTimeout(() => setScanPct(pct), (dur * pct) / 100);
      scanTimers.current.push(t);
    }
    const rowCount = selTable === 'frames' ? 20 : 10;
    const rows = selTable === 'frames' ? makeFrameRows(rowCount) : makeAlertRows(rowCount);
    const doneT = setTimeout(() => {
      setResult({ status: 'done', scannedMb: mb, durationMs: dur, rows });
    }, dur + 200);
    scanTimers.current.push(doneT);
  }

  const cols = tbl.schema.map(c => c.name);

  return (
    <div style={{ display: 'grid', gridTemplateColumns: '220px 1fr', gap: 16 }}>
      {/* Table browser */}
      <div style={{ background: C.bg2, borderRadius: 14, overflow: 'hidden', border: `1px solid ${C.line}` }}>
        <div style={{ padding: '10px 14px', borderBottom: `1px solid ${C.line}` }}>
          <div style={{ fontFamily: MONO, fontSize: 9.5, color: C.text4, textTransform: 'uppercase', letterSpacing: '0.1em' }}>ambient_db · us-east-1</div>
        </div>
        {ATHENA_TABLES.map(t => (
          <div key={t.id}>
            <div onClick={() => selectTable(t.id)} style={{
              padding: '10px 14px', cursor: 'pointer',
              background: selTable === t.id ? 'rgba(0,113,227,0.07)' : 'transparent',
              borderBottom: `1px solid ${C.line}`,
              borderLeft: `2.5px solid ${selTable === t.id ? C.blue : 'transparent'}`,
              transition: 'all 0.15s',
            }}>
              <div style={{ fontFamily: MONO, fontSize: 9.5, color: selTable === t.id ? C.blue : C.text2 }}>{t.label}</div>
              <div style={{ fontFamily: MONO, fontSize: 8.5, color: C.text4, marginTop: 2 }}>{t.desc}</div>
            </div>
            {selTable === t.id && (
              <div style={{ padding: '6px 14px 10px', borderBottom: `1px solid ${C.line}` }}>
                <div onClick={() => setSchemaOpen(o => !o)}
                  style={{ fontFamily: MONO, fontSize: 8.5, color: C.text4, cursor: 'pointer', display: 'flex', alignItems: 'center', gap: 4, marginBottom: schemaOpen ? 6 : 0, userSelect: 'none' }}>
                  <span style={{ fontSize: 8 }}>{schemaOpen ? '▾' : '▸'}</span> schema
                </div>
                {schemaOpen && tbl.schema.map(col => (
                  <div key={col.name} style={{ display: 'flex', justifyContent: 'space-between', padding: '2px 0' }}>
                    <span style={{ fontFamily: MONO, fontSize: 8.5, color: C.text3 }}>{col.name}</span>
                    <span style={{ fontFamily: MONO, fontSize: 8, color: C.text4 }}>{col.type}</span>
                  </div>
                ))}
              </div>
            )}
          </div>
        ))}
      </div>

      {/* Editor + results */}
      <div style={{ display: 'flex', flexDirection: 'column', gap: 12 }}>
        <div style={{ background: '#07101f', borderRadius: 14, overflow: 'hidden', border: '1px solid rgba(255,255,255,0.07)' }}>
          <div style={{ padding: '10px 14px', borderBottom: '1px solid rgba(255,255,255,0.07)', display: 'flex', justifyContent: 'space-between', alignItems: 'center' }}>
            <span style={{ fontFamily: MONO, fontSize: 9.5, color: 'rgba(255,255,255,0.3)', letterSpacing: '0.08em' }}>SQL · us-east-1 · Athena</span>
            <button onClick={runQuery} disabled={result.status === 'scanning'}
              style={{
                fontFamily: MONO, fontSize: 10, padding: '6px 16px', borderRadius: 7,
                cursor: result.status === 'scanning' ? 'default' : 'pointer',
                background: result.status === 'scanning' ? 'rgba(0,113,227,0.15)' : 'rgba(0,113,227,0.85)',
                color: result.status === 'scanning' ? '#60A5FA' : '#fff',
                border: `1px solid ${result.status === 'scanning' ? '#60A5FA' : 'rgba(0,113,227,0.6)'}`,
                transition: 'all 0.15s',
              }}>
              {result.status === 'scanning' ? '⟳ Running…' : '▶ Run Query'}
            </button>
          </div>
          <textarea value={sql} onChange={e => setSql(e.target.value)} rows={7} style={{
            display: 'block', width: '100%', fontFamily: MONO, fontSize: 11.5, lineHeight: 1.65,
            padding: '14px 16px', background: 'transparent', color: '#8DC891',
            border: 'none', outline: 'none', resize: 'vertical', boxSizing: 'border-box', caretColor: '#fff',
          }} />
        </div>

        {result.status !== 'idle' && (
          <div style={{ background: '#07101f', borderRadius: 10, padding: '10px 14px', border: '1px solid rgba(255,255,255,0.07)' }}>
            <div style={{ display: 'flex', alignItems: 'center', gap: 14, marginBottom: result.status === 'scanning' ? 8 : 0 }}>
              <span style={{ fontFamily: MONO, fontSize: 9.5, color: result.status === 'done' ? '#22C55E' : '#60A5FA' }}>
                {result.status === 'scanning'
                  ? '⟳ Scanning partitions…'
                  : `✓ ${result.rows.length} rows · ${result.scannedMb} MB scanned · ${result.durationMs}ms`}
              </span>
              {result.status === 'done' && (
                <span style={{ fontFamily: MONO, fontSize: 9, color: 'rgba(255,255,255,0.25)', marginLeft: 'auto' }}>
                  {new Date().toLocaleTimeString()}
                </span>
              )}
            </div>
            {result.status === 'scanning' && (
              <div style={{ height: 3, borderRadius: 2, background: 'rgba(255,255,255,0.08)', overflow: 'hidden' }}>
                <div style={{ width: `${scanPct}%`, height: '100%', borderRadius: 2, background: '#60A5FA', transition: 'width 0.08s linear' }} />
              </div>
            )}
          </div>
        )}

        {result.status === 'done' && result.rows.length > 0 && (
          <div style={{ background: C.bg2, borderRadius: 14, overflow: 'hidden', border: `1px solid ${C.line}` }}>
            <div style={{ overflowX: 'auto', maxHeight: 280 }}>
              <table style={{ width: '100%', borderCollapse: 'collapse', fontFamily: MONO, fontSize: 10 }}>
                <thead>
                  <tr style={{ background: C.bg3, position: 'sticky', top: 0 }}>
                    {cols.map(col => (
                      <th key={col} style={{ padding: '8px 12px', textAlign: 'left', fontFamily: MONO, fontSize: 8.5, color: C.text4, textTransform: 'uppercase', letterSpacing: '0.08em', borderBottom: `1px solid ${C.line}`, whiteSpace: 'nowrap', fontWeight: 500 }}>{col}</th>
                    ))}
                  </tr>
                </thead>
                <tbody>
                  {result.rows.map((row, ri) => (
                    <tr key={ri} style={{ borderBottom: `1px solid ${C.line}` }}>
                      {cols.map(col => (
                        <td key={col} style={{ padding: '6px 12px', color: C.text2, whiteSpace: 'nowrap', maxWidth: 150, overflow: 'hidden', textOverflow: 'ellipsis' }}>
                          {row[col] ?? ''}
                        </td>
                      ))}
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          </div>
        )}
      </div>
    </div>
  );
}

// ── §17 OTA Update Simulator ──────────────────────────────────────────────────
interface OtaStep { key: string; label: string; sub: string; ms: number; }
type OtaStepStatus = 'idle' | 'running' | 'done';

const OTA_STEPS: OtaStep[] = [
  { key: 'manifest',  label: 'Fetch Manifest',    sub: 'Mender artifact registry',        ms:  320 },
  { key: 'download',  label: 'Download Artifact', sub: 'ambientapp-2.1.4.mender · 42 MB', ms: 2800 },
  { key: 'checksum',  label: 'Verify Checksum',   sub: 'SHA-256 integrity check',         ms:  180 },
  { key: 'flash',     label: 'Flash Partition',   sub: '/dev/mmcblk0p2 · 64 sectors',     ms: 3200 },
  { key: 'reboot',    label: 'Device Reboot',     sub: 'Graceful shutdown + restart',     ms: 4500 },
  { key: 'verify',    label: 'Verify Boot',       sub: 'Watchdog heartbeat OK',           ms: 1100 },
  { key: 'shadow',    label: 'Update Shadow',     sub: 'reported.fw_version → 2.1.4',    ms:  220 },
  { key: 'reconnect', label: 'MQTT Reconnect',    sub: 'TLS handshake · keepalive',       ms:  380 },
];

const FW_SECTORS = 64;

function OtaUpdateSimulator({ deviceStates }: { deviceStates: Record<string, DeviceState> }) {
  const onlineIds = Object.entries(deviceStates).filter(([, s]) => s === 'online').map(([id]) => id);
  const [selDevice,    setSelDevice]    = useState('');
  const [stepStatuses, setStepStatuses] = useState<Record<string, OtaStepStatus>>({});
  const [running,      setRunning]      = useState(false);
  const [done,         setDone]         = useState(false);
  const [dlPct,        setDlPct]        = useState(0);
  const [sectors,      setSectors]      = useState<boolean[]>(Array(FW_SECTORS).fill(false));
  const otaTimers    = useRef<ReturnType<typeof setTimeout>[]>([]);
  const dlIntervalR  = useRef<ReturnType<typeof setInterval> | null>(null);
  const secIntervalR = useRef<ReturnType<typeof setInterval> | null>(null);

  // eslint-disable-next-line react-hooks/exhaustive-deps
  useEffect(() => {
    if (onlineIds.length > 0 && !selDevice) setSelDevice(onlineIds[0]);
    if (onlineIds.length === 0) setSelDevice('');
  }, [onlineIds.join(',')]);

  function clearAll() {
    otaTimers.current.forEach(t => clearTimeout(t));
    otaTimers.current = [];
    if (dlIntervalR.current)  { clearInterval(dlIntervalR.current);  dlIntervalR.current  = null; }
    if (secIntervalR.current) { clearInterval(secIntervalR.current); secIntervalR.current = null; }
  }

  function pushOta() {
    if (running || !selDevice) return;
    clearAll();
    setDone(false); setDlPct(0);
    setSectors(Array(FW_SECTORS).fill(false));
    setStepStatuses(Object.fromEntries(OTA_STEPS.map(s => [s.key, 'idle' as OtaStepStatus])));
    setRunning(true);

    let cumMs = 0;
    OTA_STEPS.forEach(step => {
      const runAt  = cumMs;
      const doneAt = cumMs + step.ms;

      const rt = setTimeout(() => {
        setStepStatuses(prev => ({ ...prev, [step.key]: 'running' }));

        if (step.key === 'download') {
          let pct = 0;
          dlIntervalR.current = setInterval(() => {
            pct = Math.min(pct + Math.random() * 4 + 1.2, 100);
            setDlPct(Math.floor(pct));
            if (pct >= 100 && dlIntervalR.current) { clearInterval(dlIntervalR.current); dlIntervalR.current = null; }
          }, step.ms / 30);
        }

        if (step.key === 'flash') {
          let si = 0;
          secIntervalR.current = setInterval(() => {
            if (si >= FW_SECTORS) { if (secIntervalR.current) { clearInterval(secIntervalR.current); secIntervalR.current = null; } return; }
            const ci = si++;
            setSectors(prev => { const n = [...prev]; n[ci] = true; return n; });
          }, step.ms / FW_SECTORS);
        }
      }, runAt);

      const dt = setTimeout(() => {
        setStepStatuses(prev => ({ ...prev, [step.key]: 'done' }));
      }, doneAt);

      otaTimers.current.push(rt, dt);
      cumMs = doneAt + 80;
    });

    const finT = setTimeout(() => { setRunning(false); setDone(true); }, cumMs + 200);
    otaTimers.current.push(finT);
  }

  return (
    <div style={{ display: 'grid', gridTemplateColumns: '1fr 1fr', gap: 20 }}>
      {/* Left: step list */}
      <div style={{ background: '#07101f', borderRadius: 16, overflow: 'hidden', border: '1px solid rgba(255,255,255,0.07)' }}>
        <div style={{ padding: '14px 18px', borderBottom: '1px solid rgba(255,255,255,0.07)', display: 'flex', alignItems: 'center', gap: 12, flexWrap: 'wrap' }}>
          <div style={{ flex: 1, minWidth: 160 }}>
            <div style={{ fontFamily: MONO, fontSize: 9, color: 'rgba(255,255,255,0.3)', textTransform: 'uppercase', letterSpacing: '0.1em', marginBottom: 6 }}>Target Device</div>
            {onlineIds.length === 0 ? (
              <div style={{ fontFamily: MONO, fontSize: 10, color: 'rgba(255,255,255,0.22)' }}>No devices online — boot first</div>
            ) : (
              <select value={selDevice} onChange={e => setSelDevice(e.target.value)}
                style={{ fontFamily: MONO, fontSize: 10, background: 'rgba(255,255,255,0.06)', color: '#E0E0E0', border: '1px solid rgba(255,255,255,0.12)', borderRadius: 7, padding: '6px 10px', width: '100%' }}>
                {onlineIds.map(id => <option key={id} value={id}>DEV-MOH-{id}</option>)}
              </select>
            )}
          </div>
          <div>
            <div style={{ fontFamily: MONO, fontSize: 9, color: 'rgba(255,255,255,0.25)', marginBottom: 6, textAlign: 'right' }}>1.8.2 → 2.1.4</div>
            <button onClick={pushOta} disabled={running || onlineIds.length === 0}
              style={{
                fontFamily: SERIF, fontStyle: 'italic', fontWeight: 300, fontSize: 14,
                padding: '8px 18px', borderRadius: 9, cursor: (running || onlineIds.length === 0) ? 'default' : 'pointer',
                background: running ? 'rgba(0,113,227,0.12)' : done ? 'rgba(34,197,94,0.12)' : 'rgba(0,113,227,0.85)',
                color: running ? '#60A5FA' : done ? '#22C55E' : '#fff',
                border: `1.5px solid ${running ? '#60A5FA' : done ? '#22C55E' : 'rgba(0,113,227,0.6)'}`,
                transition: 'all 0.2s', whiteSpace: 'nowrap',
                opacity: onlineIds.length === 0 ? 0.4 : 1,
              }}>
              {running ? 'Updating…' : done ? 'Updated ✓' : 'Push OTA'}
            </button>
          </div>
        </div>
        <div style={{ padding: '12px 18px' }}>
          {OTA_STEPS.map((step, i) => {
            const status   = (stepStatuses[step.key] ?? 'idle') as OtaStepStatus;
            const isActive = status === 'running';
            const isDone   = status === 'done';
            return (
              <Fragment key={step.key}>
                <div style={{
                  display: 'flex', alignItems: 'center', gap: 10, padding: '9px 10px', borderRadius: 9,
                  background: isActive ? 'rgba(96,165,250,0.1)' : isDone ? 'rgba(34,197,94,0.05)' : 'rgba(255,255,255,0.02)',
                  border: `1px solid ${isActive ? '#60A5FA' : isDone ? '#22C55E30' : 'rgba(255,255,255,0.04)'}`,
                  boxShadow: isActive ? '0 0 14px rgba(96,165,250,0.18)' : 'none',
                  transition: 'all 0.3s',
                }}>
                  <div style={{
                    width: 22, height: 22, borderRadius: '50%', flexShrink: 0,
                    display: 'flex', alignItems: 'center', justifyContent: 'center',
                    fontFamily: MONO, fontSize: 9, fontWeight: 600,
                    background: isActive ? '#60A5FA' : isDone ? '#22C55E' : 'rgba(255,255,255,0.06)',
                    color: (isActive || isDone) ? '#fff' : 'rgba(255,255,255,0.3)',
                    transition: 'all 0.3s',
                  }}>{isDone ? '✓' : String(i + 1)}</div>
                  <div style={{ flex: 1, minWidth: 0 }}>
                    <div style={{ fontFamily: MONO, fontSize: 10, color: isActive ? '#60A5FA' : isDone ? '#22C55E' : 'rgba(255,255,255,0.45)', transition: 'color 0.3s' }}>{step.label}</div>
                    <div style={{ fontFamily: MONO, fontSize: 8.5, color: 'rgba(255,255,255,0.24)', marginTop: 1 }}>{step.sub}</div>
                  </div>
                  <span style={{ fontFamily: MONO, fontSize: 8.5, color: isDone ? '#22C55E45' : isActive ? 'rgba(96,165,250,0.65)' : 'rgba(255,255,255,0.18)', flexShrink: 0 }}>
                    {step.ms >= 1000 ? `${(step.ms / 1000).toFixed(1)}s` : `${step.ms}ms`}
                  </span>
                </div>
                {i < OTA_STEPS.length - 1 && (
                  <div style={{ marginLeft: 20, width: 2, height: 7, background: isDone ? '#22C55E22' : 'rgba(255,255,255,0.04)', transition: 'background 0.3s' }} />
                )}
              </Fragment>
            );
          })}
        </div>
      </div>

      {/* Right: download + flash */}
      <div style={{ display: 'flex', flexDirection: 'column', gap: 14 }}>
        <div style={{ background: '#07101f', borderRadius: 14, padding: '16px 18px', border: '1px solid rgba(255,255,255,0.07)' }}>
          <div style={{ fontFamily: MONO, fontSize: 9.5, color: 'rgba(255,255,255,0.32)', textTransform: 'uppercase', letterSpacing: '0.1em', marginBottom: 12 }}>Artifact Download</div>
          <div style={{ display: 'flex', justifyContent: 'space-between', marginBottom: 8 }}>
            <span style={{ fontFamily: MONO, fontSize: 10, color: 'rgba(255,255,255,0.5)' }}>ambientapp-2.1.4.mender</span>
            <span style={{ fontFamily: MONO, fontSize: 10, color: dlPct >= 100 ? '#22C55E' : '#60A5FA' }}>{dlPct}%</span>
          </div>
          <div style={{ height: 6, borderRadius: 3, background: 'rgba(255,255,255,0.07)', overflow: 'hidden' }}>
            <div style={{ width: `${dlPct}%`, height: '100%', borderRadius: 3, background: dlPct >= 100 ? '#22C55E' : '#60A5FA', transition: 'width 0.1s linear' }} />
          </div>
          {dlPct > 0 && (
            <div style={{ fontFamily: MONO, fontSize: 9, color: 'rgba(255,255,255,0.22)', marginTop: 6 }}>
              {Math.floor(dlPct * 0.42)} / 42 MB
            </div>
          )}
        </div>

        <div style={{ background: '#07101f', borderRadius: 14, padding: '16px 18px', border: '1px solid rgba(255,255,255,0.07)', flex: 1 }}>
          <div style={{ fontFamily: MONO, fontSize: 9.5, color: 'rgba(255,255,255,0.32)', textTransform: 'uppercase', letterSpacing: '0.1em', marginBottom: 12 }}>
            Flash Sectors · {sectors.filter(Boolean).length}/{FW_SECTORS} written
          </div>
          <div style={{ display: 'grid', gridTemplateColumns: 'repeat(8, 1fr)', gap: 4 }}>
            {sectors.map((done2, i) => (
              <div key={i} style={{
                aspectRatio: '1', borderRadius: 3,
                background: done2 ? '#22C55E' : 'rgba(255,255,255,0.05)',
                border: `1px solid ${done2 ? '#22C55E50' : 'rgba(255,255,255,0.07)'}`,
                transition: 'background 0.12s, border-color 0.12s',
              }} />
            ))}
          </div>
          {done && (
            <div style={{ marginTop: 14, padding: '10px 12px', borderRadius: 8, background: 'rgba(34,197,94,0.07)', border: '1px solid rgba(34,197,94,0.2)' }}>
              <div style={{ fontFamily: MONO, fontSize: 9.5, color: '#22C55E', marginBottom: 4 }}>Shadow updated · fw_version: 2.1.4</div>
              <div style={{ fontFamily: MONO, fontSize: 9, color: 'rgba(255,255,255,0.28)' }}>{'{ "reported": { "fw_version": "2.1.4",'}</div>
              <div style={{ fontFamily: MONO, fontSize: 9, color: 'rgba(255,255,255,0.28)' }}>{'  "fw_updated_at": "' + new Date().toISOString() + '" } }'}</div>
            </div>
          )}
        </div>
      </div>
    </div>
  );
}

// ── §18 Incident Replay ────────────────────────────────────────────────────────
interface PtCloud { r: number; v: number; snr: number; }
interface IncidentFrame { idx: number; ts: string; points: PtCloud[]; occupancy: number; activity: number; isFall: boolean; frameBytes: string; }

function generateIncidentFrames(total: number, fallIdx: number): IncidentFrame[] {
  function normalPts(n: number): PtCloud[] {
    return Array.from({ length: n }, () => ({
      r:   parseFloat((Math.random() * 2.4 + 0.9).toFixed(2)),
      v:   parseFloat(((Math.random() - 0.5) * 0.5).toFixed(3)),
      snr: parseFloat((Math.random() * 6 + 14).toFixed(1)),
    }));
  }
  function fallPts(): PtCloud[] {
    const base = normalPts(8);
    const fall: PtCloud[] = [
      { r: 1.14, v:  2.67, snr: 21.3 },
      { r: 1.38, v:  2.41, snr: 18.9 },
      { r: 0.97, v: -1.83, snr: 17.4 },
      { r: 1.52, v:  1.95, snr: 19.6 },
      { r: 1.71, v:  2.12, snr: 16.8 },
    ];
    return [...base, ...fall];
  }
  function frameHex(fi: number): string {
    const b = [0x42,0x61,0x04,0xFF, fi & 0xFF,(fi>>8)&0xFF,0x00,0x00];
    return b.map(x => x.toString(16).padStart(2,'0').toUpperCase()).join(' ');
  }

  return Array.from({ length: total }, (_, i) => {
    const isFall = i === fallIdx;
    const isPre  = i === fallIdx - 1;
    const isPost = i > fallIdx;
    const nPts   = isFall ? 13 : isPre ? 10 : isPost ? 7 : 9;
    const pts    = isFall ? fallPts() : normalPts(nPts);
    const act    = isFall ? 0.94 : isPre ? 0.61 : isPost ? 0.08 : parseFloat((Math.random() * 0.3 + 0.08).toFixed(2));
    return {
      idx: i,
      ts:  `2026-05-23 09:${String(12 + Math.floor(i / 60)).padStart(2,'0')}:${String(i % 60).padStart(2,'0')}.000`,
      points: pts,
      occupancy: i < fallIdx + 1 ? 1 : isPost && i > fallIdx + 3 ? 0 : 1,
      activity:  act,
      isFall,
      frameBytes: frameHex(i),
    };
  });
}

function drawPointCloud(ctx: CanvasRenderingContext2D, w: number, h: number, frame: IncidentFrame | undefined, isFall: boolean) {
  ctx.clearRect(0, 0, w, h);
  ctx.fillStyle = '#0C1117';
  ctx.fillRect(0, 0, w, h);

  const PAD = { l: 48, r: 16, t: 16, b: 36 };
  const pw = w - PAD.l - PAD.r;
  const ph = h - PAD.t - PAD.b;

  const R_MAX = 5.0, V_MAX = 3.5;

  // Fall danger zone background
  const vyFall = PAD.t + ph * (1 - 1.5 / V_MAX) / 2; // only upper half (abs vel)
  if (isFall) {
    ctx.fillStyle = 'rgba(239,68,68,0.08)';
    ctx.fillRect(PAD.l, PAD.t, pw, (ph - (ph * 1.5 / V_MAX)) / 2);
    ctx.fillRect(PAD.l, h - PAD.b - (ph - (ph * 1.5 / V_MAX)) / 2, pw, (ph - (ph * 1.5 / V_MAX)) / 2);
  }

  // Grid
  ctx.strokeStyle = 'rgba(255,255,255,0.05)';
  ctx.lineWidth = 1;
  for (let r = 0; r <= R_MAX; r += 1) {
    const x = PAD.l + (r / R_MAX) * pw;
    ctx.beginPath(); ctx.moveTo(x, PAD.t); ctx.lineTo(x, h - PAD.b); ctx.stroke();
  }
  for (let v = -V_MAX; v <= V_MAX; v += 1) {
    const y = PAD.t + ((V_MAX - v) / (2 * V_MAX)) * ph;
    ctx.beginPath(); ctx.moveTo(PAD.l, y); ctx.lineTo(PAD.l + pw, y); ctx.stroke();
  }

  // Zero velocity line
  const yZero = PAD.t + ph / 2;
  ctx.strokeStyle = 'rgba(255,255,255,0.15)';
  ctx.lineWidth = 1;
  ctx.setLineDash([4, 4]);
  ctx.beginPath(); ctx.moveTo(PAD.l, yZero); ctx.lineTo(PAD.l + pw, yZero); ctx.stroke();
  ctx.setLineDash([]);

  // Fall threshold lines
  if (isFall) {
    ctx.strokeStyle = 'rgba(239,68,68,0.5)';
    ctx.lineWidth = 1;
    ctx.setLineDash([6, 3]);
    const yFallUp   = PAD.t + ((V_MAX - 1.5) / (2 * V_MAX)) * ph;
    const yFallDown = PAD.t + ((V_MAX + 1.5) / (2 * V_MAX)) * ph;
    ctx.beginPath(); ctx.moveTo(PAD.l, yFallUp);   ctx.lineTo(PAD.l + pw, yFallUp);   ctx.stroke();
    ctx.beginPath(); ctx.moveTo(PAD.l, yFallDown);  ctx.lineTo(PAD.l + pw, yFallDown); ctx.stroke();
    ctx.setLineDash([]);
  }

  // Axes
  ctx.strokeStyle = 'rgba(255,255,255,0.2)';
  ctx.lineWidth = 1;
  ctx.beginPath();
  ctx.moveTo(PAD.l, PAD.t); ctx.lineTo(PAD.l, h - PAD.b);
  ctx.moveTo(PAD.l, h - PAD.b); ctx.lineTo(PAD.l + pw, h - PAD.b);
  ctx.stroke();

  // Axis labels
  ctx.fillStyle = 'rgba(255,255,255,0.28)';
  ctx.font = '9px monospace';
  ctx.textAlign = 'center';
  for (let r = 0; r <= R_MAX; r += 1) {
    const x = PAD.l + (r / R_MAX) * pw;
    ctx.fillText(String(r), x, h - PAD.b + 14);
  }
  ctx.textAlign = 'right';
  for (let v = -3; v <= 3; v += 1) {
    const y = PAD.t + ((V_MAX - v) / (2 * V_MAX)) * ph;
    ctx.fillText(String(v), PAD.l - 5, y + 3);
  }

  ctx.fillStyle = 'rgba(255,255,255,0.22)';
  ctx.font = '9px monospace';
  ctx.textAlign = 'center';
  ctx.fillText('Range (m)', PAD.l + pw / 2, h - 2);
  ctx.save();
  ctx.translate(10, PAD.t + ph / 2);
  ctx.rotate(-Math.PI / 2);
  ctx.fillText('Vel (m/s)', 0, 0);
  ctx.restore();

  // Points
  if (!frame) return;
  frame.points.forEach(pt => {
    const x = PAD.l + (pt.r / R_MAX) * pw;
    const y = PAD.t + ((V_MAX - pt.v) / (2 * V_MAX)) * ph;
    const isFallPt = Math.abs(pt.v) > 1.5;
    const alpha = Math.min(1, (pt.snr - 10) / 15);
    const r = isFallPt ? 5 : 4;
    ctx.beginPath();
    ctx.arc(x, y, r, 0, Math.PI * 2);
    ctx.fillStyle = isFallPt ? `rgba(239,68,68,${0.7 + alpha * 0.3})` : `rgba(6,182,212,${0.5 + alpha * 0.4})`;
    ctx.fill();
    if (isFallPt) {
      ctx.strokeStyle = 'rgba(239,68,68,0.4)';
      ctx.lineWidth = 1;
      ctx.beginPath(); ctx.arc(x, y, r + 4, 0, Math.PI * 2); ctx.stroke();
    }
  });
}

function IncidentReplay() {
  const TOTAL_FRAMES = 12;
  const FALL_FRAME   = 7;
  const frames = useMemo(() => generateIncidentFrames(TOTAL_FRAMES, FALL_FRAME), []);

  const [frame,   setFrame]   = useState(0);
  const [playing, setPlaying] = useState(false);
  const [speed,   setSpeed]   = useState(1);
  const canvasRef  = useRef<HTMLCanvasElement | null>(null);
  const playTimer  = useRef<ReturnType<typeof setInterval> | null>(null);

  useEffect(() => {
    if (playing) {
      if (playTimer.current) clearInterval(playTimer.current);
      playTimer.current = setInterval(() => {
        setFrame(f => {
          if (f >= TOTAL_FRAMES - 1) {
            setPlaying(false);
            return TOTAL_FRAMES - 1;
          }
          return f + 1;
        });
      }, 1000 / speed);
    } else {
      if (playTimer.current) { clearInterval(playTimer.current); playTimer.current = null; }
    }
    return () => { if (playTimer.current) clearInterval(playTimer.current); };
  }, [playing, speed]);

  useEffect(() => {
    const canvas = canvasRef.current;
    if (!canvas) return;
    const ctx = canvas.getContext('2d');
    if (!ctx) return;
    drawPointCloud(ctx, canvas.width, canvas.height, frames[frame], frames[frame]?.isFall ?? false);
  }, [frame, frames]);

  function jumpToFall() {
    setPlaying(false);
    setFrame(FALL_FRAME);
  }

  const curFrame = frames[frame];
  const isFall   = curFrame?.isFall ?? false;

  return (
    <div style={{ display: 'grid', gridTemplateColumns: '1fr 320px', gap: 20 }}>
      {/* Left: canvas + controls */}
      <div style={{ background: '#07101f', borderRadius: 16, overflow: 'hidden', border: `1px solid ${isFall ? 'rgba(239,68,68,0.5)' : 'rgba(255,255,255,0.07)'}`, transition: 'border-color 0.3s', boxShadow: isFall ? '0 0 32px rgba(239,68,68,0.12)' : 'none' }}>
        <div style={{ padding: '12px 16px', borderBottom: `1px solid ${isFall ? 'rgba(239,68,68,0.2)' : 'rgba(255,255,255,0.07)'}`, display: 'flex', alignItems: 'center', gap: 12, transition: 'border-color 0.3s' }}>
          <span style={{ fontFamily: MONO, fontSize: 9.5, color: isFall ? '#EF4444' : 'rgba(255,255,255,0.35)', letterSpacing: '0.08em', transition: 'color 0.3s' }}>
            {isFall ? '⚠ FALL DETECTED — frame ' + frame : `IWR6843AOP · Point Cloud · Frame ${frame}/${TOTAL_FRAMES - 1}`}
          </span>
          <div style={{ marginLeft: 'auto', display: 'flex', gap: 6, alignItems: 'center' }}>
            <button onClick={jumpToFall}
              style={{ fontFamily: MONO, fontSize: 9, padding: '4px 10px', borderRadius: 5, cursor: 'pointer', background: 'rgba(239,68,68,0.1)', border: '1px solid rgba(239,68,68,0.3)', color: '#EF4444' }}>
              Jump to Fall
            </button>
            {([1,2,4] as const).map(s => (
              <button key={s} onClick={() => setSpeed(s)}
                style={{ fontFamily: MONO, fontSize: 9, padding: '4px 8px', borderRadius: 5, cursor: 'pointer', background: speed === s ? 'rgba(255,255,255,0.1)' : 'rgba(255,255,255,0.03)', border: `1px solid ${speed === s ? 'rgba(255,255,255,0.2)' : 'rgba(255,255,255,0.07)'}`, color: speed === s ? '#fff' : 'rgba(255,255,255,0.3)' }}>
                {s}×
              </button>
            ))}
            <button
              onClick={() => {
                if (frame >= TOTAL_FRAMES - 1) { setFrame(0); setPlaying(true); }
                else setPlaying(p => !p);
              }}
              style={{ fontFamily: MONO, fontSize: 9, padding: '4px 12px', borderRadius: 5, cursor: 'pointer', background: playing ? 'rgba(96,165,250,0.12)' : 'rgba(255,255,255,0.06)', border: `1px solid ${playing ? '#60A5FA' : 'rgba(255,255,255,0.1)'}`, color: playing ? '#60A5FA' : 'rgba(255,255,255,0.6)' }}>
              {frame >= TOTAL_FRAMES - 1 ? '↺ Replay' : playing ? '⏸ Pause' : '▶ Play'}
            </button>
          </div>
        </div>
        <canvas ref={canvasRef} width={600} height={240} style={{ width: '100%', display: 'block' }} />

        {/* Timeline scrubber */}
        <div style={{ padding: '10px 16px', borderTop: '1px solid rgba(255,255,255,0.05)' }}>
          <div style={{ display: 'flex', gap: 3, alignItems: 'center' }}>
            {frames.map((f, i) => (
              <div key={i} onClick={() => { setPlaying(false); setFrame(i); }}
                style={{
                  flex: 1, height: 20, borderRadius: 3, cursor: 'pointer',
                  background: i === frame ? (f.isFall ? '#EF4444' : '#60A5FA')
                    : f.isFall ? 'rgba(239,68,68,0.4)'
                    : i < frame ? 'rgba(96,165,250,0.3)' : 'rgba(255,255,255,0.07)',
                  border: `1px solid ${i === frame ? (f.isFall ? '#EF4444' : '#60A5FA') : 'transparent'}`,
                  transition: 'all 0.15s',
                  position: 'relative',
                }}>
                {f.isFall && (
                  <div style={{ position: 'absolute', top: -10, left: '50%', transform: 'translateX(-50%)', fontFamily: MONO, fontSize: 8, color: '#EF4444', whiteSpace: 'nowrap' }}>⚠</div>
                )}
              </div>
            ))}
          </div>
          <div style={{ display: 'flex', justifyContent: 'space-between', marginTop: 5 }}>
            <span style={{ fontFamily: MONO, fontSize: 8.5, color: 'rgba(255,255,255,0.22)' }}>t = 0s</span>
            <span style={{ fontFamily: MONO, fontSize: 8.5, color: 'rgba(255,255,255,0.22)' }}>t = {TOTAL_FRAMES - 1}s</span>
          </div>
        </div>
      </div>

      {/* Right: frame data */}
      <div style={{ display: 'flex', flexDirection: 'column', gap: 12 }}>
        {/* Frame metadata */}
        <div style={{ background: '#07101f', borderRadius: 14, padding: '14px 16px', border: `1px solid ${isFall ? 'rgba(239,68,68,0.3)' : 'rgba(255,255,255,0.07)'}`, transition: 'border-color 0.3s' }}>
          <div style={{ fontFamily: MONO, fontSize: 9.5, color: 'rgba(255,255,255,0.32)', textTransform: 'uppercase', letterSpacing: '0.1em', marginBottom: 12 }}>Frame Metadata</div>
          {curFrame && ([
            ['Frame',      String(curFrame.idx)],
            ['Timestamp',  curFrame.ts.slice(11)],
            ['Occupancy',  curFrame.occupancy ? '1 — occupied' : '0 — empty'],
            ['Activity',   curFrame.activity.toFixed(2)],
            ['Points',     String(curFrame.points.length)],
            ['Max |vel|',  Math.max(...curFrame.points.map(p => Math.abs(p.v))).toFixed(3) + ' m/s'],
            ['Min range',  Math.min(...curFrame.points.map(p => p.r)).toFixed(2) + ' m'],
          ] as [string,string][]).map(([k, v]) => (
            <div key={k} style={{ display: 'flex', justifyContent: 'space-between', padding: '4px 0', borderBottom: '1px solid rgba(255,255,255,0.04)' }}>
              <span style={{ fontFamily: MONO, fontSize: 9.5, color: 'rgba(255,255,255,0.35)' }}>{k}</span>
              <span style={{ fontFamily: MONO, fontSize: 9.5, color: isFall && k === 'Max |vel|' ? '#EF4444' : 'rgba(255,255,255,0.7)' }}>{v}</span>
            </div>
          ))}
          {isFall && (
            <div style={{ marginTop: 10, padding: '8px 10px', borderRadius: 7, background: 'rgba(239,68,68,0.1)', border: '1px solid rgba(239,68,68,0.25)' }}>
              <div style={{ fontFamily: MONO, fontSize: 9, color: '#EF4444' }}>FALL THRESHOLD CROSSED</div>
              <div style={{ fontFamily: MONO, fontSize: 8.5, color: 'rgba(239,68,68,0.65)', marginTop: 3 }}>|vel| {'>'} 1.5 m/s · 5 points flagged</div>
            </div>
          )}
        </div>

        {/* UART frame bytes */}
        <div style={{ background: '#07101f', borderRadius: 14, padding: '14px 16px', border: '1px solid rgba(255,255,255,0.07)', flex: 1 }}>
          <div style={{ fontFamily: MONO, fontSize: 9.5, color: 'rgba(255,255,255,0.32)', textTransform: 'uppercase', letterSpacing: '0.1em', marginBottom: 10 }}>UART Frame (TLV)</div>
          {curFrame && (
            <div style={{ fontFamily: MONO, fontSize: 9, lineHeight: 2, color: 'rgba(255,255,255,0.5)' }}>
              <div><span style={{ color: '#60A5FA' }}>42 61 04 FF</span> <span style={{ color: 'rgba(255,255,255,0.25)' }}>/* magic */</span></div>
              <div><span style={{ color: '#8B5CF6' }}>{curFrame.frameBytes}</span> <span style={{ color: 'rgba(255,255,255,0.25)' }}>/* frame# */</span></div>
              <div><span style={{ color: isFall ? '#EF4444' : '#22C55E' }}>{String(curFrame.points.length).padStart(2,'0')} 00 00 00</span> <span style={{ color: 'rgba(255,255,255,0.25)' }}>/* n_pts */</span></div>
              <div style={{ color: 'rgba(255,255,255,0.2)' }}>{'01 00 00 00'} <span style={{ color: 'rgba(255,255,255,0.18)' }}>/* TLV type */</span></div>
              <div style={{ color: 'rgba(255,255,255,0.18)' }}>{'...'}</div>
              {isFall && (
                <div style={{ marginTop: 6, padding: '6px 8px', borderRadius: 5, background: 'rgba(239,68,68,0.08)', border: '1px solid rgba(239,68,68,0.2)' }}>
                  <span style={{ color: '#EF4444' }}>⚠ CFAR detection: velocity threshold exceeded</span>
                </div>
              )}
            </div>
          )}
        </div>
      </div>
    </div>
  );
}

// ── §19 Network Topology Map ──────────────────────────────────────────────────
type NetPhase = 'dev-iot' | 'iot-lambda' | 'lambda-s3' | 'lambda-athena' | 'athena-ella';
interface NetPacket { id: number; phase: NetPhase; t: number; devId: string; color: string; startTime: number; duration: number; }

const TOPO_N = {
  iotcore: { x: 200, y: 180 },
  lambda:  { x: 372, y: 180 },
  s3:      { x: 532, y: 118 },
  athena:  { x: 532, y: 245 },
  ella:    { x: 704, y: 180 },
} as const;

const TOPO_COLORS: Record<NetPhase, string> = {
  'dev-iot':       '#06B6D4',
  'iot-lambda':    '#0071E3',
  'lambda-s3':     '#F59E0B',
  'lambda-athena': '#8B5CF6',
  'athena-ella':   '#22C55E',
};

const TOPO_DURATIONS: Record<NetPhase, number> = {
  'dev-iot':       1200,
  'iot-lambda':     580,
  'lambda-s3':      420,
  'lambda-athena':  540,
  'athena-ella':    370,
};

function topoDevicePos(id: string): { x: number; y: number } {
  const [room, zone] = id.split('-');
  const ri = parseInt(room) - 301;
  const zi = zone === 'A' ? 0 : zone === 'B' ? 1 : 2;
  return { x: 18 + zi * 24, y: 24 + ri * 29 };
}

function topoPacketPos(p: NetPacket): { x: number; y: number } {
  const src = topoDevicePos(p.devId);
  const N   = TOPO_N;
  const t   = p.t;
  function lerp2(ax: number, ay: number, bx: number, by: number) {
    return { x: ax + (bx - ax) * t, y: ay + (by - ay) * t };
  }
  if (p.phase === 'dev-iot') {
    const u = 1 - t;
    const cp1x = src.x + 60, cp1y = src.y;
    const cp2x = N.iotcore.x - 52, cp2y = N.iotcore.y;
    return {
      x: u*u*u*src.x      + 3*u*u*t*cp1x + 3*u*t*t*cp2x + t*t*t*N.iotcore.x,
      y: u*u*u*src.y      + 3*u*u*t*cp1y + 3*u*t*t*cp2y + t*t*t*N.iotcore.y,
    };
  }
  if (p.phase === 'iot-lambda')    return lerp2(N.iotcore.x, N.iotcore.y, N.lambda.x,  N.lambda.y);
  if (p.phase === 'lambda-s3')     return lerp2(N.lambda.x,  N.lambda.y,  N.s3.x,      N.s3.y);
  if (p.phase === 'lambda-athena') return lerp2(N.lambda.x,  N.lambda.y,  N.athena.x,  N.athena.y);
  return lerp2(N.athena.x, N.athena.y, N.ella.x, N.ella.y); // athena-ella
}

function drawTopoMap(ctx: CanvasRenderingContext2D, W: number, H: number, packets: NetPacket[], deviceStates: Record<string, DeviceState>) {
  ctx.clearRect(0, 0, W, H);
  ctx.fillStyle = '#07101f';
  ctx.fillRect(0, 0, W, H);

  const N = TOPO_N;

  // Layer bands
  ([
    [0,   100, 'rgba(6,182,212,0.04)'],
    [100, 292, 'rgba(0,113,227,0.04)'],
    [292, 458, 'rgba(139,92,246,0.04)'],
    [458, 624, 'rgba(245,158,11,0.04)'],
    [624, W,   'rgba(34,197,94,0.04)'],
  ] as [number,number,string][]).forEach(([x1,x2,c]) => { ctx.fillStyle=c; ctx.fillRect(x1,0,x2-x1,H); });

  // Dividers
  ctx.strokeStyle = 'rgba(255,255,255,0.05)';
  ctx.lineWidth = 1;
  [100, 292, 458, 624].forEach(x => { ctx.beginPath(); ctx.moveTo(x,18); ctx.lineTo(x,H-6); ctx.stroke(); });

  // Layer labels
  ctx.fillStyle = 'rgba(255,255,255,0.22)';
  ctx.font = '9px monospace';
  ctx.textAlign = 'center';
  ([
    [50,  'Devices'],
    [196, 'IoT Core'],
    [375, 'Lambda'],
    [541, 'Storage'],
    [712, 'ellamemory'],
  ] as [number,string][]).forEach(([x, l]) => ctx.fillText(l, x, 13));

  // Faint bezier traces for online devices
  ctx.lineWidth = 0.7;
  ALL_DEVICE_IDS.forEach(id => {
    if ((deviceStates[id] ?? 'unprovisioned') !== 'online') return;
    const src = topoDevicePos(id);
    ctx.strokeStyle = 'rgba(6,182,212,0.055)';
    ctx.beginPath();
    ctx.moveTo(src.x, src.y);
    ctx.bezierCurveTo(src.x+60, src.y, N.iotcore.x-52, N.iotcore.y, N.iotcore.x-42, N.iotcore.y);
    ctx.stroke();
  });

  // Cloud edges
  ctx.strokeStyle = 'rgba(255,255,255,0.08)';
  ctx.lineWidth = 1;
  ([
    [N.iotcore.x+42, N.iotcore.y, N.lambda.x-37,  N.lambda.y ],
    [N.lambda.x+37,  N.lambda.y,  N.s3.x-31,      N.s3.y     ],
    [N.lambda.x+37,  N.lambda.y,  N.athena.x-37,  N.athena.y ],
    [N.athena.x+37,  N.athena.y,  N.ella.x-43,    N.ella.y   ],
  ] as [number,number,number,number][]).forEach(([x1,y1,x2,y2]) => {
    ctx.beginPath(); ctx.moveTo(x1,y1); ctx.lineTo(x2,y2); ctx.stroke();
  });

  // Device nodes
  ALL_DEVICE_IDS.forEach(id => {
    const pos   = topoDevicePos(id);
    const state = deviceStates[id] ?? 'unprovisioned';
    const color = state==='online' ? '#06B6D4' : state==='booting' ? '#3B82F6' : 'rgba(255,255,255,0.1)';
    const r     = state==='online' ? 3.5 : state==='booting' ? 3 : 2;
    ctx.beginPath(); ctx.arc(pos.x, pos.y, r, 0, Math.PI*2);
    ctx.fillStyle = color; ctx.fill();
  });

  // Cloud nodes
  function drawNode(x: number, y: number, w: number, h: number, label: string, color: string) {
    ctx.fillStyle = color+'1a';
    roundRect(ctx, x-w/2, y-h/2, w, h, 8); ctx.fill();
    ctx.strokeStyle = color+'80'; ctx.lineWidth = 1;
    roundRect(ctx, x-w/2, y-h/2, w, h, 8); ctx.stroke();
    ctx.fillStyle = color; ctx.font = '10px monospace'; ctx.textAlign = 'center';
    ctx.fillText(label, x, y+3.5);
  }
  drawNode(N.iotcore.x, N.iotcore.y, 84, 34, 'IoT Core',   '#0071E3');
  drawNode(N.lambda.x,  N.lambda.y,  74, 34, 'Lambda',     '#8B5CF6');
  drawNode(N.s3.x,      N.s3.y,      62, 30, 'S3',         '#F59E0B');
  drawNode(N.athena.x,  N.athena.y,  72, 30, 'Athena',     '#0071E3');
  drawNode(N.ella.x,    N.ella.y,    88, 34, 'ellamemory', '#22C55E');

  // Packets
  packets.forEach(p => {
    const pos = topoPacketPos(p);
    ctx.beginPath(); ctx.arc(pos.x, pos.y, 7, 0, Math.PI*2);
    ctx.fillStyle = p.color+'22'; ctx.fill();
    ctx.beginPath(); ctx.arc(pos.x, pos.y, 3.5, 0, Math.PI*2);
    ctx.fillStyle = p.color; ctx.fill();
  });
}

function NetworkTopoMap({ deviceStates, mqttActive }: { deviceStates: Record<string, DeviceState>; mqttActive: boolean }) {
  const canvasRef   = useRef<HTMLCanvasElement | null>(null);
  const rafRef      = useRef<number | null>(null);
  const packetsRef  = useRef<NetPacket[]>([]);
  const pidRef      = useRef(0);
  const dsRef2      = useRef(deviceStates);
  useEffect(() => { dsRef2.current = deviceStates; }, [deviceStates]);

  useEffect(() => {
    const canvas = canvasRef.current!;
    if (!canvas) return;
    const ctx = canvas.getContext('2d')!;
    if (!ctx) return;

    function nextPhase(p: NetPacket, now: number): NetPacket[] {
      function mk(phase: NetPhase): NetPacket {
        return { id: ++pidRef.current, phase, t: 0, devId: p.devId, color: TOPO_COLORS[phase], startTime: now, duration: TOPO_DURATIONS[phase] };
      }
      if (p.phase === 'dev-iot')       return [mk('iot-lambda')];
      if (p.phase === 'iot-lambda')    return [mk('lambda-s3'), mk('lambda-athena')];
      if (p.phase === 'lambda-athena') return [mk('athena-ella')];
      return [];
    }

    function loop(now: number) {
      const spawn: NetPacket[] = [];
      packetsRef.current = packetsRef.current.filter(p => {
        p.t = Math.min((now - p.startTime) / p.duration, 1);
        if (p.t >= 1) { spawn.push(...nextPhase(p, now)); return false; }
        return true;
      });
      packetsRef.current.push(...spawn);
      drawTopoMap(ctx, canvas.width, canvas.height, packetsRef.current, dsRef2.current);
      rafRef.current = requestAnimationFrame(loop);
    }
    rafRef.current = requestAnimationFrame(loop);
    return () => { if (rafRef.current) cancelAnimationFrame(rafRef.current); };
  }, []); // eslint-disable-line react-hooks/exhaustive-deps

  useEffect(() => {
    if (!mqttActive) { packetsRef.current = []; return; }
    const iv = setInterval(() => {
      const online = Object.entries(dsRef2.current).filter(([,s]) => s==='online').map(([id])=>id);
      if (!online.length) return;
      const devId = online[Math.floor(Math.random()*online.length)];
      const now = performance.now();
      packetsRef.current.push({ id: ++pidRef.current, phase: 'dev-iot', t: 0, devId, color: TOPO_COLORS['dev-iot'], startTime: now, duration: TOPO_DURATIONS['dev-iot'] });
    }, 480);
    return () => clearInterval(iv);
  }, [mqttActive]);

  const onlineCount = Object.values(deviceStates).filter(s => s==='online').length;

  return (
    <div>
      <div style={{ background: '#07101f', borderRadius: 16, overflow: 'hidden', border: '1px solid rgba(255,255,255,0.07)', aspectRatio: '800/360' }}>
        <canvas ref={canvasRef} width={800} height={360} style={{ width: '100%', height: '100%', display: 'block' }} />
      </div>
      <div style={{ display: 'flex', gap: 20, marginTop: 12, flexWrap: 'wrap', alignItems: 'center' }}>
        {[
          { color: '#06B6D4', label: `${onlineCount}/36 devices online` },
          { color: '#0071E3', label: 'IoT Core / Athena' },
          { color: '#8B5CF6', label: 'Lambda' },
          { color: '#F59E0B', label: 'S3' },
          { color: '#22C55E', label: 'ellamemory' },
        ].map(l => (
          <div key={l.label} style={{ display: 'flex', alignItems: 'center', gap: 6 }}>
            <span style={{ width: 8, height: 8, borderRadius: '50%', background: l.color, display: 'inline-block', flexShrink: 0 }} />
            <span style={{ fontFamily: MONO, fontSize: 9.5, color: C.text4 }}>{l.label}</span>
          </div>
        ))}
        {!mqttActive && <span style={{ fontFamily: MONO, fontSize: 9.5, color: C.text4, marginLeft: 'auto' }}>Boot a device to activate packet flow →</span>}
      </div>
    </div>
  );
}

// ── §20 CFAR Algorithm Tuner ──────────────────────────────────────────────────
const RANGE_PROFILE: readonly number[] = (() => {
  const bins = Array.from({ length: 64 }, (_, i) =>
    parseFloat((11 + Math.sin(i * 2.3) * 1.8 + Math.sin(i * 5.7) * 0.9).toFixed(1))
  );
  bins[24] = 29; bins[25] = 25; bins[26] = 19;
  bins[42] = 23; bins[43] = 20;
  bins[9]  = 15.5; bins[10] = 17; bins[11] = 15.8;
  return bins;
})();

function computeCFAR(profile: readonly number[], trainN: number, guardN: number, alpha: number): { threshold: number[]; detections: number[] } {
  const threshold: number[] = [];
  const detections: number[] = [];
  for (let cut = 0; cut < profile.length; cut++) {
    const samples: number[] = [];
    for (let k = 1; k <= guardN + trainN; k++) {
      if (k > guardN) {
        if (cut - k >= 0)              samples.push(profile[cut - k]);
        if (cut + k < profile.length)  samples.push(profile[cut + k]);
      }
    }
    const noiseEst = samples.length > 0 ? samples.reduce((s,v) => s+v, 0) / samples.length : 0;
    const thr = noiseEst * alpha;
    threshold.push(thr);
    if (profile[cut] > thr) detections.push(cut);
  }
  return { threshold, detections };
}

function drawCFAR(ctx: CanvasRenderingContext2D, W: number, H: number, threshold: number[], detections: number[], trainN: number, guardN: number, scanPos: number | null) {
  const profile = RANGE_PROFILE;
  ctx.clearRect(0, 0, W, H);
  ctx.fillStyle = '#07101f'; ctx.fillRect(0, 0, W, H);

  const PAD = { l: 36, r: 12, t: 12, b: 28 };
  const pw = W - PAD.l - PAD.r;
  const ph = H - PAD.t - PAD.b;
  const N  = profile.length;
  const BW = pw / N;
  const DB = 34;

  // Grid
  ctx.strokeStyle = 'rgba(255,255,255,0.04)'; ctx.lineWidth = 1;
  for (let db = 0; db <= 30; db += 5) {
    const y = PAD.t + ph * (1 - db / DB);
    ctx.beginPath(); ctx.moveTo(PAD.l, y); ctx.lineTo(PAD.l+pw, y); ctx.stroke();
    ctx.fillStyle = 'rgba(255,255,255,0.25)'; ctx.font = '9px monospace'; ctx.textAlign = 'right';
    ctx.fillText(String(db), PAD.l-4, y+3);
  }

  // Scan window
  if (scanPos !== null) {
    for (let k = 1; k <= guardN + trainN; k++) {
      const isG = k <= guardN;
      ctx.fillStyle = isG ? 'rgba(245,158,11,0.14)' : 'rgba(96,165,250,0.11)';
      if (scanPos-k >= 0) ctx.fillRect(PAD.l+(scanPos-k)*BW, PAD.t, BW, ph);
      if (scanPos+k <  N) ctx.fillRect(PAD.l+(scanPos+k)*BW, PAD.t, BW, ph);
    }
    ctx.fillStyle = 'rgba(255,255,255,0.11)';
    ctx.fillRect(PAD.l+scanPos*BW, PAD.t, BW, ph);
  }

  // Detection backgrounds
  detections.forEach(d => { ctx.fillStyle='rgba(34,197,94,0.1)'; ctx.fillRect(PAD.l+d*BW, PAD.t, BW, ph); });

  // Bars
  for (let i = 0; i < N; i++) {
    const bh = (profile[i] / DB) * ph;
    ctx.fillStyle = detections.includes(i) ? 'rgba(34,197,94,0.75)' : 'rgba(255,255,255,0.28)';
    ctx.fillRect(PAD.l+i*BW+1, PAD.t+ph-bh, BW-2, bh);
  }

  // CFAR threshold line
  ctx.strokeStyle = 'rgba(239,68,68,0.88)'; ctx.lineWidth = 1.5;
  ctx.beginPath();
  threshold.forEach((v, i) => {
    const x = PAD.l + (i+0.5)*BW;
    const y = PAD.t + ph*(1 - Math.min(v, DB)/DB);
    i===0 ? ctx.moveTo(x,y) : ctx.lineTo(x,y);
  });
  ctx.stroke();

  // Axes
  ctx.strokeStyle = 'rgba(255,255,255,0.18)'; ctx.lineWidth = 1;
  ctx.beginPath();
  ctx.moveTo(PAD.l, PAD.t); ctx.lineTo(PAD.l, PAD.t+ph);
  ctx.moveTo(PAD.l, PAD.t+ph); ctx.lineTo(PAD.l+pw, PAD.t+ph);
  ctx.stroke();
  ctx.fillStyle = 'rgba(255,255,255,0.22)'; ctx.font = '9px monospace'; ctx.textAlign = 'center';
  for (let i = 0; i < N; i+=8) ctx.fillText(String(i), PAD.l+(i+0.5)*BW, PAD.t+ph+16);
  ctx.fillText('Range bin', PAD.l+pw/2, PAD.t+ph+26);
  ctx.textAlign = 'right'; ctx.fillText('Power (dB)', PAD.l-4, PAD.t);
}

function CFARTuner() {
  const [trainN,   setTrainN]   = useState(8);
  const [guardN,   setGuardN]   = useState(2);
  const [alpha,    setAlpha]    = useState(3.0);
  const [scanPos,  setScanPos]  = useState<number|null>(null);
  const [scanning, setScanning] = useState(false);
  const canvasRef = useRef<HTMLCanvasElement|null>(null);
  const scanIv    = useRef<ReturnType<typeof setInterval>|null>(null);

  const { threshold, detections } = useMemo(() => computeCFAR(RANGE_PROFILE, trainN, guardN, alpha), [trainN, guardN, alpha]);

  useEffect(() => {
    const canvas = canvasRef.current;
    if (!canvas) return;
    const ctx = canvas.getContext('2d');
    if (!ctx) return;
    drawCFAR(ctx, canvas.width, canvas.height, threshold, detections, trainN, guardN, scanPos);
  }, [threshold, detections, trainN, guardN, scanPos]);

  function toggleScan() {
    if (scanning) {
      setScanning(false);
      if (scanIv.current) { clearInterval(scanIv.current); scanIv.current = null; }
      setScanPos(null);
    } else {
      setScanning(true);
      let pos = 0; setScanPos(pos);
      scanIv.current = setInterval(() => {
        pos = (pos + 1) % RANGE_PROFILE.length;
        setScanPos(pos);
      }, 72);
    }
  }

  const REAL_TARGETS = [9, 10, 11, 24, 25, 26, 42, 43];
  const falseAlarms  = detections.filter(d => !REAL_TARGETS.includes(d)).length;

  return (
    <div style={{ background: '#07101f', borderRadius: 16, overflow: 'hidden', border: '1px solid rgba(255,255,255,0.07)' }}>
      <canvas ref={canvasRef} width={700} height={200} style={{ width: '100%', display: 'block' }} />
      <div style={{ padding: '14px 18px', borderTop: '1px solid rgba(255,255,255,0.07)' }}>
        <div style={{ display: 'grid', gridTemplateColumns: '1fr 1fr 1fr auto', gap: 20, alignItems: 'start' }}>
          {[
            { label: 'Training Cells', val: trainN, min:2,  max:16, step:1,   color:'#60A5FA', set: (v:number)=>setTrainN(v),          display: String(trainN) },
            { label: 'Guard Cells',    val: guardN, min:1,  max:4,  step:1,   color:'#F59E0B', set: (v:number)=>setGuardN(v),          display: String(guardN) },
            { label: 'Threshold α',   val: Math.round(alpha*10), min:15, max:60, step:1, color:'#EF4444', set:(v:number)=>setAlpha(v/10), display: alpha.toFixed(1) },
          ].map(s => (
            <div key={s.label}>
              <div style={{ fontFamily: MONO, fontSize: 9, color: 'rgba(255,255,255,0.32)', textTransform: 'uppercase', letterSpacing: '0.1em', marginBottom: 6 }}>
                {s.label}: <span style={{ color: s.color }}>{s.display}</span>
              </div>
              <input type="range" min={s.min} max={s.max} step={s.step} value={s.val}
                onChange={e => s.set(Number(e.target.value))}
                style={{ width: '100%', accentColor: s.color }} />
            </div>
          ))}
          <div style={{ paddingTop: 20 }}>
            <button onClick={toggleScan}
              style={{ fontFamily: MONO, fontSize: 10, padding: '8px 14px', borderRadius: 8, cursor: 'pointer', whiteSpace: 'nowrap', background: scanning ? 'rgba(96,165,250,0.12)' : 'rgba(255,255,255,0.06)', border: `1px solid ${scanning ? '#60A5FA' : 'rgba(255,255,255,0.1)'}`, color: scanning ? '#60A5FA' : 'rgba(255,255,255,0.5)' }}>
              {scanning ? '⏸ Stop' : '▶ Scan'}
            </button>
          </div>
        </div>
        <div style={{ display: 'flex', gap: 22, marginTop: 14, flexWrap: 'wrap' }}>
          {[
            { label: 'Detections',   value: String(detections.length),          color: '#22C55E' },
            { label: 'False alarms', value: String(falseAlarms),                 color: falseAlarms > 0 ? '#EF4444' : '#22C55E' },
            { label: 'Window',       value: `${2*(trainN+guardN)+1} bins`,       color: 'rgba(255,255,255,0.5)' },
            { label: 'Scan bin',     value: scanPos !== null ? `${scanPos}` : '—', color: '#60A5FA' },
          ].map(s => (
            <div key={s.label}>
              <div style={{ fontFamily: MONO, fontSize: 8.5, color: 'rgba(255,255,255,0.28)', textTransform: 'uppercase', letterSpacing: '0.08em', marginBottom: 2 }}>{s.label}</div>
              <div style={{ fontFamily: MONO, fontSize: 11.5, color: s.color }}>{s.value}</div>
            </div>
          ))}
          <div style={{ marginLeft: 'auto', display: 'flex', gap: 14, alignItems: 'center', flexWrap: 'wrap' }}>
            {[
              ['rgba(255,255,255,0.28)', 'Profile'],
              ['#EF4444',                'Threshold'],
              ['#22C55E',                'Detection'],
              ['#60A5FA',                'Training'],
              ['#F59E0B',                'Guard'],
            ].map(([c,l]) => (
              <div key={l} style={{ display: 'flex', alignItems: 'center', gap: 4 }}>
                <span style={{ width: 10, height: 3, background: c, display: 'inline-block', borderRadius: 1, flexShrink: 0 }} />
                <span style={{ fontFamily: MONO, fontSize: 8.5, color: 'rgba(255,255,255,0.28)' }}>{l}</span>
              </div>
            ))}
          </div>
        </div>
      </div>
    </div>
  );
}

// ── §21 Device Shadow Conflict Resolver ───────────────────────────────────────
interface ShadowState { fw_version: string; frame_rate_hz: number; range_m: number; sensitivity: string; clutter_rem: boolean; tx_antennas: number; }
interface ShadowFieldDef { key: keyof ShadowState; label: string; opts: (string|number|boolean)[]; editable: boolean; }

const SHADOW_DEFAULTS: ShadowState = { fw_version: '1.8.2', frame_rate_hz: 1, range_m: 4.5, sensitivity: 'medium', clutter_rem: true, tx_antennas: 2 };

const SHADOW_FIELDS: ShadowFieldDef[] = [
  { key: 'fw_version',    label: 'fw_version',    opts: ['1.8.2','2.1.4'],       editable: false },
  { key: 'frame_rate_hz', label: 'frame_rate_hz', opts: [1, 2, 5, 10],          editable: true  },
  { key: 'range_m',       label: 'range_m',       opts: [2.5, 4.5, 6.0],        editable: true  },
  { key: 'sensitivity',   label: 'sensitivity',   opts: ['low','medium','high'], editable: true  },
  { key: 'clutter_rem',   label: 'clutter_rem',   opts: [true, false],           editable: true  },
  { key: 'tx_antennas',   label: 'tx_antennas',   opts: [1, 2, 3],              editable: true  },
];

function parseOptVal(raw: string): string|number|boolean {
  if (raw === 'true') return true;
  if (raw === 'false') return false;
  const n = Number(raw);
  return !isNaN(n) && raw !== '' ? n : raw;
}

function ShadowConflictResolver({ deviceStates }: { deviceStates: Record<string, DeviceState> }) {
  const onlineIds = Object.entries(deviceStates).filter(([,s]) => s==='online').map(([id])=>id);
  const [selDevice,   setSelDevice]   = useState('');
  const [desired,     setDesired]     = useState<ShadowState>({ ...SHADOW_DEFAULTS });
  const [reported,    setReported]    = useState<ShadowState>({ ...SHADOW_DEFAULTS });
  const [reconciling, setReconciling] = useState(false);
  const [reconLog,    setReconLog]    = useState<string[]>([]);
  const reconTimers = useRef<ReturnType<typeof setTimeout>[]>([]);

  // eslint-disable-next-line react-hooks/exhaustive-deps
  useEffect(() => {
    if (onlineIds.length > 0 && !selDevice) setSelDevice(onlineIds[0]);
    if (onlineIds.length === 0) setSelDevice('');
  }, [onlineIds.join(',')]);

  const delta = useMemo(() => {
    const d: Partial<Record<keyof ShadowState, unknown>> = {};
    for (const k of Object.keys(desired) as (keyof ShadowState)[]) {
      if (String(desired[k]) !== String(reported[k])) d[k] = desired[k];
    }
    return d;
  }, [desired, reported]);

  const hasDelta = Object.keys(delta).length > 0;

  const RECON_MS = [0, 200, 700, 1500, 2400, 3100];

  function applyDelta() {
    if (reconciling || !hasDelta || !selDevice) return;
    reconTimers.current.forEach(t => clearTimeout(t));
    reconTimers.current = [];
    setReconLog([]);
    setReconciling(true);

    const steps: [number, string][] = [
      [RECON_MS[0], 'Shadow computed delta document'],
      [RECON_MS[1], `Published $aws/things/${selDevice}/shadow/update/delta`],
      [RECON_MS[2], `Device DEV-MOH-${selDevice} received delta`],
      [RECON_MS[3], 'Device applying config changes…'],
      [RECON_MS[4], 'Device published updated reported state'],
      [RECON_MS[5], 'Shadow reconciled — delta cleared'],
    ];

    steps.forEach(([ms, msg], i) => {
      const t = setTimeout(() => {
        setReconLog(prev => [...prev, msg]);
        if (i === steps.length - 1) {
          setReported(prev => ({ ...prev, ...desired }));
          setReconciling(false);
        }
      }, ms);
      reconTimers.current.push(t);
    });
  }

  function setDesiredField(key: keyof ShadowState, value: string|number|boolean) {
    setDesired(prev => ({ ...prev, [key]: value } as ShadowState));
  }

  function fmtVal(v: unknown): string {
    if (typeof v === 'boolean') return v ? 'true' : 'false';
    return String(v);
  }

  const panelStyle = (bg: string, border: string) => ({
    background: bg, borderRadius: 14, overflow: 'hidden' as const, border,
  });
  const headerStyle = (border: string) => ({
    padding: '10px 14px', borderBottom: border, display: 'flex', alignItems: 'center', gap: 6,
  });
  const rowStyle = { display: 'flex', justifyContent: 'space-between', alignItems: 'center', padding: '6px 0', borderBottom: '1px solid rgba(255,255,255,0.04)' };

  return (
    <div style={{ display: 'flex', flexDirection: 'column', gap: 16 }}>
      {/* Controls */}
      <div style={{ display: 'flex', alignItems: 'center', gap: 12, flexWrap: 'wrap' }}>
        {onlineIds.length === 0 ? (
          <div style={{ fontFamily: MONO, fontSize: 10.5, color: C.text4 }}>Boot a device to simulate shadow resolution</div>
        ) : (
          <>
            <span style={{ fontFamily: MONO, fontSize: 9.5, color: C.text4, textTransform: 'uppercase', letterSpacing: '0.1em' }}>Device Shadow:</span>
            <select value={selDevice} onChange={e => setSelDevice(e.target.value)}
              style={{ fontFamily: MONO, fontSize: 10.5, background: C.bg2, color: C.text, border: `1px solid ${C.line}`, borderRadius: 7, padding: '5px 10px' }}>
              {onlineIds.map(id => <option key={id} value={id}>DEV-MOH-{id}</option>)}
            </select>
          </>
        )}
        <div style={{ marginLeft: 'auto', display: 'flex', gap: 10, alignItems: 'center' }}>
          <span style={{ fontFamily: MONO, fontSize: 9.5, color: hasDelta ? C.amber : C.green }}>
            {hasDelta ? `${Object.keys(delta).length} field${Object.keys(delta).length > 1 ? 's' : ''} diverged` : 'In sync ✓'}
          </span>
          <button onClick={applyDelta} disabled={reconciling || !hasDelta || !selDevice}
            style={{
              fontFamily: SERIF, fontStyle: 'italic', fontWeight: 300, fontSize: 15,
              padding: '8px 22px', borderRadius: 9, cursor: (reconciling || !hasDelta || !selDevice) ? 'default' : 'pointer',
              background: reconciling ? 'rgba(0,113,227,0.1)' : !hasDelta ? 'rgba(34,197,94,0.1)' : C.navy,
              color: reconciling ? C.blue : !hasDelta ? C.green : '#fff',
              border: `1.5px solid ${reconciling ? C.blue : !hasDelta ? C.green : C.navy}`,
              transition: 'all 0.2s', opacity: (!hasDelta || !selDevice) ? 0.45 : 1,
            }}>
            {reconciling ? 'Reconciling…' : !hasDelta ? 'In Sync ✓' : 'Apply Delta'}
          </button>
        </div>
      </div>

      {/* Three panels */}
      <div style={{ display: 'grid', gridTemplateColumns: '1fr 1fr 1fr', gap: 14 }}>
        {/* Desired */}
        <div style={panelStyle('#07101f', '1px solid rgba(255,255,255,0.07)')}>
          <div style={headerStyle('1px solid rgba(255,255,255,0.07)')}>
            <span style={{ fontFamily: MONO, fontSize: 9.5, color: '#60A5FA', textTransform: 'uppercase', letterSpacing: '0.1em' }}>Desired</span>
            <span style={{ fontFamily: MONO, fontSize: 8.5, color: 'rgba(255,255,255,0.25)' }}>· cloud intent</span>
          </div>
          <div style={{ padding: '10px 14px' }}>
            {SHADOW_FIELDS.map(f => (
              <div key={f.key} style={rowStyle}>
                <span style={{ fontFamily: MONO, fontSize: 9.5, color: 'rgba(255,255,255,0.38)' }}>{f.label}</span>
                {f.editable ? (
                  <select value={fmtVal(desired[f.key])} onChange={e => setDesiredField(f.key, parseOptVal(e.target.value))}
                    style={{ fontFamily: MONO, fontSize: 9.5, background: 'rgba(255,255,255,0.07)', color: '#fff', border: '1px solid rgba(255,255,255,0.12)', borderRadius: 5, padding: '3px 7px' }}>
                    {f.opts.map(o => <option key={String(o)} value={String(o)}>{String(o)}</option>)}
                  </select>
                ) : (
                  <span style={{ fontFamily: MONO, fontSize: 9.5, color: 'rgba(255,255,255,0.65)' }}>{fmtVal(desired[f.key])}</span>
                )}
              </div>
            ))}
          </div>
        </div>

        {/* Delta */}
        <div style={panelStyle(hasDelta ? 'rgba(180,83,9,0.06)' : '#07101f', `1px solid ${hasDelta ? 'rgba(180,83,9,0.35)' : 'rgba(255,255,255,0.07)'}`)}>
          <div style={headerStyle(`1px solid ${hasDelta ? 'rgba(180,83,9,0.2)' : 'rgba(255,255,255,0.07)'}`)}>
            <span style={{ fontFamily: MONO, fontSize: 9.5, color: hasDelta ? C.amber : 'rgba(255,255,255,0.28)', textTransform: 'uppercase', letterSpacing: '0.1em' }}>Delta</span>
            <span style={{ fontFamily: MONO, fontSize: 8.5, color: 'rgba(255,255,255,0.25)' }}>· pending changes</span>
          </div>
          <div style={{ padding: '10px 14px' }}>
            {!hasDelta && <div style={{ textAlign: 'center', padding: '18px 0', fontFamily: MONO, fontSize: 9.5, color: 'rgba(255,255,255,0.18)' }}>empty — all fields in sync</div>}
            {SHADOW_FIELDS.map(f => {
              const inDelta = f.key in delta;
              if (!inDelta) return null;
              return (
                <div key={f.key} style={{ ...rowStyle, borderBottom: '1px solid rgba(180,83,9,0.15)' }}>
                  <span style={{ fontFamily: MONO, fontSize: 9.5, color: C.amber }}>{f.label}</span>
                  <span style={{ fontFamily: MONO, fontSize: 9.5, color: '#fff', fontWeight: 500 }}>{fmtVal(delta[f.key])}</span>
                </div>
              );
            })}
          </div>
        </div>

        {/* Reported */}
        <div style={panelStyle('#07101f', '1px solid rgba(255,255,255,0.07)')}>
          <div style={headerStyle('1px solid rgba(255,255,255,0.07)')}>
            <span style={{ fontFamily: MONO, fontSize: 9.5, color: '#22C55E', textTransform: 'uppercase', letterSpacing: '0.1em' }}>Reported</span>
            <span style={{ fontFamily: MONO, fontSize: 8.5, color: 'rgba(255,255,255,0.25)' }}>· device state</span>
          </div>
          <div style={{ padding: '10px 14px' }}>
            {SHADOW_FIELDS.map(f => {
              const diverged = String(desired[f.key]) !== String(reported[f.key]);
              return (
                <div key={f.key} style={rowStyle}>
                  <span style={{ fontFamily: MONO, fontSize: 9.5, color: 'rgba(255,255,255,0.38)' }}>{f.label}</span>
                  <span style={{ fontFamily: MONO, fontSize: 9.5, color: diverged ? 'rgba(245,158,11,0.85)' : '#22C55E', transition: 'color 0.5s' }}>
                    {fmtVal(reported[f.key])}
                  </span>
                </div>
              );
            })}
          </div>
        </div>
      </div>

      {/* Reconciliation log */}
      {reconLog.length > 0 && (
        <div style={{ background: '#07101f', borderRadius: 12, padding: '12px 16px', border: '1px solid rgba(255,255,255,0.07)' }}>
          <div style={{ fontFamily: MONO, fontSize: 9, color: 'rgba(255,255,255,0.28)', textTransform: 'uppercase', letterSpacing: '0.1em', marginBottom: 8 }}>Reconciliation Log</div>
          {reconLog.map((msg, i) => (
            <div key={i} style={{ fontFamily: MONO, fontSize: 10.5, lineHeight: 2, display: 'flex', gap: 12, alignItems: 'baseline', color: i === reconLog.length - 1 && !reconciling ? '#22C55E' : 'rgba(255,255,255,0.55)' }}>
              <span style={{ fontFamily: MONO, fontSize: 9, color: 'rgba(255,255,255,0.22)', flexShrink: 0, minWidth: 48 }}>t+{RECON_MS[i]}ms</span>
              {msg}
            </div>
          ))}
        </div>
      )}
    </div>
  );
}

// ── §22 Certificate Manager ───────────────────────────────────────────────────
interface CertRec {
  devId: string; arn: string;
  status: 'ACTIVE' | 'EXPIRING' | 'REVOKED';
  issuedMs: number; expiresMs: number; lastRotatedMs: number;
}
const CERT_DATA: CertRec[] = ALL_DEVICE_IDS.map((id, i) => {
  const seed = id.charCodeAt(0) + id.charCodeAt(id.length - 1) + i * 17;
  const issued = new Date('2025-09-01').getTime() + (seed % 60) * 86400000;
  const days = i < 3 ? 40 + (seed % 50) : i < 6 ? 75 + (seed % 14) : 1095;
  const expires = issued + days * 86400000;
  const daysLeft = (expires - Date.now()) / 86400000;
  const status: CertRec['status'] = daysLeft < 0 ? 'REVOKED' : daysLeft < 90 ? 'EXPIRING' : 'ACTIVE';
  const hex = ((seed * 7919 + i * 31337) >>> 0).toString(16).padStart(8, '0');
  return { devId: id, arn: `arn:aws:iot:us-east-1:741448953538:cert/${hex}${i.toString(16).padStart(4,'0')}`, status, issuedMs: issued, expiresMs: expires, lastRotatedMs: issued + (seed % 30) * 86400000 };
});

const ROT_STEPS = ['Generating key pair', 'Signing CSR with CA', 'Registering with IoT Core', 'Activating certificate'];

function CertManager() {
  const [certs, setCerts] = useState<CertRec[]>(CERT_DATA);
  const [rotating, setRotating] = useState<Record<string, number>>({}); // devId → step index
  const [filter, setFilter] = useState<'ALL'|'ACTIVE'|'EXPIRING'|'REVOKED'>('ALL');
  const [page, setPage] = useState(0);
  const PER = 9;

  function rotateCert(devId: string) {
    if (rotating[devId] !== undefined) return;
    setRotating(r => ({ ...r, [devId]: 0 }));
    const advance = (step: number) => {
      if (step >= ROT_STEPS.length) {
        setRotating(r => { const n = { ...r }; delete n[devId]; return n; });
        setCerts(prev => prev.map(c => c.devId !== devId ? c : {
          ...c, status: 'ACTIVE' as const,
          issuedMs: Date.now(), expiresMs: Date.now() + 1095 * 86400000, lastRotatedMs: Date.now(),
          arn: c.arn.slice(0, -12) + Math.floor(Math.random() * 0xffffffff).toString(16).padStart(8,'0') + 'ffff',
        }));
        return;
      }
      setRotating(r => ({ ...r, [devId]: step }));
      setTimeout(() => advance(step + 1), 650);
    };
    advance(0);
  }

  function batchRotateExpiring() {
    certs.filter(c => c.status === 'EXPIRING').forEach(c => rotateCert(c.devId));
  }

  const filtered = certs.filter(c => filter === 'ALL' || c.status === filter);
  const paged = filtered.slice(page * PER, page * PER + PER);
  const expCount = certs.filter(c => c.status === 'EXPIRING').length;
  const revCount = certs.filter(c => c.status === 'REVOKED').length;
  const fmt = (ms: number) => new Date(ms).toISOString().slice(0, 10);
  const daysLeft = (ms: number) => Math.ceil((ms - Date.now()) / 86400000);

  const STATUS_COLOR: Record<string, string> = { ACTIVE: '#34C759', EXPIRING: '#FF9F0A', REVOKED: '#FF453A' };
  const TAB_LABELS: Array<'ALL'|'ACTIVE'|'EXPIRING'|'REVOKED'> = ['ALL','ACTIVE','EXPIRING','REVOKED'];

  return (
    <div style={{ background: '#07101f', borderRadius: 12, padding: 24, fontFamily: MONO }}>
      <div style={{ display: 'flex', gap: 24, marginBottom: 20, flexWrap: 'wrap', alignItems: 'center' }}>
        {[{ label: 'Total', val: certs.length, color: '#8E8E93' }, { label: 'Active', val: certs.filter(c=>c.status==='ACTIVE').length, color: '#34C759' }, { label: 'Expiring', val: expCount, color: '#FF9F0A' }, { label: 'Revoked', val: revCount, color: '#FF453A' }].map(m => (
          <div key={m.label} style={{ textAlign: 'center' }}>
            <div style={{ fontSize: 28, fontFamily: SERIF, fontWeight: 700, color: m.color }}>{m.val}</div>
            <div style={{ fontSize: 11, color: '#8E8E93', textTransform: 'uppercase', letterSpacing: '0.08em' }}>{m.label}</div>
          </div>
        ))}
        {expCount > 0 && (
          <button onClick={batchRotateExpiring} style={{ marginLeft: 'auto', background: '#FF9F0A22', border: '1px solid #FF9F0A66', borderRadius: 6, padding: '6px 14px', color: '#FF9F0A', fontFamily: MONO, fontSize: 12, cursor: 'pointer' }}>
            Rotate all expiring ({expCount})
          </button>
        )}
      </div>
      <div style={{ display: 'flex', gap: 4, marginBottom: 16 }}>
        {TAB_LABELS.map(t => (
          <button key={t} onClick={() => { setFilter(t); setPage(0); }} style={{ padding: '4px 12px', borderRadius: 6, border: 'none', fontFamily: MONO, fontSize: 11, cursor: 'pointer', background: filter === t ? '#0A84FF22' : 'transparent', color: filter === t ? '#0A84FF' : '#636366' }}>{t}</button>
        ))}
      </div>
      <div style={{ overflowX: 'auto' }}>
        <table style={{ width: '100%', borderCollapse: 'collapse', fontSize: 12 }}>
          <thead>
            <tr style={{ color: '#636366', borderBottom: '1px solid #1C2A3A' }}>
              {['Device','ARN (truncated)','Status','Days Left','Issued','Last Rotated','Action'].map(h => (
                <th key={h} style={{ padding: '6px 10px', textAlign: 'left', fontWeight: 400 }}>{h}</th>
              ))}
            </tr>
          </thead>
          <tbody>
            {paged.map(c => {
              const step = rotating[c.devId];
              const isRot = step !== undefined;
              return (
                <tr key={c.devId} style={{ borderBottom: '1px solid #111D2A' }}>
                  <td style={{ padding: '7px 10px', color: '#E5E7EB', fontWeight: 600 }}>{c.devId}</td>
                  <td style={{ padding: '7px 10px', color: '#636366', maxWidth: 200, overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap' }}>…{c.arn.slice(-24)}</td>
                  <td style={{ padding: '7px 10px' }}>
                    <span style={{ padding: '2px 8px', borderRadius: 4, background: STATUS_COLOR[c.status] + '22', color: STATUS_COLOR[c.status], fontSize: 11 }}>{c.status}</span>
                  </td>
                  <td style={{ padding: '7px 10px', color: daysLeft(c.expiresMs) < 90 ? '#FF9F0A' : '#8E8E93' }}>{daysLeft(c.expiresMs) < 0 ? '—' : daysLeft(c.expiresMs) + 'd'}</td>
                  <td style={{ padding: '7px 10px', color: '#8E8E93' }}>{fmt(c.issuedMs)}</td>
                  <td style={{ padding: '7px 10px', color: '#8E8E93' }}>{fmt(c.lastRotatedMs)}</td>
                  <td style={{ padding: '7px 10px' }}>
                    {isRot ? (
                      <span style={{ color: '#0A84FF', fontSize: 11 }}>⟳ {ROT_STEPS[step]}…</span>
                    ) : (
                      <button onClick={() => rotateCert(c.devId)} style={{ background: 'none', border: '1px solid #1C2A3A', borderRadius: 5, padding: '3px 10px', color: '#8E8E93', fontFamily: MONO, fontSize: 11, cursor: 'pointer' }}>Rotate</button>
                    )}
                  </td>
                </tr>
              );
            })}
          </tbody>
        </table>
      </div>
      {filtered.length > PER && (
        <div style={{ display: 'flex', justifyContent: 'flex-end', gap: 8, marginTop: 12 }}>
          <button onClick={() => setPage(p => Math.max(0, p-1))} disabled={page === 0} style={{ background: 'none', border: '1px solid #1C2A3A', borderRadius: 5, padding: '3px 10px', color: page===0?'#333':'#8E8E93', fontFamily: MONO, fontSize: 11, cursor: page===0?'default':'pointer' }}>Prev</button>
          <span style={{ color: '#636366', fontSize: 11, padding: '4px 8px' }}>{page+1}/{Math.ceil(filtered.length/PER)}</span>
          <button onClick={() => setPage(p => Math.min(Math.ceil(filtered.length/PER)-1, p+1))} disabled={page >= Math.ceil(filtered.length/PER)-1} style={{ background: 'none', border: '1px solid #1C2A3A', borderRadius: 5, padding: '3px 10px', color: page>=Math.ceil(filtered.length/PER)-1?'#333':'#8E8E93', fontFamily: MONO, fontSize: 11, cursor: page>=Math.ceil(filtered.length/PER)-1?'default':'pointer' }}>Next</button>
        </div>
      )}
    </div>
  );
}

// ── §23 Calibration Wizard ─────────────────────────────────────────────────────
const CAL_STEPS = [
  { id: 'noise',  label: 'Background Capture', desc: 'Capturing static noise floor — keep area clear for 10s' },
  { id: 'height', label: 'Height Calibration',  desc: 'Enter sensor mounting height and validate beam geometry' },
  { id: 'zones',  label: 'Zone Boundary',       desc: 'Click cells to define active detection zone' },
  { id: 'walk',   label: 'Walk Test',            desc: 'Simulating occupant movement — watch detection trigger' },
  { id: 'commit', label: 'Commit to Shadow',     desc: 'Writing calibration payload to AWS IoT Device Shadow' },
];

function CalibrationWizard() {
  const [step, setStep] = useState(0);
  const [height, setHeight] = useState(2.4);
  const [noiseProgress, setNoiseProgress] = useState(0);
  const [noiseRunning, setNoiseRunning] = useState(false);
  const [zoneCells, setZoneCells] = useState<boolean[][]>(() => Array.from({ length: 5 }, (_, r) => Array.from({ length: 7 }, (_, c) => r < 4 && c > 0 && c < 6)));
  const [walkPos, setWalkPos] = useState<{ x: number; y: number } | null>(null);
  const [detected, setDetected] = useState(false);
  const [commitStep, setCommitStep] = useState(-1);
  const [done, setDone] = useState(false);
  const noiseRef = useRef<HTMLCanvasElement | null>(null);
  const beamRef  = useRef<HTMLCanvasElement | null>(null);
  const noiseIv  = useRef<ReturnType<typeof setInterval> | null>(null);
  const walkIv   = useRef<ReturnType<typeof setInterval> | null>(null);

  useEffect(() => () => {
    if (noiseIv.current) clearInterval(noiseIv.current);
    if (walkIv.current) clearInterval(walkIv.current);
  }, []);

  function startNoise() {
    if (noiseRunning) return;
    setNoiseRunning(true);
    setNoiseProgress(0);
    let p = 0;
    noiseIv.current = setInterval(() => {
      p += 2;
      setNoiseProgress(p);
      if (noiseRef.current) {
        const ctx = noiseRef.current.getContext('2d')!;
        const W = noiseRef.current.width, H = noiseRef.current.height;
        ctx.fillStyle = '#07101f'; ctx.fillRect(0, 0, W, H);
        const bins = 64;
        for (let i = 0; i < bins; i++) {
          const noise = Math.random() * 0.15 * (1 - p / 100) + (p / 100) * (0.02 + 0.03 * Math.sin(i * 0.4));
          const h = noise * H * 3;
          const alpha = p > 80 ? 0.4 : 1;
          ctx.fillStyle = `rgba(6,182,212,${alpha})`;
          ctx.fillRect(i * (W / bins) + 1, H - h, W / bins - 2, h);
        }
        ctx.strokeStyle = p > 80 ? '#34C759' : '#0A84FF';
        ctx.lineWidth = 1.5;
        ctx.beginPath();
        for (let i = 0; i < bins; i++) {
          const baseline = (0.02 + 0.03 * Math.sin(i * 0.4)) * H * 3 * (p / 100);
          const x = i * (W / bins) + W / bins / 2;
          if (i === 0) ctx.moveTo(x, H - baseline); else ctx.lineTo(x, H - baseline);
        }
        ctx.stroke();
      }
      if (p >= 100) {
        clearInterval(noiseIv.current!);
        setNoiseRunning(false);
      }
    }, 100);
  }

  useEffect(() => {
    if (step !== 1 || !beamRef.current) return;
    const canvas = beamRef.current;
    const ctx = canvas.getContext('2d')!;
    const W = canvas.width, H = canvas.height;
    ctx.clearRect(0, 0, W, H);
    const cx = W / 2, top = 20;
    const halfAngle = Math.PI / 4;
    const reach = Math.min(height / 2.4, 1) * (H - 40);
    const gradient = ctx.createRadialGradient(cx, top, 0, cx, top, reach);
    gradient.addColorStop(0, 'rgba(10,132,255,0.5)');
    gradient.addColorStop(0.6, 'rgba(10,132,255,0.15)');
    gradient.addColorStop(1, 'rgba(10,132,255,0)');
    ctx.beginPath();
    ctx.moveTo(cx, top);
    ctx.lineTo(cx - reach * Math.tan(halfAngle), top + reach);
    ctx.lineTo(cx + reach * Math.tan(halfAngle), top + reach);
    ctx.closePath();
    ctx.fillStyle = gradient;
    ctx.fill();
    ctx.strokeStyle = '#0A84FF66';
    ctx.lineWidth = 1;
    ctx.stroke();
    ctx.fillStyle = '#0A84FF';
    ctx.beginPath(); ctx.arc(cx, top, 5, 0, Math.PI * 2); ctx.fill();
    ctx.fillStyle = '#8E8E93';
    ctx.font = `12px ${MONO}`;
    ctx.textAlign = 'center';
    ctx.fillText(`${height.toFixed(1)} m mounting height`, cx, top + reach + 18);
    ctx.fillText(`${(height * Math.tan(halfAngle) * 2).toFixed(1)} m floor coverage`, cx, top + reach + 34);
  }, [step, height]);

  function startWalk() {
    setDetected(false);
    let t = 0;
    const path = [
      { x: 0.15, y: 0.8 }, { x: 0.3, y: 0.6 }, { x: 0.5, y: 0.4 },
      { x: 0.7, y: 0.3 }, { x: 0.85, y: 0.5 }, { x: 0.7, y: 0.7 },
    ];
    walkIv.current = setInterval(() => {
      const pos = path[t % path.length];
      setWalkPos(pos);
      const col = Math.floor(pos.x * 7);
      const row = Math.floor(pos.y * 5);
      if (row >= 0 && row < 5 && col >= 0 && col < 7 && zoneCells[row][col]) setDetected(true);
      t++;
      if (t >= path.length * 2) clearInterval(walkIv.current!);
    }, 400);
  }

  const COMMIT_STEPS = ['Serializing calibration JSON', 'Connecting to IoT Core', 'Updating desired state', 'Confirmed reported state'];
  function startCommit() {
    setCommitStep(0);
    const advance = (s: number) => {
      if (s >= COMMIT_STEPS.length) { setDone(true); return; }
      setCommitStep(s);
      setTimeout(() => advance(s + 1), 700);
    };
    advance(0);
  }

  const calPayload = JSON.stringify({ mounting_height_m: height, zone_cells: zoneCells.map(row => row.map(v => v ? 1 : 0)), noise_floor: 'captured', fw_version: '1.8.2' }, null, 2);

  return (
    <div style={{ background: '#07101f', borderRadius: 12, padding: 24, fontFamily: MONO }}>
      <div style={{ display: 'flex', gap: 0, marginBottom: 24, borderBottom: '1px solid #1C2A3A' }}>
        {CAL_STEPS.map((s, i) => (
          <div key={s.id} style={{ flex: 1, padding: '8px 4px', borderBottom: `2px solid ${i === step ? '#0A84FF' : 'transparent'}`, textAlign: 'center', cursor: i <= step ? 'pointer' : 'default' }} onClick={() => i <= step && setStep(i)}>
            <div style={{ fontSize: 11, color: i < step ? '#34C759' : i === step ? '#0A84FF' : '#636366' }}>{i < step ? '✓' : String(i + 1)}</div>
            <div style={{ fontSize: 10, color: i === step ? '#E5E7EB' : '#636366', marginTop: 2 }}>{s.label}</div>
          </div>
        ))}
      </div>
      <div style={{ fontSize: 12, color: '#8E8E93', marginBottom: 16 }}>{CAL_STEPS[step].desc}</div>

      {step === 0 && (
        <div>
          <canvas ref={noiseRef} width={560} height={120} style={{ width: '100%', background: '#07101f', borderRadius: 8, marginBottom: 12, display: 'block' }} />
          <div style={{ display: 'flex', alignItems: 'center', gap: 16 }}>
            <div style={{ flex: 1, height: 6, background: '#1C2A3A', borderRadius: 3 }}><div style={{ width: `${noiseProgress}%`, height: '100%', background: noiseProgress === 100 ? '#34C759' : '#0A84FF', borderRadius: 3, transition: 'width 0.1s' }} /></div>
            <span style={{ fontSize: 12, color: '#8E8E93', minWidth: 40 }}>{noiseProgress}%</span>
            {noiseProgress === 100 ? (
              <button onClick={() => setStep(1)} style={{ background: '#34C75922', border: '1px solid #34C759', borderRadius: 6, padding: '6px 16px', color: '#34C759', fontFamily: MONO, fontSize: 12, cursor: 'pointer' }}>Next →</button>
            ) : (
              <button onClick={startNoise} disabled={noiseRunning} style={{ background: '#0A84FF22', border: '1px solid #0A84FF', borderRadius: 6, padding: '6px 16px', color: '#0A84FF', fontFamily: MONO, fontSize: 12, cursor: noiseRunning ? 'default' : 'pointer' }}>{noiseRunning ? 'Capturing…' : 'Start Capture'}</button>
            )}
          </div>
        </div>
      )}

      {step === 1 && (
        <div>
          <div style={{ display: 'flex', gap: 24, alignItems: 'flex-start' }}>
            <canvas ref={beamRef} width={280} height={200} style={{ width: 280, background: '#07101f', borderRadius: 8, border: '1px solid #1C2A3A' }} />
            <div style={{ flex: 1 }}>
              <label style={{ fontSize: 12, color: '#8E8E93', display: 'block', marginBottom: 8 }}>Mounting height: <span style={{ color: '#E5E7EB' }}>{height.toFixed(1)} m</span></label>
              <input type="range" min={1.8} max={3.2} step={0.1} value={height} onChange={e => setHeight(+e.target.value)} style={{ width: '100%', accentColor: '#0A84FF', marginBottom: 16 }} />
              <div style={{ fontSize: 11, color: '#636366', marginBottom: 16 }}>Typical ceiling mount: 2.2–2.8 m<br />Detection range: 4.5 m radius at floor level</div>
              <button onClick={() => setStep(2)} style={{ background: '#0A84FF22', border: '1px solid #0A84FF', borderRadius: 6, padding: '6px 16px', color: '#0A84FF', fontFamily: MONO, fontSize: 12, cursor: 'pointer' }}>Next →</button>
            </div>
          </div>
        </div>
      )}

      {step === 2 && (
        <div>
          <div style={{ display: 'grid', gridTemplateColumns: 'repeat(7, 1fr)', gap: 4, marginBottom: 16, maxWidth: 420 }}>
            {zoneCells.map((row, ri) => row.map((active, ci) => (
              <div key={`${ri}-${ci}`} onClick={() => setZoneCells(prev => prev.map((r, r2) => r.map((c, c2) => r2 === ri && c2 === ci ? !c : c)))}
                style={{ aspectRatio: '1', borderRadius: 4, background: active ? '#0A84FF33' : '#1C2A3A', border: `1px solid ${active ? '#0A84FF66' : '#263040'}`, cursor: 'pointer', transition: 'background 0.15s' }} />
            )))}
          </div>
          <div style={{ fontSize: 11, color: '#636366', marginBottom: 12 }}>{zoneCells.flat().filter(Boolean).length} of 35 cells active · click to toggle</div>
          <button onClick={() => setStep(3)} style={{ background: '#0A84FF22', border: '1px solid #0A84FF', borderRadius: 6, padding: '6px 16px', color: '#0A84FF', fontFamily: MONO, fontSize: 12, cursor: 'pointer' }}>Next →</button>
        </div>
      )}

      {step === 3 && (
        <div>
          <div style={{ position: 'relative', maxWidth: 420, marginBottom: 12 }}>
            <div style={{ display: 'grid', gridTemplateColumns: 'repeat(7, 1fr)', gap: 4 }}>
              {zoneCells.map((row, ri) => row.map((active, ci) => (
                <div key={`${ri}-${ci}`} style={{ aspectRatio: '1', borderRadius: 4, background: active ? '#0A84FF22' : '#1C2A3A', border: `1px solid ${active ? '#0A84FF44' : '#1C2A3A'}` }} />
              )))}
            </div>
            {walkPos && (
              <div style={{ position: 'absolute', top: `${walkPos.y * 100}%`, left: `${walkPos.x * 100}%`, transform: 'translate(-50%,-50%)', width: 14, height: 14, borderRadius: '50%', background: detected ? '#FF453A' : '#34C759', boxShadow: `0 0 12px ${detected ? '#FF453A' : '#34C759'}`, transition: 'all 0.35s', zIndex: 2 }} />
            )}
          </div>
          {detected && <div style={{ fontSize: 12, color: '#34C759', marginBottom: 8 }}>✓ Fall event detected in zone — detection confirmed</div>}
          <div style={{ display: 'flex', gap: 8 }}>
            <button onClick={startWalk} style={{ background: '#0A84FF22', border: '1px solid #0A84FF', borderRadius: 6, padding: '6px 16px', color: '#0A84FF', fontFamily: MONO, fontSize: 12, cursor: 'pointer' }}>Run Walk Test</button>
            {detected && <button onClick={() => setStep(4)} style={{ background: '#34C75922', border: '1px solid #34C759', borderRadius: 6, padding: '6px 16px', color: '#34C759', fontFamily: MONO, fontSize: 12, cursor: 'pointer' }}>Next →</button>}
          </div>
        </div>
      )}

      {step === 4 && (
        <div>
          {done ? (
            <div style={{ color: '#34C759', fontSize: 14 }}>✓ Calibration committed — device shadow updated successfully</div>
          ) : (
            <>
              <pre style={{ background: '#0C1117', border: '1px solid #1C2A3A', borderRadius: 8, padding: 14, fontSize: 11, color: '#8E8E93', overflowX: 'auto', marginBottom: 14 }}>{calPayload}</pre>
              {commitStep >= 0 && (
                <div style={{ marginBottom: 12 }}>
                  {COMMIT_STEPS.map((s, i) => (
                    <div key={s} style={{ fontSize: 12, color: i < commitStep ? '#34C759' : i === commitStep ? '#0A84FF' : '#636366', padding: '3px 0' }}>
                      {i < commitStep ? '✓' : i === commitStep ? '⟳' : '○'} {s}
                    </div>
                  ))}
                </div>
              )}
              <button onClick={startCommit} disabled={commitStep >= 0 && !done} style={{ background: '#0A84FF22', border: '1px solid #0A84FF', borderRadius: 6, padding: '6px 16px', color: '#0A84FF', fontFamily: MONO, fontSize: 12, cursor: 'pointer' }}>
                {commitStep === -1 ? 'Commit Calibration' : 'Committing…'}
              </button>
            </>
          )}
        </div>
      )}
    </div>
  );
}

// ── §24 Algorithm Performance ──────────────────────────────────────────────────
const ALGO_OPS = [
  { alpha: 1.5, tp: 98, fp: 26, fn: 2,  tn: 174 },
  { alpha: 2.0, tp: 96, fp: 18, fn: 4,  tn: 182 },
  { alpha: 2.5, tp: 94, fp: 12, fn: 6,  tn: 188 },
  { alpha: 3.0, tp: 89, fp: 7,  fn: 11, tn: 193 },
  { alpha: 4.0, tp: 82, fp: 4,  fn: 18, tn: 196 },
  { alpha: 6.0, tp: 70, fp: 1,  fn: 30, tn: 199 },
];
type AlgoOp = typeof ALGO_OPS[0];
const sens = (o: AlgoOp) => o.tp / (o.tp + o.fn);
const spec = (o: AlgoOp) => o.tn / (o.tn + o.fp);
const ppvF = (o: AlgoOp) => o.tp / (o.tp + o.fp);
const npvF = (o: AlgoOp) => o.tn / (o.tn + o.fn);
function aucTrap(ops: AlgoOp[]) {
  const pts = [{ x: 1, y: 0 }, ...ops.map(o => ({ x: 1 - spec(o), y: sens(o) })).sort((a,b) => a.x - b.x), { x: 0, y: 1 }];
  let auc = 0;
  for (let i = 1; i < pts.length; i++) auc += (pts[i-1].x - pts[i].x) * (pts[i-1].y + pts[i].y) / 2;
  return auc;
}

function AlgoPerf() {
  const [selIdx, setSelIdx] = useState(2);
  const rocRef = useRef<HTMLCanvasElement | null>(null);
  const op = ALGO_OPS[selIdx];

  useEffect(() => {
    const canvas = rocRef.current; if (!canvas) return;
    const ctx = canvas.getContext('2d')!;
    const W = canvas.width, H = canvas.height;
    const PAD = 40;
    ctx.fillStyle = '#07101f'; ctx.fillRect(0, 0, W, H);
    ctx.strokeStyle = '#1C2A3A'; ctx.lineWidth = 1;
    for (let i = 0; i <= 4; i++) {
      const x = PAD + i * (W - PAD * 2) / 4;
      const y = PAD + i * (H - PAD * 2) / 4;
      ctx.beginPath(); ctx.moveTo(x, PAD); ctx.lineTo(x, H - PAD); ctx.stroke();
      ctx.beginPath(); ctx.moveTo(PAD, y); ctx.lineTo(W - PAD, y); ctx.stroke();
    }
    ctx.strokeStyle = '#333'; ctx.setLineDash([4, 4]);
    ctx.beginPath(); ctx.moveTo(PAD, H - PAD); ctx.lineTo(W - PAD, PAD); ctx.stroke();
    ctx.setLineDash([]);
    const toX = (v: number) => PAD + v * (W - PAD * 2);
    const toY = (v: number) => H - PAD - v * (H - PAD * 2);
    const pts = [{ x: 1, y: 0 }, ...ALGO_OPS.map(o => ({ x: 1-spec(o), y: sens(o) })).sort((a,b)=>a.x-b.x), { x: 0, y: 1 }];
    const grad = ctx.createLinearGradient(PAD, H-PAD, W-PAD, PAD);
    grad.addColorStop(0, 'rgba(52,199,89,0.15)'); grad.addColorStop(1, 'rgba(10,132,255,0.05)');
    ctx.beginPath(); ctx.moveTo(toX(1), toY(0));
    pts.forEach(p => ctx.lineTo(toX(p.x), toY(p.y)));
    ctx.lineTo(toX(0), toY(0)); ctx.closePath();
    ctx.fillStyle = grad; ctx.fill();
    ctx.beginPath(); ctx.moveTo(toX(pts[0].x), toY(pts[0].y));
    pts.forEach(p => ctx.lineTo(toX(p.x), toY(p.y)));
    ctx.strokeStyle = '#34C759'; ctx.lineWidth = 2; ctx.stroke();
    ALGO_OPS.forEach((o, i) => {
      const px = toX(1-spec(o)), py = toY(sens(o));
      ctx.beginPath(); ctx.arc(px, py, i === selIdx ? 6 : 4, 0, Math.PI*2);
      ctx.fillStyle = i === selIdx ? '#0A84FF' : '#34C75988'; ctx.fill();
    });
    ctx.fillStyle = '#8E8E93'; ctx.font = `11px ${MONO}`; ctx.textAlign = 'center';
    ctx.fillText('1 − Specificity (FPR)', W/2, H - 6);
    ctx.save(); ctx.translate(12, H/2); ctx.rotate(-Math.PI/2);
    ctx.fillText('Sensitivity (TPR)', 0, 0); ctx.restore();
    ctx.fillStyle = '#34C759'; ctx.font = `bold 12px ${MONO}`; ctx.textAlign = 'right';
    ctx.fillText(`AUC = ${aucTrap(ALGO_OPS).toFixed(3)}`, W - PAD, PAD - 8);
  }, [selIdx]);

  const BENCHMARKS = [
    { name: 'Ambient IWR6843AOP',  sens: sens(op), spec: spec(op), type: 'Radar CFAR' },
    { name: 'PIR Motion Sensor',   sens: 0.71, spec: 0.82, type: 'Passive IR' },
    { name: 'Wearable Pendant',    sens: 0.85, spec: 0.88, type: 'Accelerometer' },
    { name: 'Camera (Vision AI)',  sens: 0.91, spec: 0.93, type: 'CNN' },
  ];

  return (
    <div style={{ background: '#07101f', borderRadius: 12, padding: 24, fontFamily: MONO }}>
      <div style={{ display: 'flex', gap: 24, flexWrap: 'wrap' }}>
        <div style={{ flex: '0 0 280px' }}>
          <div style={{ fontSize: 11, color: '#636366', marginBottom: 8, textTransform: 'uppercase', letterSpacing: '0.08em' }}>ROC Curve — α = {op.alpha}</div>
          <canvas ref={rocRef} width={280} height={280} style={{ width: '100%', borderRadius: 8, border: '1px solid #1C2A3A', display: 'block' }} />
          <div style={{ display: 'flex', gap: 4, marginTop: 8, flexWrap: 'wrap' }}>
            {ALGO_OPS.map((o, i) => (
              <button key={o.alpha} onClick={() => setSelIdx(i)} style={{ padding: '3px 8px', borderRadius: 4, border: 'none', fontFamily: MONO, fontSize: 11, cursor: 'pointer', background: i===selIdx?'#0A84FF22':'#1C2A3A', color: i===selIdx?'#0A84FF':'#636366' }}>α={o.alpha}</button>
            ))}
          </div>
        </div>
        <div style={{ flex: 1, minWidth: 220 }}>
          <div style={{ display: 'grid', gridTemplateColumns: '1fr 1fr', gap: 12, marginBottom: 20 }}>
            {[{ label: 'Sensitivity', val: sens(op), color: '#34C759' }, { label: 'Specificity', val: spec(op), color: '#0A84FF' }, { label: 'PPV', val: ppvF(op), color: '#FF9F0A' }, { label: 'NPV', val: npvF(op), color: '#BF5AF2' }].map(m => (
              <div key={m.label} style={{ background: '#0C1117', borderRadius: 8, padding: 14 }}>
                <div style={{ fontSize: 26, fontFamily: SERIF, fontWeight: 700, color: m.color }}>{(m.val * 100).toFixed(1)}%</div>
                <div style={{ fontSize: 11, color: '#636366', textTransform: 'uppercase', letterSpacing: '0.07em' }}>{m.label}</div>
              </div>
            ))}
          </div>
          <div style={{ background: '#0C1117', borderRadius: 8, padding: 14, marginBottom: 16 }}>
            <div style={{ fontSize: 11, color: '#636366', textTransform: 'uppercase', letterSpacing: '0.07em', marginBottom: 10 }}>Confusion Matrix</div>
            <div style={{ display: 'grid', gridTemplateColumns: '1fr 1fr', gap: 4, maxWidth: 220 }}>
              {[{ label:'TP', val: op.tp, color:'#34C759' }, { label:'FP', val: op.fp, color:'#FF9F0A' }, { label:'FN', val: op.fn, color:'#FF453A' }, { label:'TN', val: op.tn, color:'#0A84FF' }].map(m => (
                <div key={m.label} style={{ background: m.color+'18', border: `1px solid ${m.color}44`, borderRadius: 6, padding: '8px 12px', textAlign: 'center' }}>
                  <div style={{ fontSize: 22, fontFamily: SERIF, color: m.color, fontWeight: 700 }}>{m.val}</div>
                  <div style={{ fontSize: 10, color: '#636366' }}>{m.label}</div>
                </div>
              ))}
            </div>
          </div>
          <div style={{ fontSize: 11, color: '#636366', textTransform: 'uppercase', letterSpacing: '0.07em', marginBottom: 8 }}>Benchmark Comparison</div>
          <table style={{ width: '100%', fontSize: 11, borderCollapse: 'collapse' }}>
            <thead><tr style={{ color: '#636366', borderBottom: '1px solid #1C2A3A' }}>
              <th style={{ padding: '4px 8px', textAlign: 'left', fontWeight: 400 }}>System</th>
              <th style={{ padding: '4px 8px', fontWeight: 400 }}>Sens</th>
              <th style={{ padding: '4px 8px', fontWeight: 400 }}>Spec</th>
              <th style={{ padding: '4px 8px', textAlign: 'left', fontWeight: 400 }}>Type</th>
            </tr></thead>
            <tbody>{BENCHMARKS.map((b, i) => (
              <tr key={b.name} style={{ borderBottom: '1px solid #111D2A', background: i === 0 ? '#0A84FF0A' : 'transparent' }}>
                <td style={{ padding: '5px 8px', color: i===0?'#E5E7EB':'#8E8E93', fontWeight: i===0?600:400 }}>{b.name}</td>
                <td style={{ padding: '5px 8px', textAlign: 'center', color: '#34C759' }}>{(b.sens*100).toFixed(0)}%</td>
                <td style={{ padding: '5px 8px', textAlign: 'center', color: '#0A84FF' }}>{(b.spec*100).toFixed(0)}%</td>
                <td style={{ padding: '5px 8px', color: '#636366' }}>{b.type}</td>
              </tr>
            ))}</tbody>
          </table>
        </div>
      </div>
    </div>
  );
}

// ── §25 Power Budget ───────────────────────────────────────────────────────────
interface PowerBreakdown { radarMw: number; am62xMw: number; peripheralsMw: number; totalMw: number; }
function calcPower(txAnt: number, fps: number, txDbm: number): PowerBreakdown {
  const activeMw = [0, 330, 500, 720][txAnt];
  const framePeriodMs = 1000 / fps;
  const activeMs = Math.min(66, framePeriodMs);
  const duty = activeMs / framePeriodMs;
  const radarAvg = activeMw * duty + 50 * (1 - duty);
  const boost = 1 + txDbm * 0.025;
  const radarMw = Math.round(radarAvg * boost);
  const am62xMw = 350;
  const peripheralsMw = 125;
  return { radarMw, am62xMw, peripheralsMw, totalMw: radarMw + am62xMw + peripheralsMw };
}

function PowerBudget() {
  const [txAnt, setTxAnt] = useState(2);
  const [fps, setFps] = useState(1);
  const [txDbm, setTxDbm] = useState(0);
  const [battMah, setBattMah] = useState(10000);
  const [voltage, setVoltage] = useState(12);
  const barRef = useRef<HTMLCanvasElement | null>(null);
  const power = useMemo(() => calcPower(txAnt, fps, txDbm), [txAnt, fps, txDbm]);
  const battWh = (battMah * voltage) / 1000;
  const runtimeH = battWh / (power.totalMw / 1000);
  const thermalWarn = power.totalMw > 1100;

  useEffect(() => {
    const canvas = barRef.current; if (!canvas) return;
    const ctx = canvas.getContext('2d')!;
    const W = canvas.width, H = canvas.height;
    ctx.fillStyle = '#07101f'; ctx.fillRect(0, 0, W, H);
    const segs = [
      { label: 'IWR6843AOP Radar', val: power.radarMw, color: '#06B6D4' },
      { label: 'AM62x Processor',  val: power.am62xMw, color: '#0A84FF' },
      { label: 'Peripherals',       val: power.peripheralsMw, color: '#BF5AF2' },
    ];
    const maxW = W - 160;
    const barH = 28;
    const gap = 14;
    const top = (H - segs.length * (barH + gap)) / 2;
    segs.forEach((seg, i) => {
      const y = top + i * (barH + gap);
      const w = (seg.val / 1200) * maxW;
      ctx.fillStyle = seg.color + '22'; ctx.beginPath();
      roundRect(ctx, 140, y, maxW, barH, 4); ctx.fill();
      ctx.fillStyle = seg.color; ctx.beginPath();
      roundRect(ctx, 140, y, Math.max(w, 4), barH, 4); ctx.fill();
      ctx.fillStyle = '#8E8E93'; ctx.font = `11px ${MONO}`; ctx.textAlign = 'right';
      ctx.fillText(seg.label, 130, y + barH / 2 + 4);
      ctx.fillStyle = '#E5E7EB'; ctx.textAlign = 'left';
      ctx.fillText(`${seg.val} mW`, 140 + w + 8, y + barH / 2 + 4);
    });
    ctx.fillStyle = thermalWarn ? '#FF453A' : '#34C759';
    ctx.font = `bold 13px ${MONO}`; ctx.textAlign = 'center';
    ctx.fillText(`Total: ${power.totalMw} mW${thermalWarn ? ' ⚠' : ''}`, W / 2, H - 8);
  }, [power, thermalWarn]);

  const sliders: Array<{ label: string; min: number; max: number; step: number; val: number; set: (v: number) => void; fmt: (v: number) => string }> = [
    { label: 'TX Antennas', min: 1, max: 3, step: 1, val: txAnt, set: setTxAnt, fmt: v => `${v}×TX` },
    { label: 'Frame Rate',  min: 1, max: 10, step: 1, val: fps,   set: setFps,   fmt: v => `${v} Hz` },
    { label: 'TX Power',    min: -6, max: 9, step: 1, val: txDbm, set: setTxDbm, fmt: v => `${v} dBm` },
  ];

  return (
    <div style={{ background: '#07101f', borderRadius: 12, padding: 24, fontFamily: MONO }}>
      <div style={{ display: 'flex', gap: 24, flexWrap: 'wrap' }}>
        <div style={{ flex: '0 0 460px' }}>
          <canvas ref={barRef} width={460} height={160} style={{ width: '100%', borderRadius: 8, border: '1px solid #1C2A3A', display: 'block', marginBottom: 16 }} />
          {thermalWarn && <div style={{ color: '#FF453A', fontSize: 12, marginBottom: 12 }}>⚠ Total exceeds 1.1 W — verify thermal dissipation</div>}
          <div style={{ display: 'flex', gap: 12, flexWrap: 'wrap' }}>
            <div style={{ background: '#0C1117', borderRadius: 8, padding: '10px 16px', flex: 1 }}>
              <div style={{ fontSize: 22, fontFamily: SERIF, fontWeight: 700, color: '#34C759' }}>{runtimeH > 999 ? '999+' : runtimeH.toFixed(0)}h</div>
              <div style={{ fontSize: 11, color: '#636366' }}>Runtime ({battMah} mAh @ {voltage}V)</div>
            </div>
            <div style={{ background: '#0C1117', borderRadius: 8, padding: '10px 16px', flex: 1 }}>
              <div style={{ fontSize: 22, fontFamily: SERIF, fontWeight: 700, color: '#0A84FF' }}>{(runtimeH / 24).toFixed(1)}d</div>
              <div style={{ fontSize: 11, color: '#636366' }}>Days of operation</div>
            </div>
          </div>
        </div>
        <div style={{ flex: 1, minWidth: 200 }}>
          {sliders.map(s => (
            <div key={s.label} style={{ marginBottom: 16 }}>
              <div style={{ display: 'flex', justifyContent: 'space-between', marginBottom: 4 }}>
                <span style={{ fontSize: 12, color: '#8E8E93' }}>{s.label}</span>
                <span style={{ fontSize: 12, color: '#E5E7EB' }}>{s.fmt(s.val)}</span>
              </div>
              <input type="range" min={s.min} max={s.max} step={s.step} value={s.val} onChange={e => s.set(+e.target.value)} style={{ width: '100%', accentColor: '#0A84FF' }} />
            </div>
          ))}
          <div style={{ borderTop: '1px solid #1C2A3A', paddingTop: 16 }}>
            <div style={{ fontSize: 11, color: '#636366', marginBottom: 8, textTransform: 'uppercase', letterSpacing: '0.07em' }}>Battery Pack</div>
            <div style={{ display: 'flex', gap: 8, flexWrap: 'wrap' }}>
              <div style={{ flex: 1 }}>
                <div style={{ fontSize: 11, color: '#636366', marginBottom: 4 }}>Capacity (mAh)</div>
                <input type="number" min={1000} max={50000} step={1000} value={battMah} onChange={e => setBattMah(+e.target.value)} style={{ width: '100%', background: '#0C1117', border: '1px solid #1C2A3A', borderRadius: 6, padding: '5px 8px', color: '#E5E7EB', fontFamily: MONO, fontSize: 12 }} />
              </div>
              <div style={{ flex: 1 }}>
                <div style={{ fontSize: 11, color: '#636366', marginBottom: 4 }}>Voltage (V)</div>
                <input type="number" min={3.3} max={24} step={0.1} value={voltage} onChange={e => setVoltage(+e.target.value)} style={{ width: '100%', background: '#0C1117', border: '1px solid #1C2A3A', borderRadius: 6, padding: '5px 8px', color: '#E5E7EB', fontFamily: MONO, fontSize: 12 }} />
              </div>
            </div>
          </div>
        </div>
      </div>
    </div>
  );
}

// ── §26 CloudWatch Metrics ────────────────────────────────────────────────────
type CwWindow = '1h' | '6h' | '24h';
const CW_WINDOWS: CwWindow[] = ['1h', '6h', '24h'];
function cwSeries(n: number, base: number, noise: number, spikes: number[]): number[] {
  let v = base;
  return Array.from({ length: n }, (_, i) => {
    v += (Math.random() - 0.49) * noise;
    v = Math.max(0, v);
    return spikes.includes(i) ? v * (1.6 + Math.random() * 0.8) : v;
  });
}
function drawCwChart(ctx: CanvasRenderingContext2D, W: number, H: number, series: number[], label: string, color: string, unit: string) {
  const PAD = { t: 22, b: 20, l: 8, r: 8 };
  const iW = W - PAD.l - PAD.r, iH = H - PAD.t - PAD.b;
  ctx.fillStyle = '#0C1117'; ctx.fillRect(0, 0, W, H);
  const max = Math.max(...series, 1);
  ctx.strokeStyle = '#1C2A3A'; ctx.lineWidth = 0.5;
  [0.25, 0.5, 0.75, 1].forEach(f => {
    const y = PAD.t + iH * (1 - f);
    ctx.beginPath(); ctx.moveTo(PAD.l, y); ctx.lineTo(W - PAD.r, y); ctx.stroke();
  });
  const grad = ctx.createLinearGradient(0, PAD.t, 0, PAD.t + iH);
  grad.addColorStop(0, color + '55'); grad.addColorStop(1, color + '00');
  ctx.beginPath(); ctx.moveTo(PAD.l, PAD.t + iH);
  series.forEach((v, i) => { const x = PAD.l + (i / (series.length - 1)) * iW; const y = PAD.t + iH * (1 - v / max); if (i === 0) ctx.lineTo(x, y); else ctx.lineTo(x, y); });
  ctx.lineTo(PAD.l + iW, PAD.t + iH); ctx.closePath();
  ctx.fillStyle = grad; ctx.fill();
  ctx.beginPath();
  series.forEach((v, i) => { const x = PAD.l + (i / (series.length - 1)) * iW; const y = PAD.t + iH * (1 - v / max); i === 0 ? ctx.moveTo(x, y) : ctx.lineTo(x, y); });
  ctx.strokeStyle = color; ctx.lineWidth = 1.5; ctx.stroke();
  ctx.fillStyle = '#8E8E93'; ctx.font = `10px ${MONO}`; ctx.textAlign = 'left';
  ctx.fillText(label, PAD.l + 2, PAD.t - 6);
  ctx.textAlign = 'right';
  ctx.fillText(`${Math.round(series[series.length - 1])} ${unit}`, W - PAD.r, PAD.t - 6);
}

function CloudWatchMetrics() {
  const [win, setWin] = useState<CwWindow>('1h');
  const canvasRef = useRef<HTMLCanvasElement | null>(null);
  const [tick, setTick] = useState(0);

  const data = useMemo(() => {
    const n = win === '1h' ? 60 : win === '6h' ? 72 : 96;
    return {
      inv:  cwSeries(n, 48, 18, [Math.floor(n*0.25), Math.floor(n*0.55), Math.floor(n*0.8)]),
      err:  cwSeries(n, 1.2, 2, [Math.floor(n*0.55)]),
      dur:  cwSeries(n, 185, 55, []),
      msg:  cwSeries(n, 380, 90, [Math.floor(n*0.25), Math.floor(n*0.55), Math.floor(n*0.8)]),
    };
  }, [win, tick]);

  useEffect(() => {
    const iv = setInterval(() => setTick(t => t + 1), 3000);
    return () => clearInterval(iv);
  }, []);

  useEffect(() => {
    const canvas = canvasRef.current!; if (!canvas) return;
    const ctx = canvas.getContext('2d')!;
    const W = canvas.width, H = canvas.height;
    const cW = W / 2, cH = H / 2;
    ctx.clearRect(0, 0, W, H);
    ctx.save(); ctx.translate(0, 0);    drawCwChart(ctx, cW - 2, cH - 2, data.inv, 'Lambda Invocations', '#0A84FF', '/min'); ctx.restore();
    ctx.save(); ctx.translate(cW + 2, 0); drawCwChart(ctx, cW - 2, cH - 2, data.err, 'Error Rate',        '#FF453A', 'err/min'); ctx.restore();
    ctx.save(); ctx.translate(0, cH + 2);  drawCwChart(ctx, cW - 2, cH - 2, data.dur, 'P50 Duration',       '#34C759', 'ms'); ctx.restore();
    ctx.save(); ctx.translate(cW + 2, cH + 2); drawCwChart(ctx, cW - 2, cH - 2, data.msg, 'IoT Messages',  '#FF9F0A', '/min'); ctx.restore();
  }, [data]);

  return (
    <div style={{ background: '#07101f', borderRadius: 12, padding: 24, fontFamily: MONO }}>
      <div style={{ display: 'flex', gap: 6, marginBottom: 16 }}>
        <span style={{ fontSize: 12, color: '#8E8E93', marginRight: 4 }}>Window:</span>
        {CW_WINDOWS.map(w => (
          <button key={w} onClick={() => setWin(w)} style={{ padding: '3px 10px', borderRadius: 5, border: 'none', background: win===w?'#0A84FF22':'#1C2A3A', color: win===w?'#0A84FF':'#636366', fontFamily: MONO, fontSize: 11, cursor: 'pointer' }}>{w}</button>
        ))}
        <span style={{ marginLeft: 'auto', fontSize: 11, color: '#636366' }}>Live · refreshes every 3s</span>
      </div>
      <canvas ref={canvasRef} width={620} height={280} style={{ width: '100%', borderRadius: 8, display: 'block', border: '1px solid #1C2A3A' }} />
    </div>
  );
}

// ── §27 DTLS Handshake Visualizer ─────────────────────────────────────────────
const DTLS_FLIGHTS = [
  { from: 'device', to: 'iotcore', label: 'ClientHello',                          ms: 0,    color: '#06B6D4', note: 'TLS 1.2, DTLS extensions, supported cipher suites' },
  { from: 'iotcore', to: 'device', label: 'ServerHello + Certificate',             ms: 380,  color: '#0A84FF', note: 'AES-128-GCM, server X.509 cert (IoT Core CA)' },
  { from: 'iotcore', to: 'device', label: 'ServerHelloDone',                       ms: 420,  color: '#0A84FF', note: 'Server done negotiating' },
  { from: 'device', to: 'iotcore', label: 'Certificate (device X.509)',             ms: 820,  color: '#34C759', note: 'Device cert signed by Ambient CA — IoT Core validates' },
  { from: 'device', to: 'iotcore', label: 'ClientKeyExchange + CCS + Finished',    ms: 880,  color: '#34C759', note: 'Pre-master secret, change cipher spec, verify hash' },
  { from: 'iotcore', to: 'device', label: 'ChangeCipherSpec + Finished',           ms: 1280, color: '#34C759', note: 'Handshake verified — encrypted channel established' },
  { from: 'device', to: 'iotcore', label: 'MQTT CONNECT (Application Data)',       ms: 1680, color: '#FF9F0A', note: 'clientId: 301-A, cleanSession: false' },
  { from: 'iotcore', to: 'device', label: 'MQTT CONNACK (RC=0)',                   ms: 1820, color: '#FF9F0A', note: 'Connection accepted — device ready to publish' },
];

function DTLSHandshake() {
  const [elapsed, setElapsed] = useState(-1);
  const [running, setRunning] = useState(false);
  const [hovered, setHovered] = useState<number | null>(null);
  const startRef = useRef<number>(0);
  const rafRef   = useRef<number | null>(null);

  function play() {
    setElapsed(0); setRunning(true);
    startRef.current = performance.now();
    const tick = () => {
      const ms = performance.now() - startRef.current;
      setElapsed(ms);
      if (ms < 2200) rafRef.current = requestAnimationFrame(tick);
      else setRunning(false);
    };
    rafRef.current = requestAnimationFrame(tick);
  }
  function reset() {
    if (rafRef.current) cancelAnimationFrame(rafRef.current);
    setElapsed(-1); setRunning(false);
  }
  useEffect(() => () => { if (rafRef.current) cancelAnimationFrame(rafRef.current); }, []);

  const visible = DTLS_FLIGHTS.filter(f => elapsed < 0 ? false : elapsed >= f.ms);
  const totalMs = DTLS_FLIGHTS[DTLS_FLIGHTS.length - 1].ms + 200;

  return (
    <div style={{ background: '#07101f', borderRadius: 12, padding: 24, fontFamily: MONO }}>
      <div style={{ display: 'flex', gap: 12, marginBottom: 20, alignItems: 'center' }}>
        <button onClick={running ? reset : play} style={{ padding: '6px 18px', borderRadius: 6, border: `1px solid ${running ? '#FF453A' : '#0A84FF'}`, background: 'none', color: running ? '#FF453A' : '#0A84FF', fontFamily: MONO, fontSize: 12, cursor: 'pointer' }}>{running ? 'Reset' : elapsed >= 0 ? 'Replay' : 'Animate'}</button>
        {elapsed >= 0 && !running && <span style={{ fontSize: 12, color: '#34C759' }}>✓ Handshake complete in {totalMs} ms</span>}
        {running && <span style={{ fontSize: 12, color: '#0A84FF' }}>⟳ {Math.round(elapsed)} ms</span>}
      </div>
      {elapsed >= 0 && (
        <div style={{ height: 4, background: '#1C2A3A', borderRadius: 2, marginBottom: 20 }}>
          <div style={{ width: `${Math.min(1, elapsed / totalMs) * 100}%`, height: '100%', background: '#0A84FF', borderRadius: 2, transition: 'width 0.05s' }} />
        </div>
      )}
      <div style={{ display: 'flex', gap: 0 }}>
        <div style={{ width: 90, display: 'flex', flexDirection: 'column', alignItems: 'center', gap: 0 }}>
          <div style={{ background: '#0A84FF22', border: '1px solid #0A84FF66', borderRadius: 6, padding: '6px 10px', fontSize: 11, color: '#0A84FF', marginBottom: 8 }}>301-A device</div>
          <div style={{ width: 1, background: '#1C2A3A', flex: 1 }} />
        </div>
        <div style={{ flex: 1, padding: '0 8px', display: 'flex', flexDirection: 'column', gap: 0 }}>
          {elapsed < 0 ? (
            <div style={{ color: '#636366', fontSize: 12, paddingTop: 8 }}>Press Animate to replay the DTLS 1.2 mutual-auth handshake</div>
          ) : (
            DTLS_FLIGHTS.map((f, i) => {
              const show = elapsed >= f.ms;
              const isHov = hovered === i;
              return (
                <div key={i} onMouseEnter={() => setHovered(i)} onMouseLeave={() => setHovered(null)}
                  style={{ opacity: show ? 1 : 0.1, transition: 'opacity 0.25s', display: 'flex', flexDirection: f.from === 'device' ? 'row' : 'row-reverse', alignItems: 'center', gap: 6, marginBottom: 10, cursor: 'default' }}>
                  <div style={{ flex: 1, height: 1, background: f.color + '99', position: 'relative' }}>
                    <div style={{ position: 'absolute', right: f.from === 'device' ? -1 : 'auto', left: f.from !== 'device' ? -1 : 'auto', top: -3, fontSize: 8, color: f.color }}>{f.from === 'device' ? '▶' : '◀'}</div>
                  </div>
                  <div style={{ maxWidth: 220 }}>
                    <div style={{ fontSize: 11, color: f.color, fontWeight: 600 }}>{f.label}</div>
                    {isHov && <div style={{ fontSize: 10, color: '#8E8E93', marginTop: 2 }}>{f.note}</div>}
                    <div style={{ fontSize: 10, color: '#636366' }}>{f.ms} ms</div>
                  </div>
                </div>
              );
            })
          )}
        </div>
        <div style={{ width: 90, display: 'flex', flexDirection: 'column', alignItems: 'center', gap: 0 }}>
          <div style={{ background: '#34C75922', border: '1px solid #34C75966', borderRadius: 6, padding: '6px 10px', fontSize: 11, color: '#34C759', marginBottom: 8 }}>IoT Core</div>
          <div style={{ width: 1, background: '#1C2A3A', flex: 1 }} />
        </div>
      </div>
    </div>
  );
}

// ── §28 S3 Frame Inspector ────────────────────────────────────────────────────
interface S3Node { name: string; type: 'folder' | 'file'; size?: string; rows?: number; compRatio?: string; children?: S3Node[]; }

const S3_TREE: S3Node = {
  name: 'ambient-frames', type: 'folder', children: [
    { name: 'year=2026', type: 'folder', children: [
      { name: 'month=05', type: 'folder', children: [
        { name: 'day=22', type: 'folder', children: ROOMS.slice(0, 4).map(r => ({
          name: `room=${r.room}`, type: 'folder' as const, children: ZONES.map(z => ({
            name: `zone=${z.s}`, type: 'folder' as const, children: [
              { name: `part-00000-${r.room}${z.s}.snappy.parquet`, type: 'file' as const, size: `${(1.1 + Math.random() * 0.4).toFixed(1)} MB`, rows: 2400, compRatio: '4.2×' },
            ],
          })),
        })) },
      ] },
    ] },
  ],
};

const FRAME_SAMPLE = {
  schema_version: 2, device_id: '301-A', tenant_id: 'tenant-moh',
  ts_utc: '2026-05-22T03:14:22.081Z', frame_num: 1847,
  num_detected_objects: 2,
  point_cloud: [
    { range_m: 2.31, velocity_mps: -0.14, snr_db: 18.4, azimuth_deg: -12.3 },
    { range_m: 2.48, velocity_mps: -0.09, snr_db: 15.1, azimuth_deg: -9.7 },
  ],
  zone_state: 'occupied', posture: 'standing',
  cfar_threshold: 3.14, fall_score: 0.07,
};

function S3Tree({ node, depth, onSelect }: { node: S3Node; depth: number; onSelect: (n: S3Node) => void }) {
  const [open, setOpen] = useState(depth < 3);
  if (node.type === 'file') return (
    <div onClick={() => onSelect(node)} style={{ paddingLeft: depth * 14 + 6, padding: `3px 6px 3px ${depth * 14 + 6}px`, fontSize: 11, color: '#06B6D4', cursor: 'pointer' }}>
      📄 {node.name} <span style={{ color: '#636366' }}>· {node.size} · {node.rows?.toLocaleString()} rows · {node.compRatio}</span>
    </div>
  );
  return (
    <div>
      <div onClick={() => setOpen(o => !o)} style={{ paddingLeft: depth * 14 + 4, padding: `3px 4px 3px ${depth * 14 + 4}px`, fontSize: 11, color: '#8E8E93', cursor: 'pointer' }}>
        {open ? '▾' : '▸'} {node.name}/
      </div>
      {open && node.children?.map(c => <S3Tree key={c.name} node={c} depth={depth + 1} onSelect={onSelect} />)}
    </div>
  );
}

function S3Inspector() {
  const [selected, setSelected] = useState<S3Node | null>(null);
  return (
    <div style={{ display: 'flex', gap: 16, background: '#07101f', borderRadius: 12, padding: 24, fontFamily: MONO }}>
      <div style={{ flex: '0 0 300px', background: '#0C1117', borderRadius: 8, padding: 12, overflow: 'auto', maxHeight: 320 }}>
        <div style={{ fontSize: 11, color: '#636366', marginBottom: 8, textTransform: 'uppercase', letterSpacing: '0.08em' }}>s3://ambient-frames/</div>
        <S3Tree node={S3_TREE} depth={0} onSelect={setSelected} />
      </div>
      <div style={{ flex: 1, background: '#0C1117', borderRadius: 8, padding: 12 }}>
        {selected ? (
          <>
            <div style={{ fontSize: 11, color: '#636366', marginBottom: 8, textTransform: 'uppercase', letterSpacing: '0.08em' }}>Frame preview · {selected.name}</div>
            <div style={{ display: 'flex', gap: 16, marginBottom: 12, flexWrap: 'wrap' }}>
              {[['Size', selected.size ?? '—'], ['Rows', selected.rows?.toLocaleString() ?? '—'], ['Compression', selected.compRatio ?? '—'], ['Format', 'Snappy Parquet']].map(([k, v]) => (
                <div key={k}><div style={{ fontSize: 10, color: '#636366' }}>{k}</div><div style={{ fontSize: 13, color: '#E5E7EB' }}>{v}</div></div>
              ))}
            </div>
            <pre style={{ fontSize: 10, color: '#8E8E93', overflowX: 'auto', margin: 0 }}>{JSON.stringify(FRAME_SAMPLE, null, 2)}</pre>
          </>
        ) : (
          <div style={{ color: '#636366', fontSize: 12, paddingTop: 8 }}>Click a .parquet file to preview a frame</div>
        )}
      </div>
    </div>
  );
}

// ── §29 Multi-Tenant Isolation ────────────────────────────────────────────────
const TENANTS_MT = [
  { id: 'tenant-moh',    name: 'Mount Olivet Home', color: '#0071E3', devices: 36, active: true },
  { id: 'tenant-demo',   name: 'Demo Environment',  color: '#34C759', devices: 3,  active: true },
  { id: 'tenant-site2',  name: 'Pilot Site 2',      color: '#FF9F0A', devices: 0,  active: false, pending: true },
];
const MT_LAYERS = ['IoT Policy', 'Lambda Env', 'DynamoDB pk', 'S3 Prefix', 'Athena DB'];

function MultiTenantIsolation() {
  const [crossAttempt, setCrossAttempt] = useState<{ from: number; to: number } | null>(null);
  const [denied, setDenied] = useState(false);

  function tryCross(from: number, to: number) {
    if (from === to) return;
    setCrossAttempt({ from, to }); setDenied(false);
    setTimeout(() => setDenied(true), 400);
    setTimeout(() => { setCrossAttempt(null); setDenied(false); }, 2000);
  }

  return (
    <div style={{ background: '#07101f', borderRadius: 12, padding: 24, fontFamily: MONO }}>
      <div style={{ fontSize: 12, color: '#8E8E93', marginBottom: 16 }}>Each tenant is isolated at every layer — IoT Core policies, Lambda environment variables, DynamoDB partition key prefix, S3 key prefix, and Athena database. Click a tenant row to attempt a cross-tenant access.</div>
      <div style={{ display: 'grid', gridTemplateColumns: `120px repeat(${TENANTS_MT.length}, 1fr)`, gap: 2 }}>
        <div />
        {TENANTS_MT.map(t => (
          <div key={t.id} style={{ background: t.color + '18', border: `1px solid ${t.color}44`, borderRadius: 6, padding: '6px 8px', textAlign: 'center' }}>
            <div style={{ fontSize: 11, color: t.color, fontWeight: 600 }}>{t.name}</div>
            <div style={{ fontSize: 10, color: '#636366' }}>{t.active ? `${t.devices} devices` : 'pending'}</div>
          </div>
        ))}
        {MT_LAYERS.map((layer, li) => (
          <>
            <div key={`l${li}`} style={{ fontSize: 11, color: '#636366', padding: '8px 4px', display: 'flex', alignItems: 'center' }}>{layer}</div>
            {TENANTS_MT.map((t, ti) => (
              <div key={`${li}-${ti}`} onClick={() => tryCross(ti, (ti + 1) % TENANTS_MT.length)}
                style={{ background: '#0C1117', border: `1px solid #1C2A3A`, borderRadius: 4, padding: '6px 8px', fontSize: 10, color: t.active ? t.color : '#636366', cursor: t.active ? 'pointer' : 'default', textAlign: 'center', position: 'relative',
                  outline: crossAttempt && (crossAttempt.from === ti || crossAttempt.to === ti) ? `1px solid ${denied ? '#FF453A' : '#FF9F0A'}` : 'none' }}>
                {layer === 'IoT Policy' && `iot:${t.id}/*`}
                {layer === 'Lambda Env' && `TENANT_ID=${t.id}`}
                {layer === 'DynamoDB pk' && `pk#${t.id}`}
                {layer === 'S3 Prefix' && `${t.id}/`}
                {layer === 'Athena DB' && `${t.id.replace('tenant-','')}_db`}
              </div>
            ))}
          </>
        ))}
      </div>
      {denied && crossAttempt && (
        <div style={{ marginTop: 16, padding: '10px 14px', background: '#FF453A18', border: '1px solid #FF453A44', borderRadius: 8, fontSize: 12, color: '#FF453A' }}>
          ⛔ Cross-tenant access denied — {TENANTS_MT[crossAttempt.from].name} → {TENANTS_MT[crossAttempt.to].name} blocked at IAM policy boundary
        </div>
      )}
    </div>
  );
}

// ── §30 Memory / Flash Budget ─────────────────────────────────────────────────
const MEM_SEGS = [
  { label: 'Linux Kernel + DTB', mb: 128,  color: '#0071E3' },
  { label: 'ambientapp service', mb: 256,  color: '#34C759' },
  { label: 'Radar driver + buf', mb: 64,   color: '#06B6D4' },
  { label: 'System daemons',    mb: 32,   color: '#FF9F0A' },
  { label: 'Available heap',    mb: 544,  color: '#1C2A3A', free: true },
];
const FLASH_SEGS = [
  { label: 'OS rootfs (ext4)',   gb: 2.0,  color: '#0071E3' },
  { label: 'ambientapp + deps',  gb: 0.5,  color: '#34C759' },
  { label: 'Radar FW (.bin)',    gb: 0.13, color: '#06B6D4' },
  { label: 'Calibration data',  gb: 0.02, color: '#FF9F0A' },
  { label: 'Data buffer (ring)', gb: 4.0,  color: '#BF5AF2' },
  { label: 'Free',               gb: 9.35, color: '#1C2A3A', free: true },
];
interface BudgetSeg { label: string; value: number; color: string; free?: boolean; valStr: string; }
const MEM_TOTAL_MB   = MEM_SEGS.reduce((s, m) => s + m.mb, 0);
const FLASH_TOTAL_GB = FLASH_SEGS.reduce((s, m) => s + m.gb, 0);
const MEM_BUDGET:   BudgetSeg[] = MEM_SEGS.map(s   => ({ label: s.label, value: s.mb,  color: s.color, free: s.free, valStr: `${s.mb} MB` }));
const FLASH_BUDGET: BudgetSeg[] = FLASH_SEGS.map(s => ({ label: s.label, value: s.gb,  color: s.color, free: s.free, valStr: `${s.gb} GB` }));

function MemFlashBudget() {
  const [sel, setSel] = useState<string | null>(null);
  function Bar({ segs, total }: { segs: BudgetSeg[]; total: number }) {
    return (
      <div>
        <div style={{ display: 'flex', height: 36, borderRadius: 6, overflow: 'hidden', marginBottom: 8 }}>
          {segs.map(s => (
            <div key={s.label} onClick={() => setSel(sel === s.label ? null : s.label)}
              style={{ flex: s.value, background: s.free ? '#1C2A3A' : s.color, cursor: 'pointer', transition: 'opacity 0.2s', opacity: sel && sel !== s.label ? 0.4 : 1, borderRight: '1px solid #07101f' }} />
          ))}
        </div>
        <div style={{ display: 'flex', flexWrap: 'wrap', gap: '4px 12px' }}>
          {segs.map(s => (
            <div key={s.label} onClick={() => setSel(sel === s.label ? null : s.label)} style={{ display: 'flex', alignItems: 'center', gap: 5, cursor: 'pointer', opacity: sel && sel !== s.label ? 0.4 : 1 }}>
              <div style={{ width: 8, height: 8, borderRadius: 2, background: s.free ? '#1C2A3A' : s.color, border: s.free ? '1px solid #333' : 'none' }} />
              <span style={{ fontSize: 10, color: '#8E8E93' }}>{s.label}</span>
              <span style={{ fontSize: 10, color: s.free ? '#636366' : '#E5E7EB' }}>{s.valStr} ({(s.value / total * 100).toFixed(0)}%)</span>
            </div>
          ))}
        </div>
      </div>
    );
  }
  return (
    <div style={{ background: '#07101f', borderRadius: 12, padding: 24, fontFamily: MONO }}>
      <div style={{ display: 'flex', gap: 32, flexWrap: 'wrap' }}>
        <div style={{ flex: 1, minWidth: 260 }}>
          <div style={{ fontSize: 11, color: '#8E8E93', textTransform: 'uppercase', letterSpacing: '0.08em', marginBottom: 14 }}>AM62x DDR4 · {MEM_TOTAL_MB} MB total</div>
          <Bar segs={MEM_BUDGET} total={MEM_TOTAL_MB} />
        </div>
        <div style={{ flex: 1, minWidth: 260 }}>
          <div style={{ fontSize: 11, color: '#8E8E93', textTransform: 'uppercase', letterSpacing: '0.08em', marginBottom: 14 }}>eMMC Flash · {FLASH_TOTAL_GB.toFixed(2)} GB total</div>
          <Bar segs={FLASH_BUDGET} total={FLASH_TOTAL_GB} />
        </div>
      </div>
      {sel && (
        <div style={{ marginTop: 20, padding: '12px 16px', background: '#0C1117', borderRadius: 8, fontSize: 12, color: '#E5E7EB', borderLeft: `3px solid ${[...MEM_BUDGET, ...FLASH_BUDGET].find(s => s.label === sel)?.color ?? '#636366'}` }}>
          <span style={{ fontWeight: 600 }}>{sel}</span> — click another segment to compare, or click again to deselect
        </div>
      )}
    </div>
  );
}

// ── Main page ─────────────────────────────────────────────────────────────────
export default function DeviceLab() {
  const [activeStep,        setActiveStep]        = useState(-1);
  const [bootLines,         setBootLines]         = useState<string[]>([]);
  const [booting,           setBooting]           = useState(false);
  const [deviceStates,      setDeviceStates]      = useState<Record<string, DeviceState>>({});
  const [pipelineStatuses,  setPipelineStatuses]  = useState<Record<string, StageStatus>>(
    Object.fromEntries(PIPELINE.map(s => [s.key, 'idle' as StageStatus]))
  );
  const [mqttActive,        setMqttActive]        = useState(false);
  const bootTimerRef    = useRef<ReturnType<typeof setInterval> | null>(null);
  const cascadeTimers   = useRef<ReturnType<typeof setTimeout>[]>([]);
  const [fleetMode,     setFleetMode]     = useState(false);
  const [fleetOnline,   setFleetOnline]   = useState(0);

  const resetAll = useCallback(() => {
    if (bootTimerRef.current) { clearInterval(bootTimerRef.current); bootTimerRef.current = null; }
    cascadeTimers.current.forEach(t => clearTimeout(t));
    cascadeTimers.current = [];
    setActiveStep(-1);
    setBootLines([]);
    setBooting(false);
    setFleetMode(false);
    setFleetOnline(0);
    setDeviceStates({});
    setPipelineStatuses(Object.fromEntries(PIPELINE.map(s => [s.key, 'idle' as StageStatus])));
    setMqttActive(false);
  }, []);

  const simulateBoot = useCallback(() => {
    if (booting) return;
    resetAll();
    setBooting(true);
    // Pre-set room 301 devices to booting
    setDeviceStates({ '301-A': 'booting', '301-B': 'booting', '301-C': 'booting' });
    setPipelineStatuses(prev => ({ ...prev, device: 'running' }));

    let step = 0;
    const STEP_MS = 680;

    bootTimerRef.current = setInterval(() => {
      if (step >= BOOT_STEPS.length) {
        clearInterval(bootTimerRef.current!);
        bootTimerRef.current = null;
        setBooting(false);
        return;
      }
      const s = BOOT_STEPS[step];
      setActiveStep(step);
      setBootLines(prev => [...prev, s.line]);

      if (step === 7) {
        setPipelineStatuses(prev => ({ ...prev, device: 'complete', mqtt: 'running' }));
      }
      if (step === 9) {
        setPipelineStatuses(prev => ({ ...prev, mqtt: 'running', iotcore: 'running' }));
        setMqttActive(true);
      }
      if (step === 10) {
        setPipelineStatuses(prev => ({ ...prev, iotcore: 'running', lambda: 'running' }));
      }
      if (step === 11) {
        setDeviceStates(prev => ({ ...prev, '301-A': 'online', '301-B': 'online', '301-C': 'online' }));
        setPipelineStatuses({
          device: 'complete', mqtt: 'complete', iotcore: 'complete',
          lambda: 'complete', s3: 'complete', athena: 'running', ella: 'running',
        });
        setTimeout(() => {
          setPipelineStatuses({
            device: 'complete', mqtt: 'complete', iotcore: 'complete',
            lambda: 'complete', s3: 'complete', athena: 'complete', ella: 'complete',
          });
        }, 2200);
      }
      step++;
    }, STEP_MS);
  }, [booting, resetAll]);

  const simulateFleet = useCallback(() => {
    if (booting) return;
    resetAll();
    setBooting(true);
    setFleetMode(true);
    setDeviceStates({ '301-A': 'booting', '301-B': 'booting', '301-C': 'booting' });
    setPipelineStatuses(prev => ({ ...prev, device: 'running' }));

    let step = 0;
    const STEP_MS = 680;

    bootTimerRef.current = setInterval(() => {
      if (step >= BOOT_STEPS.length) {
        clearInterval(bootTimerRef.current!);
        bootTimerRef.current = null;
        setBooting(false);

        // Cascade rooms 302–312 staggered 2.5s apart
        const rest = ROOMS.slice(1);
        rest.forEach((rm, idx) => {
          const boot = setTimeout(() => {
            setDeviceStates(prev => ({
              ...prev,
              [`${rm.room}-A`]: 'booting',
              [`${rm.room}-B`]: 'booting',
              [`${rm.room}-C`]: 'booting',
            }));
            const online = setTimeout(() => {
              setDeviceStates(prev => ({
                ...prev,
                [`${rm.room}-A`]: 'online',
                [`${rm.room}-B`]: 'online',
                [`${rm.room}-C`]: 'online',
              }));
              setFleetOnline(prev => prev + 3);
            }, 2000);
            cascadeTimers.current.push(online);
          }, idx * 2500);
          cascadeTimers.current.push(boot);
        });
        return;
      }

      const s = BOOT_STEPS[step];
      setActiveStep(step);
      setBootLines(prev => [...prev, s.line]);

      if (step === 7)  setPipelineStatuses(prev => ({ ...prev, device: 'complete', mqtt: 'running' }));
      if (step === 9)  { setPipelineStatuses(prev => ({ ...prev, mqtt: 'running', iotcore: 'running' })); setMqttActive(true); }
      if (step === 10) setPipelineStatuses(prev => ({ ...prev, iotcore: 'running', lambda: 'running' }));
      if (step === 11) {
        setDeviceStates(prev => ({ ...prev, '301-A': 'online', '301-B': 'online', '301-C': 'online' }));
        setFleetOnline(3);
        setPipelineStatuses({ device: 'complete', mqtt: 'complete', iotcore: 'complete', lambda: 'complete', s3: 'complete', athena: 'running', ella: 'running' });
        setTimeout(() => setPipelineStatuses({ device: 'complete', mqtt: 'complete', iotcore: 'complete', lambda: 'complete', s3: 'complete', athena: 'complete', ella: 'complete' }), 2200);
      }
      step++;
    }, STEP_MS);
  }, [booting, resetAll]);

  const bootDone      = activeStep >= BOOT_STEPS.length - 1 && !booting;
  const onlineCount   = Object.values(deviceStates).filter(s => s === 'online').length;
  const bootingCount  = Object.values(deviceStates).filter(s => s === 'booting').length;
  const fleetComplete = fleetMode && fleetOnline >= 36 && !booting;

  return (
    <>
      <style>{`
        @keyframes dfade    { from { opacity:0; transform:translateY(18px) } to { opacity:1; transform:translateY(0) } }
        @keyframes dlpulse  { 0%,100% { opacity:1; transform:scale(1) } 50% { opacity:0.5; transform:scale(1.6) } }
        @keyframes dlprovrun { 0%,100% { opacity:1 } 50% { opacity:0.38 } }
        .d0 { animation: dfade 0.65s 0s    ease both }
        .d1 { animation: dfade 0.65s 0.12s ease both }
        .d2 { animation: dfade 0.65s 0.24s ease both }
        .d3 { animation: dfade 0.65s 0.38s ease both }
        .d4 { animation: dfade 0.65s 0.52s ease both }
        .hcard { transition: transform 0.2s ease, box-shadow 0.2s ease; }
        .hcard:hover { transform: translateY(-3px); box-shadow: 0 8px 28px rgba(0,0,0,0.09) !important; }
      `}</style>

      <div style={{ background: C.bg, color: C.text, minHeight: '100vh', fontFamily: 'var(--font-inter-tight,-apple-system,Helvetica,sans-serif)', fontSize: 14 }}>

        {/* ── Nav ── */}
        <nav style={{
          position: 'fixed', top: 0, left: 0, right: 0, zIndex: 100, height: 52,
          display: 'flex', alignItems: 'center', padding: '0 40px',
          backdropFilter: 'saturate(180%) blur(24px)', WebkitBackdropFilter: 'saturate(180%) blur(24px)',
          background: 'rgba(255,255,255,0.82)', borderBottom: `1px solid ${C.line}`,
        }}>
          <span style={{ fontFamily: MONO, fontSize: 11, color: C.text4, letterSpacing: '0.1em', textTransform: 'uppercase' }}>AmbientCloud</span>
          <span style={{ fontFamily: MONO, fontSize: 11, color: C.text4, margin: '0 10px' }}>·</span>
          <span style={{ fontFamily: MONO, fontSize: 11, color: C.navy, letterSpacing: '0.08em', fontWeight: 500 }}>Device Lab</span>
          <div style={{ marginLeft: 'auto', display: 'flex', gap: 14, alignItems: 'center' }}>
            {fleetComplete && (
              <span style={{ fontFamily: MONO, fontSize: 9.5, color: C.green, letterSpacing: '0.06em' }}>● Fleet Online 36/36</span>
            )}
            {!fleetComplete && bootDone && (
              <span style={{ fontFamily: MONO, fontSize: 9.5, color: C.green, letterSpacing: '0.06em' }}>● DEV-MOH-301 Online</span>
            )}
            {fleetOnline > 0 && fleetOnline < 36 && !booting && (
              <span style={{ fontFamily: MONO, fontSize: 9.5, color: C.cyan, letterSpacing: '0.06em' }}>● Fleet {fleetOnline}/36</span>
            )}
            {booting && (
              <span style={{ fontFamily: MONO, fontSize: 9.5, color: C.blue, letterSpacing: '0.06em' }}>● Booting…</span>
            )}
            <a href="/simulationlab" style={{ fontFamily: MONO, fontSize: 9.5, color: C.text4, textDecoration: 'none', letterSpacing: '0.06em', transition: 'color 0.15s' }}
              onMouseEnter={e => (e.currentTarget.style.color = C.navy)}
              onMouseLeave={e => (e.currentTarget.style.color = C.text4)}>
              Simulation Lab ↗
            </a>
          </div>
        </nav>

        {/* ── Hero ── */}
        <div style={{
          position: 'relative', minHeight: '100vh', paddingTop: 52,
          backgroundImage: `radial-gradient(circle at 1px 1px, rgba(0,0,0,0.042) 1px, transparent 0)`,
          backgroundSize: '28px 28px', display: 'flex', alignItems: 'center', overflow: 'hidden',
        }}>
          <div style={{
            position: 'absolute', inset: 0,
            background: 'radial-gradient(ellipse 60% 55% at 68% 50%, rgba(6,182,212,0.04) 0%, transparent 70%)',
            pointerEvents: 'none',
          }} />
          <div style={{
            position: 'relative', zIndex: 1, maxWidth: 1200, margin: '0 auto',
            padding: '80px 56px', display: 'flex', alignItems: 'center', gap: 72, width: '100%',
          }}>
            {/* Left */}
            <div style={{ flex: 1, minWidth: 0 }}>
              <div className="d0" style={{
                fontFamily: MONO, fontSize: 10.5, fontWeight: 500,
                letterSpacing: '0.18em', textTransform: 'uppercase', color: C.text4, marginBottom: 22,
              }}>
                ambientfirm · ambientapp · ambientcloud
              </div>
              <h1 className="d1" style={{
                fontFamily: SERIF, fontWeight: 300,
                fontSize: 'clamp(52px,7.5vw,88px)', letterSpacing: '-0.03em',
                color: C.navy, margin: '0 0 28px', lineHeight: 0.96,
              }}>
                Device<br />
                <em style={{ fontStyle: 'italic', color: C.cyan }}>Lab.</em>
              </h1>
              <p className="d2" style={{ fontSize: 17, color: C.text2, maxWidth: 480, lineHeight: 1.65, margin: '0 0 44px' }}>
                Full-stack simulation of the IWR6843AOP + AM62x device lifecycle. Watch every layer initialize — from ROM bootstrap through MQTT publish to cloud pipeline completion.
              </p>
              <div className="d3" style={{ display: 'flex', gap: 10, flexWrap: 'wrap' }}>
                {[
                  { value: '3',    label: 'repos'           },
                  { value: '12',   label: 'boot stages'     },
                  { value: '36',   label: 'devices (pilot)' },
                  { value: '7',    label: 'pipeline stages' },
                  { value: '1fps', label: 'frame rate'      },
                ].map(s => (
                  <div key={s.label} className="hcard" style={{
                    background: C.bg2, border: `1px solid ${C.line}`,
                    borderRadius: 12, padding: '14px 22px', boxShadow: '0 2px 8px rgba(0,0,0,0.04)',
                  }}>
                    <div style={{ fontFamily: MONO, fontSize: 19, letterSpacing: '-0.02em', color: C.navy, lineHeight: 1 }}>{s.value}</div>
                    <div style={{ fontFamily: MONO, fontSize: 10, color: C.text4, marginTop: 4, letterSpacing: '0.06em' }}>{s.label}</div>
                  </div>
                ))}
              </div>
            </div>

            {/* Right — Architecture canvas */}
            <div className="d4" style={{ flexShrink: 0, width: 430 }}>
              <div style={{
                borderRadius: 18, overflow: 'hidden',
                border: '1px solid rgba(255,255,255,0.1)',
                boxShadow: '0 20px 64px rgba(0,0,0,0.32)',
                aspectRatio: `${W_BASE}/${H_BASE}`,
                background: '#07101f',
              }}>
                <ArchCanvas bootStep={activeStep} />
              </div>
              <div style={{ marginTop: 12, display: 'flex', alignItems: 'center', gap: 20 }}>
                {[
                  { color: '#06B6D4', label: 'Device layer' },
                  { color: '#3B82F6', label: 'App layer'    },
                  { color: '#8B5CF6', label: 'Cloud layer'  },
                ].map(l => (
                  <div key={l.label} style={{ display: 'flex', alignItems: 'center', gap: 5 }}>
                    <span style={{ width: 7, height: 7, borderRadius: '50%', background: l.color, display: 'inline-block' }} />
                    <span style={{ fontFamily: MONO, fontSize: 9.5, color: C.text4 }}>{l.label}</span>
                  </div>
                ))}
              </div>
            </div>
          </div>
        </div>

        {/* ── Section Nav ── */}
        <div style={{
          position: 'sticky', top: 52, zIndex: 90,
          background: 'rgba(255,255,255,0.92)',
          backdropFilter: 'saturate(180%) blur(20px)',
          WebkitBackdropFilter: 'saturate(180%) blur(20px)',
          borderBottom: `1px solid ${C.line}`,
          display: 'flex', overflowX: 'auto', padding: '0 56px',
        }}>
          {SECTIONS.map(s => (
            <a key={s.id} href={`#${s.id}`} style={{
              fontFamily: MONO, fontSize: 9.5, padding: '11px 14px',
              color: C.text4, textDecoration: 'none', letterSpacing: '0.06em',
              whiteSpace: 'nowrap', flexShrink: 0, transition: 'color 0.15s',
            }}
            onMouseEnter={e => (e.currentTarget.style.color = C.navy)}
            onMouseLeave={e => (e.currentTarget.style.color = C.text4)}
            >
              <span style={{ opacity: 0.5 }}>{s.num} </span>{s.title}
            </a>
          ))}
        </div>

        {/* ── Body ── */}
        <div style={{ maxWidth: 1200, margin: '0 auto', padding: '88px 56px 100px' }}>

          {/* 00 — Stack Overview */}
          <SectionHead id="s00" num="00" title="Stack Overview" sub="Three repositories spanning firmware, application runtime, and cloud infrastructure" />
          <div style={{ display: 'flex', gap: 20, marginBottom: 88 }}>
            {REPOS.map(repo => <RepoCard key={repo.key} repo={repo} />)}
          </div>

          {/* 01 — Boot Sequence */}
          <SectionHead id="s01" num="01" title="Boot Sequence" sub="ROM to cloud in 8.3 seconds — 12 stages across device, application, and cloud layers" />

          {/* Stage progress chips */}
          <div style={{ display: 'flex', gap: 6, marginBottom: 24, flexWrap: 'wrap' }}>
            {BOOT_STEPS.map((s, i) => {
              const done    = activeStep >= i;
              const current = activeStep === i && booting;
              const tierRgb = s.tier === 'device' ? '6,182,212' : s.tier === 'app' ? '0,113,227' : '139,92,246';
              const tierHex = s.tier === 'device' ? '#06B6D4' : s.tier === 'app' ? '#0071E3' : '#8B5CF6';
              return (
                <div key={i} style={{
                  padding: '6px 12px', borderRadius: 8, fontFamily: MONO, fontSize: 9.5,
                  background: done ? `rgba(${tierRgb},0.1)` : C.bg2,
                  border: `1px solid ${done ? tierHex : C.line}`,
                  color: done ? tierHex : C.text4,
                  boxShadow: current ? `0 0 12px rgba(${tierRgb},0.35)` : 'none',
                  transition: 'all 0.35s',
                }}>
                  <span style={{ opacity: 0.6 }}>{String(i).padStart(2, '0')} </span>{s.label}
                </div>
              );
            })}
          </div>

          {/* Controls */}
          <div style={{ display: 'flex', alignItems: 'center', gap: 12, marginBottom: 20, flexWrap: 'wrap' }}>
            <button
              onClick={simulateBoot}
              disabled={booting}
              style={{
                fontFamily: SERIF, fontWeight: 300, fontSize: 18, fontStyle: 'italic',
                padding: '12px 36px', borderRadius: 12,
                cursor: booting && !fleetMode ? 'default' : booting ? 'default' : 'pointer',
                background: (booting && !fleetMode)  ? 'rgba(0,113,227,0.12)'
                          : (bootDone && !fleetMode)  ? 'rgba(34,197,94,0.1)'
                          :                             C.navy,
                color:  (booting && !fleetMode)  ? C.blue
                      : (bootDone && !fleetMode)  ? C.green
                      :                             '#fff',
                border: `1.5px solid ${(booting && !fleetMode) ? C.blue : (bootDone && !fleetMode) ? C.green : C.navy}`,
                transition: 'all 0.2s',
                boxShadow: !booting && !bootDone ? '0 4px 24px rgba(10,37,64,0.18)' : 'none',
                opacity: booting && fleetMode ? 0.4 : 1,
              }}
            >
              {booting && !fleetMode ? 'Booting…' : bootDone && !fleetMode ? 'Room 301 Done ✓' : 'Boot Room 301'}
            </button>
            <button
              onClick={simulateFleet}
              disabled={booting}
              style={{
                fontFamily: SERIF, fontWeight: 300, fontSize: 18, fontStyle: 'italic',
                padding: '12px 36px', borderRadius: 12,
                cursor: booting ? 'default' : 'pointer',
                background: (booting && fleetMode)      ? 'rgba(6,182,212,0.12)'
                          : (bootDone && fleetMode && fleetOnline >= 36) ? 'rgba(34,197,94,0.1)'
                          :                               'transparent',
                color:  (booting && fleetMode)      ? C.cyan
                      : (bootDone && fleetMode && fleetOnline >= 36) ? C.green
                      :                               C.navy,
                border: `1.5px solid ${(booting && fleetMode) ? C.cyan : (bootDone && fleetMode && fleetOnline >= 36) ? C.green : C.navy}`,
                transition: 'all 0.2s',
                opacity: booting && !fleetMode ? 0.4 : 1,
              }}
            >
              {booting && fleetMode ? `Booting fleet… ${fleetOnline}/36`
                : bootDone && fleetMode && fleetOnline >= 36 ? 'Fleet Online ✓'
                : fleetOnline > 0 && fleetOnline < 36 ? `Cascading… ${fleetOnline}/36`
                : 'Boot Fleet'}
            </button>
            {activeStep >= 0 && !booting && fleetOnline < 36 && (
              <div style={{ fontFamily: MONO, fontSize: 11, color: C.text3 }}>
                Stage {Math.min(activeStep + 1, BOOT_STEPS.length)}/{BOOT_STEPS.length}
                {' · '}{BOOT_STEPS[Math.min(activeStep, BOOT_STEPS.length - 1)].label}
              </div>
            )}
            {fleetOnline > 0 && fleetOnline < 36 && !booting && (
              <div style={{ fontFamily: MONO, fontSize: 11, color: C.cyan, display: 'flex', alignItems: 'center', gap: 6 }}>
                <span style={{ width: 6, height: 6, borderRadius: '50%', background: C.cyan, display: 'inline-block', animation: 'dlpulse 1.2s ease-in-out infinite' }} />
                Cascading rooms… {fleetOnline}/36 online
              </div>
            )}
            {activeStep >= 0 && !booting && (
              <button
                onClick={resetAll}
                style={{ fontFamily: MONO, fontSize: 11, padding: '9px 16px', borderRadius: 8, cursor: 'pointer', background: C.bg2, color: C.text3, border: `1px solid ${C.line}` }}
              >Reset</button>
            )}
          </div>

          <div style={{ marginBottom: 88 }}>
            <BootTerminal activeStep={activeStep + 1} lines={bootLines} onReset={resetAll} />
          </div>

          {/* 02 — Device Fleet */}
          <SectionHead id="s02" num="02" title="Device Fleet" sub="12 rooms · 3 zones each · 36 IWR6843AOP sensors · PCB serials pending provisioning" />

          <div style={{ display: 'flex', alignItems: 'center', gap: 14, marginBottom: 24, flexWrap: 'wrap' }}>
            {(['unprovisioned', 'booting', 'online', 'offline'] as DeviceState[]).map(state => {
              const st = STATE_STYLE[state];
              return (
                <div key={state} style={{
                  display: 'flex', alignItems: 'center', gap: 6,
                  padding: '5px 12px', borderRadius: 8, background: C.bg2, border: `1px solid ${C.line}`,
                }}>
                  <span style={{ width: 6, height: 6, borderRadius: '50%', background: st.dot, display: 'inline-block' }} />
                  <span style={{ fontFamily: MONO, fontSize: 9.5, color: C.text4 }}>{state}</span>
                </div>
              );
            })}
            <div style={{ marginLeft: 'auto', display: 'flex', gap: 20 }}>
              <div style={{ fontFamily: MONO, fontSize: 10.5, color: C.text4 }}>
                <span style={{ color: C.green, fontWeight: 600 }}>{onlineCount}</span>/{36} online
              </div>
              {bootingCount > 0 && (
                <div style={{ fontFamily: MONO, fontSize: 10.5, color: C.blue }}>
                  {bootingCount} booting
                </div>
              )}
            </div>
          </div>

          <div style={{ marginBottom: 88 }}>
            <DeviceGrid states={deviceStates} />
            {Object.keys(deviceStates).length === 0 && (
              <div style={{ textAlign: 'center', padding: '40px', fontFamily: MONO, fontSize: 11, color: C.text4 }}>
                Run boot simulation above to bring devices online
              </div>
            )}
          </div>

          {/* 03 — Provisioning Checklist */}
          <SectionHead id="s03" num="03" title="Provisioning" sub="Steps to bring all 36 devices live — checklist persists across sessions" />
          <div style={{ marginBottom: 88 }}>
            <ProvisionChecklist />
          </div>

          {/* 04 — CDK Stack Board */}
          <SectionHead id="s04" num="04" title="Cloud Stacks" sub="13 CDK stacks live in us-east-1 · 1 pending deploy · ambientcloud repo" />
          <div style={{ marginBottom: 88 }}>
            <CdkStackBoard />
          </div>

          {/* 05 — Data Pipeline */}
          <SectionHead id="s05" num="05" title="Data Pipeline" sub="Device frame publish → IoT Core → Lambda ingest → S3 Parquet → Athena → ellamemory dashboard" />

          <div style={{
            background: C.bg, border: `1px solid ${C.line}`,
            borderRadius: 16, padding: '24px 28px', marginBottom: 40,
            boxShadow: '0 2px 16px rgba(0,0,0,0.04)',
          }}>
            <div style={{
              fontFamily: MONO, fontSize: 10.5, color: C.text4,
              textTransform: 'uppercase', letterSpacing: '0.12em', marginBottom: 20,
            }}>Pipeline Status</div>
            <div style={{ display: 'flex', alignItems: 'stretch', gap: 0, width: '100%' }}>
              {PIPELINE.map((stage, i) => (
                <div key={stage.key} style={{ display: 'flex', alignItems: 'center', flex: '1 1 0', minWidth: 0 }}>
                  <StageBox stage={stage} status={pipelineStatuses[stage.key] ?? 'idle'} />
                  {i < PIPELINE.length - 1 && (
                    <PipelineConn
                      from={pipelineStatuses[PIPELINE[i].key] ?? 'idle'}
                      to={pipelineStatuses[PIPELINE[i + 1].key] ?? 'idle'}
                    />
                  )}
                </div>
              ))}
            </div>
            <div style={{ marginTop: 24, paddingTop: 20, borderTop: `1px solid ${C.line}`, display: 'flex', gap: 40, flexWrap: 'wrap' }}>
              {[
                { label: 'Devices online',  value: `${onlineCount} / 36` },
                { label: 'Frame rate',      value: onlineCount > 0 ? '1fps' : '—' },
                { label: 'Topic pattern',   value: 'ambient/DEV-MOH-{room}-{zone}/frames' },
                { label: 'Payload',         value: 'Schema V2 · Parquet · zlib' },
              ].map(m => (
                <div key={m.label}>
                  <div style={{ fontFamily: MONO, fontSize: 9, color: C.text4, textTransform: 'uppercase', letterSpacing: '0.1em', marginBottom: 4 }}>{m.label}</div>
                  <div style={{ fontFamily: MONO, fontSize: 11.5, color: C.navy }}>{m.value}</div>
                </div>
              ))}
            </div>
          </div>

          {/* Pipeline detail */}
          <div style={{
            display: 'grid', gridTemplateColumns: 'repeat(4, 1fr)', gap: 12,
            marginBottom: 88,
          }}>
            {[
              { label: 'MQTT Topic',       value: 'ambient/{device}/frames', color: '#06B6D4' },
              { label: 'IoT Core Rule',    value: 'SELECT * FROM "ambient/#"', color: '#0071E3' },
              { label: 'Lambda Target',    value: 'frame-ingest · S3 put_object', color: '#0071E3' },
              { label: 'S3 Prefix',        value: 'raw/{date}/{facility}/{device}/', color: '#8B5CF6' },
            ].map(item => (
              <div key={item.label} style={{
                background: C.bg2, borderRadius: 12, padding: '16px 18px',
                border: `1px solid ${C.line}`,
              }}>
                <div style={{ fontFamily: MONO, fontSize: 9, color: C.text4, textTransform: 'uppercase', letterSpacing: '0.1em', marginBottom: 6 }}>{item.label}</div>
                <div style={{ fontFamily: MONO, fontSize: 11, color: item.color }}>{item.value}</div>
              </div>
            ))}
          </div>

          {/* 06 — MQTT Stream */}
          <SectionHead id="s06" num="06" title="MQTT Stream" sub="Live frame publications from online devices — 1fps per sensor, continuous" />
          <div style={{ marginBottom: 88 }}>
            <MqttFeed active={mqttActive} />
          </div>

          {/* 07 — MQTT Command Console */}
          <SectionHead id="s07" num="07" title="Command Console" sub="Send IoT commands to online devices — simulated ack flow with realistic per-command latencies" />
          <div style={{ marginBottom: 88 }}>
            <CommandConsole deviceStates={deviceStates} />
          </div>

          {/* 08 — End-to-End Frame Tester */}
          <SectionHead id="s08" num="08" title="Frame Tester" sub="Compose a test frame and trace it hop-by-hop — compose through MQTT publish to Athena verify" />
          <div style={{ marginBottom: 88 }}>
            <FrameTester />
          </div>

          {/* 09 — Device Health Monitor */}
          <SectionHead id="s09" num="09" title="Health Monitor" sub="IoT Device Shadow viewer · desired / reported / delta · per-device metrics · auto-polls on boot" />
          <div style={{ marginBottom: 88 }}>
            <HealthMonitor deviceStates={deviceStates} />
          </div>

          {/* 10 — Live Occupancy Heatmap */}
          <SectionHead id="s10" num="10" title="Occupancy Heatmap" sub="1fps live update · 36 zones · activity heat levels — from the same MQTT stream feeding ellamemory" />
          <div style={{ marginBottom: 88 }}>
            <HeatmapPanel deviceStates={deviceStates} mqttActive={mqttActive} />
          </div>

          {/* 11 — CDK Deploy Terminal */}
          <SectionHead id="s11" num="11" title="CDK Deploy" sub="Simulate Ambient-dev-Iot stack deployment — CloudFormation event stream · stack outputs · IoT Core endpoint" />
          <div style={{ marginBottom: 88 }}>
            <CdkDeployTerminal />
          </div>

          {/* 12 — Radar Profile Editor */}
          <SectionHead id="s12" num="12" title="Radar Config" sub="Visual editor for IWR6843AOP profile.cfg — range · frame rate · CFAR sensitivity · clutter removal · push via UART" />
          <div style={{ marginBottom: 88 }}>
            <RadarProfileEditor />
          </div>

          {/* 13 — Fall Alert Console */}
          <SectionHead id="s13" num="13" title="Fall Alert Console" sub="Trigger simulated fall alerts and watch the 6-step clinical chain — Radar → MQTT → IoT Core → Lambda → SNS → Google Chat" />
          <div style={{ marginBottom: 88 }}>
            <AlertConsole />
          </div>

          {/* 14 — Device Log Streamer */}
          <SectionHead id="s14" num="14" title="Device Log Streamer" sub="Simulated journalctl output from ambient-radar.service · live 1fps stream · level filter · pause/resume" />
          <div style={{ marginBottom: 88 }}>
            <DeviceLogStreamer deviceStates={deviceStates} />
          </div>

          {/* 15 — Provisioning Batch Runner */}
          <SectionHead id="s15" num="15" title="Provisioning Batch" sub="36-device parallel provisioning simulation · 100ms stagger · 7-step progress matrix · ~8s total runtime" />
          <div style={{ marginBottom: 88 }}>
            <ProvisionBatchRunner />
          </div>

          {/* 16 — Athena Query Console */}
          <SectionHead id="s16" num="16" title="Athena Console" sub="SQL interface for ambient_db · v_ambient_frames · v_ambient_fall_alerts · partition scan · live result table" />
          <div style={{ marginBottom: 88 }}>
            <AthenaQueryConsole />
          </div>

          {/* 17 — OTA Update Simulator */}
          <SectionHead id="s17" num="17" title="OTA Update" sub="Push firmware 2.1.4 to a device · 8-step Mender pipeline · sector-by-sector flash animation · Shadow version bump" />
          <div style={{ marginBottom: 88 }}>
            <OtaUpdateSimulator deviceStates={deviceStates} />
          </div>

          {/* 18 — Incident Replay */}
          <SectionHead id="s18" num="18" title="Incident Replay" sub="Frame-by-frame replay of a fall event · IWR6843AOP point cloud · CFAR threshold crossing · UART TLV bytes" />
          <div style={{ marginBottom: 88 }}>
            <IncidentReplay />
          </div>

          {/* 19 — Network Topology Map */}
          <SectionHead id="s19" num="19" title="Network Topology" sub="Live packet animation across all system layers — 36 devices → IoT Core → Lambda → S3 → Athena → ellamemory" />
          <div style={{ marginBottom: 88 }}>
            <NetworkTopoMap deviceStates={deviceStates} mqttActive={mqttActive} />
          </div>

          {/* 20 — CFAR Algorithm Tuner */}
          <SectionHead id="s20" num="20" title="CFAR Tuner" sub="Constant False Alarm Rate radar detection — tune training cells, guard cells, threshold α — see detection tradeoffs live" />
          <div style={{ marginBottom: 88 }}>
            <CFARTuner />
          </div>

          {/* 21 — Device Shadow Resolver */}
          <SectionHead id="s21" num="21" title="Shadow Resolver" sub="AWS IoT Device Shadow desired / delta / reported — edit desired state and watch the reconciliation animate" />
          <div style={{ marginBottom: 88 }}>
            <ShadowConflictResolver deviceStates={deviceStates} />
          </div>

          {/* 22 — Certificate Manager */}
          <SectionHead id="s22" num="22" title="Certificate Manager" sub="X.509 device certificates for AWS IoT Core — expiry tracking, one-click rotation, batch renewal for expiring certs" />
          <div style={{ marginBottom: 88 }}>
            <CertManager />
          </div>

          {/* 23 — Calibration Wizard */}
          <SectionHead id="s23" num="23" title="Calibration Wizard" sub="IWR6843AOP installation calibration — noise floor capture, height validation, zone boundary definition, walk test" />
          <div style={{ marginBottom: 88 }}>
            <CalibrationWizard />
          </div>

          {/* 24 — Algorithm Performance */}
          <SectionHead id="s24" num="24" title="Algorithm Performance" sub="Fall detection sensitivity / specificity — ROC curve, confusion matrix, CFAR parameter comparison, benchmark table" />
          <div style={{ marginBottom: 88 }}>
            <AlgoPerf />
          </div>

          {/* 25 — Power Budget */}
          <SectionHead id="s25" num="25" title="Power Budget" sub="TX antenna count × frame rate × TX power → mW breakdown and runtime estimate for IWR6843AOP + AM62x system" />
          <div style={{ marginBottom: 88 }}>
            <PowerBudget />
          </div>

          {/* 26 — CloudWatch Metrics */}
          <SectionHead id="s26" num="26" title="CloudWatch Metrics" sub="Live Lambda invocations, error rate, P50 duration, IoT Core message throughput — four panels, auto-refreshing every 3s" />
          <div style={{ marginBottom: 88 }}>
            <CloudWatchMetrics />
          </div>

          {/* 27 — DTLS Handshake */}
          <SectionHead id="s27" num="27" title="DTLS Handshake" sub="Animated TLS 1.2 mutual-auth flight diagram — device X.509 cert → IoT Core CA validation → encrypted MQTT channel" />
          <div style={{ marginBottom: 88 }}>
            <DTLSHandshake />
          </div>

          {/* 28 — S3 Frame Inspector */}
          <SectionHead id="s28" num="28" title="S3 Frame Inspector" sub="Browse Parquet partition tree in s3://ambient-frames — click a file to preview the frame JSON and compression stats" />
          <div style={{ marginBottom: 88 }}>
            <S3Inspector />
          </div>

          {/* 29 — Multi-Tenant Isolation */}
          <SectionHead id="s29" num="29" title="Multi-Tenant Isolation" sub="IoT policy → Lambda env → DynamoDB pk → S3 prefix → Athena DB — tenant boundary enforced at every layer" />
          <div style={{ marginBottom: 88 }}>
            <MultiTenantIsolation />
          </div>

          {/* 30 — Memory / Flash Budget */}
          <SectionHead id="s30" num="30" title="Memory / Flash Budget" sub="AM62x DDR4 RAM map and eMMC Flash allocation — kernel, ambientapp, radar driver, data buffer, free space" />
          <div style={{ marginBottom: 88 }}>
            <MemFlashBudget />
          </div>

        </div>
      </div>
    </>
  );
}
