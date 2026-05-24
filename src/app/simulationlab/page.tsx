'use client';

import { useEffect, useRef, useState, useCallback } from 'react';

// ── Constants ────────────────────────────────────────────────────────────────

const FPS               = 1;
const ROOMS             = 12;
const DEVICES_PER_ROOM  = 3;
const TOTAL_DEVICES     = ROOMS * DEVICES_PER_ROOM;
const FRAMES_PER_DAY    = FPS * 60 * 60 * 24;
const BYTES_PER_FRAME   = 160;
const PARQUET_RATIO     = 7.9;
const raw_mb_per_device = (FRAMES_PER_DAY * BYTES_PER_FRAME) / 1_048_576;
const gz_mb             = raw_mb_per_device / 6.1;
const pq_mb             = raw_mb_per_device / PARQUET_RATIO;

// ── Palette ───────────────────────────────────────────────────────────────────

const C = {
  bg:     '#FFFFFF', bg2: '#F5F5F7', bg3: '#E8E8ED',
  line:   'rgba(0,0,0,0.07)', lineM: 'rgba(0,0,0,0.12)',
  text:   '#1D1D1F', text2: '#3A3A3C', text3: '#6E6E73', text4: '#AEAEB2',
  navy:   '#0A2540', blue: '#0071E3', amber: '#B45309', violet: '#5B21B6',
  green:  '#22C55E', red: '#EF4444',
} as const;

const MONO  = 'var(--font-jetbrains-mono,monospace)';
const SERIF = 'var(--font-newsreader,Georgia,serif)';

// ── Zone config ───────────────────────────────────────────────────────────────

const ZONES = [
  { key: 'living_room', label: 'Living Room', suffix: 'A', mount: 'wall_mount_6m',    color: C.blue,   rgb: '0,113,227'  },
  { key: 'bathroom',    label: 'Bathroom',    suffix: 'B', mount: 'roof_mount',        color: C.amber,  rgb: '180,83,9'   },
  { key: 'entry',       label: 'Entry',       suffix: 'C', mount: 'wall_mount_corner', color: C.violet, rgb: '91,33,182'  },
] as const;

// ── Scenarios ─────────────────────────────────────────────────────────────────

type ScenarioKey = 'normal' | 'fall' | 'wandering' | 'isolation' | 'sundowning' | 'care_visit';

const SCENARIOS: Array<{
  key: ScenarioKey; label: string; tag: string; tagColor: string;
  description: string; accent: string; cliFlag: string;
}> = [
  { key: 'normal',     label: 'Normal Day',      tag: 'BASELINE', tagColor: C.blue,    accent: C.blue,
    description: '18 fps baseline — typical memory-care resident patterns throughout the day.',
    cliFlag: '--scenario normal' },
  { key: 'fall',       label: 'Fall Event',       tag: 'CLINICAL', tagColor: C.violet,  accent: C.violet,
    description: 'Bathroom fall at 03:00 — AmbientPosture "On Floor", prolonged floor occupancy.',
    cliFlag: '--scenario fall' },
  { key: 'wandering',  label: 'Night Wandering',  tag: 'CLINICAL', tagColor: C.amber,   accent: C.amber,
    description: 'High entry + living room activity 01:00–04:00. Agitation or elopement-risk pattern.',
    cliFlag: '--scenario wandering' },
  { key: 'isolation',  label: 'Isolation Day',    tag: 'CLINICAL', tagColor: '#6B7280', accent: '#6B7280',
    description: 'Near-zero activity all zones all day. Early withdrawal or illness — triggers alert.',
    cliFlag: '--scenario isolation' },
  { key: 'sundowning', label: 'Sundowning',        tag: 'CLINICAL', tagColor: '#DC6B19', accent: '#DC6B19',
    description: 'Extreme living room + entry spike 16:00–19:00. Classic late-day agitation pattern.',
    cliFlag: '--scenario sundowning' },
  { key: 'care_visit', label: 'Care Visit Day',   tag: 'WORKFLOW', tagColor: '#1B7A6E', accent: '#1B7A6E',
    description: 'Structured check-ins at 10:00, 14:00, 18:00 — entry + living room engagement spikes.',
    cliFlag: '--scenario care_visit' },
];

// ── Pilot rooms ───────────────────────────────────────────────────────────────

const PILOT_ROOMS = Array.from({ length: 12 }, (_, i) => ({
  room:    `${301 + i}`,
  subject: `MOCAREV-${String(i + 1).padStart(4, '0')}`,
  devices: {
    A: `DEV-MOH-${301 + i}-A`,
    B: `DEV-MOH-${301 + i}-B`,
    C: `DEV-MOH-${301 + i}-C`,
  },
  dashboardUrl: `https://www.ellamemory.com/dashboard/room/MOCAREV-${String(i + 1).padStart(4, '0')}`,
}));

// ── Pipeline stage types ──────────────────────────────────────────────────────

type StageStatus = 'idle' | 'pending' | 'running' | 'complete' | 'error' | 'unavailable';

interface PipelineStageData {
  key: string; label: string; sub: string; status: StageStatus; detail?: string;
  completedAt?: string;
}

interface ValidationResult {
  status: 'loading' | 'done';
  rooms: Array<{ subject: string; room: string; frameCount: number; pass: boolean }>;
}

interface SignalResult {
  label: string; description: string; pass: boolean | null; loading: boolean;
}

interface NarrativeData {
  success: boolean; narrative?: string | null; updatedAt?: string | null;
  actualDate?: string; error?: string;
}

interface ScenarioSignal {
  label: string; description: string;
  queryType: 'activity_index' | 'zone_activity' | 'posture_scan';
  check: (rows: Record<string, unknown>[]) => boolean;
}

const SCENARIO_SIGNALS: Record<ScenarioKey, ScenarioSignal[]> = {
  normal: [
    { label: 'No fall posture', description: 'No "On Floor" events in any zone', queryType: 'posture_scan',
      check: rows => rows.length === 0 },
  ],
  fall: [
    { label: 'Fall detected', description: '"On Floor" in bathroom at ~03:00', queryType: 'posture_scan',
      check: rows => rows.some(r => r.AmbientPosture === 'On Floor') },
  ],
  wandering: [
    { label: 'Night activity spike', description: 'Activity > 20 between 01:00–04:00', queryType: 'activity_index',
      check: rows => rows.some(r => { const h = parseInt(String(r.minute ?? '').slice(11,13) || '12'); return h >= 1 && h <= 4 && Number(r.AmbientActivityIndex) > 20; }) },
  ],
  isolation: [
    { label: 'Suppressed activity', description: 'Fewer than 10 minutes with activity > 8', queryType: 'activity_index',
      check: rows => rows.filter(r => Number(r.AmbientActivityIndex) > 8).length < 10 },
  ],
  sundowning: [
    { label: 'Sundowning spike', description: 'Activity > 35 between 16:00–19:00', queryType: 'activity_index',
      check: rows => rows.some(r => { const h = parseInt(String(r.minute ?? '').slice(11,13) || '0'); return h >= 16 && h <= 19 && Number(r.AmbientActivityIndex) > 35; }) },
  ],
  care_visit: [
    { label: 'Structured visit spikes', description: 'Activity > 25 at hours 10, 14, or 18', queryType: 'activity_index',
      check: rows => [10,14,18].filter(h => rows.some(r => { const rh = parseInt(String(r.minute ?? '').slice(11,13) || '0'); return rh === h && Number(r.AmbientActivityIndex) > 25; })).length >= 2 },
  ],
};

const INIT_STAGES: PipelineStageData[] = [
  { key: 'generator', label: 'Generator',  sub: 'Python / Lambda', status: 'idle' },
  { key: 's3_raw',    label: 'S3 raw/',    sub: 'Parquet frames',  status: 'idle' },
  { key: 'golden',    label: 'Golden λ',   sub: 'UNLOAD combine',  status: 'idle' },
  { key: 'athena',    label: 'Athena',     sub: 'View refresh',    status: 'idle' },
  { key: 'ella',      label: 'ellamemory', sub: 'Dashboard live',  status: 'idle' },
];

interface RunRecord {
  id: string; startedAt: string; date: string; scenario: string;
  rooms: string; fps: number; status: 'running' | 'complete' | 'error' | 'cli-only';
  rawObjects: number; goldenObjects: number; durationMs?: number;
}

// ── Schema & profiles ─────────────────────────────────────────────────────────

type HourProfile = { activity: number; label: string };

const SCHEMA_V2 = [
  { name: 'captured_at',           type: 'timestamp(us, UTC)',  desc: 'UTC frame timestamp, microsecond precision' },
  { name: 'device_id',             type: 'string',              desc: 'DEV-MOH-{room}-{A|B|C}' },
  { name: 'frame_number',          type: 'int64',               desc: 'Monotonic counter from device boot' },
  { name: 'point_x',               type: 'list<float32>',       desc: 'X coordinates of radar point cloud' },
  { name: 'point_y',               type: 'list<float32>',       desc: 'Y coordinates (depth from sensor)' },
  { name: 'point_z',               type: 'list<float32>',       desc: 'Z coordinates (height)' },
  { name: 'point_velocity',        type: 'list<float32>',       desc: 'Radial velocity per point (m/s)' },
  { name: 'point_snr',             type: 'list<float32>',       desc: 'Signal-to-noise ratio per point (dB)' },
  { name: 'track_ids',             type: 'list<int32>',         desc: 'Tracker-assigned person IDs' },
  { name: 'track_max_z',           type: 'list<float32>',       desc: 'Max height per tracked person' },
  { name: 'track_min_z',           type: 'list<float32>',       desc: 'Min height per tracked person' },
  { name: 'AmbientActivityCounts', type: 'int32',               desc: 'Total radar points in this frame' },
  { name: 'AmbientOccupancy',      type: 'int32',               desc: 'Persons tracked; 0=empty, 2+=visitor' },
  { name: 'AmbientPosture',        type: 'string (nullable)',   desc: 'Standing · Seated · On Floor · null' },
];

const PARTITION_COLS = [
  { name: 'date',     example: '2026-05-19' },
  { name: 'facility', example: 'FAC-MOCAREV-001' },
  { name: 'subject',  example: 'MOCAREV-0001' },
  { name: 'device',   example: 'DEV-MOH-301-A' },
];

const BASE_PROFILES: Record<string, HourProfile[]> = {
  living_room: [
    {activity:2,label:'Asleep'},{activity:2,label:'Asleep'},{activity:2,label:'Asleep'},
    {activity:2,label:'Asleep'},{activity:2,label:'Asleep'},{activity:2,label:'Asleep'},
    {activity:10,label:'Waking'},{activity:0,label:'Breakfast ↗'},{activity:8,label:'Returned'},
    {activity:7,label:'Morning'},{activity:7,label:'Morning'},{activity:7,label:'Morning'},
    {activity:0,label:'Lunch ↗'},{activity:3,label:'Napping'},{activity:2,label:'Napping'},
    {activity:28,label:'Sundowning'},{activity:32,label:'Sundowning'},{activity:30,label:'Sundowning'},
    {activity:25,label:'Sundowning'},{activity:9,label:'Evening'},{activity:9,label:'Evening'},
    {activity:4,label:'Pre-bed'},{activity:2,label:'Asleep'},{activity:2,label:'Asleep'},
  ],
  bathroom: [
    {activity:0,label:''},{activity:20,label:'Night trip'},{activity:0,label:''},{activity:20,label:'Night trip'},
    {activity:0,label:''},{activity:18,label:'Night trip'},{activity:22,label:'Hygiene'},
    {activity:0,label:'At dining'},{activity:12,label:'Hygiene'},{activity:0,label:''},{activity:0,label:''},
    {activity:15,label:'Visit'},{activity:0,label:'At dining'},{activity:0,label:''},{activity:15,label:'Visit'},
    {activity:0,label:''},{activity:0,label:''},{activity:10,label:'Pre-dinner'},
    {activity:0,label:''},{activity:0,label:''},{activity:10,label:'Eve hygiene'},
    {activity:8,label:'Pre-bed'},{activity:0,label:''},{activity:0,label:''},
  ],
  entry: [
    {activity:0,label:''},{activity:0,label:''},{activity:0,label:''},{activity:0,label:''},
    {activity:0,label:''},{activity:0,label:''},{activity:12,label:'Care check-in'},
    {activity:18,label:'Departure ↗'},{activity:18,label:'Return ↙'},{activity:10,label:'Care check-in'},
    {activity:0,label:''},{activity:10,label:'Care check-in'},{activity:18,label:'Lunch ↗ ↙'},
    {activity:0,label:''},{activity:0,label:''},{activity:14,label:'Sundowning'},
    {activity:18,label:'Sundowning'},{activity:14,label:'Sundowning'},{activity:10,label:'Sundowning'},
    {activity:12,label:'Care check-in'},{activity:0,label:''},{activity:10,label:'Care check-in'},
    {activity:0,label:''},{activity:0,label:''},
  ],
};

function getScenarioProfiles(key: ScenarioKey): Record<string, HourProfile[]> {
  const b = BASE_PROFILES;
  const patch = (zone: string, patches: [number, HourProfile][]) => {
    const arr = [...b[zone]];
    patches.forEach(([h, p]) => { arr[h] = p; });
    return arr;
  };
  if (key === 'normal')    return b;
  if (key === 'fall')      return { ...b,
    bathroom: patch('bathroom', [[3,{activity:45,label:'⚠ Fall — On Floor'}],[4,{activity:28,label:'Recovery'}]]) };
  if (key === 'wandering') return { ...b,
    living_room: patch('living_room', [[1,{activity:35,label:'Wandering'}],[2,{activity:38,label:'Wandering'}],[3,{activity:32,label:'Wandering'}],[4,{activity:22,label:'Settling'}]]),
    entry: patch('entry', [[1,{activity:42,label:'Door checking'}],[2,{activity:48,label:'Door checking'}],[3,{activity:35,label:'Door checking'}],[4,{activity:18,label:'Settling'}]]) };
  if (key === 'isolation') {
    const s = (arr: HourProfile[]) => arr.map(p => ({ activity: Math.max(0,Math.floor(p.activity*0.07)), label: p.activity > 15 ? '…' : '' }));
    return { living_room: s(b.living_room), bathroom: s(b.bathroom), entry: s(b.entry) };
  }
  if (key === 'sundowning') return { ...b,
    living_room: patch('living_room', [[16,{activity:52,label:'Sundowning ⚠'}],[17,{activity:58,label:'Sundowning ⚠'}],[18,{activity:50,label:'Sundowning'}],[19,{activity:40,label:'Fading'}]]),
    entry: patch('entry', [[16,{activity:44,label:'Door panic'}],[17,{activity:52,label:'Door panic ⚠'}],[18,{activity:40,label:'Door panic'}],[19,{activity:25,label:'Settling'}]]) };
  if (key === 'care_visit') return { ...b,
    living_room: patch('living_room', [[10,{activity:42,label:'↗ Care visit'}],[14,{activity:40,label:'↗ Care visit'}],[18,{activity:38,label:'↗ Family visit'}]]),
    entry: patch('entry', [[9,{activity:35,label:'Arrival'}],[10,{activity:52,label:'↗ Arrival/dept'}],[11,{activity:35,label:'Departure'}],[13,{activity:32,label:'Arrival'}],[14,{activity:48,label:'↗ Arrival/dept'}],[15,{activity:32,label:'Departure'}],[17,{activity:35,label:'Arrival'}],[18,{activity:48,label:'↗ Arrival/dept'}],[19,{activity:35,label:'Departure'}]]) };
  return b;
}

const CLI_FULL = `# Prerequisites
eval "$(./scripts/resolve_env.sh dev)"
export AWS_PROFILE=pilot AWS_DEFAULT_REGION=us-east-1

# Dry-run first
python3 scripts/generate_sim_frames.py --fps 18 --dry-run

# Full 12-room pilot at 18 fps
python3 scripts/generate_sim_frames.py --fps 18

# Specific rooms, custom date, scenario
python3 scripts/generate_sim_frames.py --rooms 301 302 303 --date 2026-05-19 --scenario fall

# Registry entries only (re-sync after DynamoDB changes)
python3 scripts/generate_sim_frames.py --registry-only`;

// ── Ella AI portrait ──────────────────────────────────────────────────────────

const ELLA_R = 14;

function EllaPortrait() {
  const fillRef    = useRef<HTMLCanvasElement>(null);
  const siriRef    = useRef<HTMLCanvasElement>(null);
  const siriRafRef = useRef<number>(0);
  const cfgRef = useRef<Record<string, number>>({
    cornerRadius: ELLA_R, speed: 0.63, blobSize: 0.8,
    intensity: 0.71, strokeWidth: 7.5, padding: 0,
  });
  useEffect(() => {
    const canvas = fillRef.current; if (!canvas) return;
    // eslint-disable-next-line @typescript-eslint/no-explicit-any
    const create = function create(e: any, t: any){let a: any,l=e.getContext("2d"),i=0,n=0,r=performance.now(),o=[[188,130,243],[245,185,234],[141,159,255],[255,103,120],[255,186,113],[198,134,255]],s=[{fx:.31,fy:.47,px:0,py:.5*Math.PI},{fx:.53,fy:.29,px:Math.PI,py:1.2*Math.PI},{fx:.41,fy:.67,px:.7*Math.PI,py:0},{fx:.23,fy:.53,px:1.5*Math.PI,py:.8*Math.PI},{fx:.59,fy:.37,px:.3*Math.PI,py:1.7*Math.PI},{fx:.43,fy:.61,px:1.1*Math.PI,py:.3*Math.PI}],h=["#BC82F3","#F5B9EA","#8D9FFF","#FF6778","#FFBA71","#C686FF"],d=[...h],m=[...h],c=1,p=.45,g=(e: string)=>{let t=parseInt(e.replace("#",""),16);return[t>>16&255,t>>8&255,255&t]},u=()=>{let t=e.getBoundingClientRect();e.width=t.width||window.innerWidth,e.height=t.height||window.innerHeight},b=(e: number,t: number,a: number,i: number,n: number)=>{n=Math.max(0,Math.min(n,a/2,i/2)),l.beginPath(),l.moveTo(e+n,t),l.lineTo(e+a-n,t),l.arcTo(e+a,t,e+a,t+n,n),l.lineTo(e+a,t+i-n),l.arcTo(e+a,t+i,e+a-n,t+i,n),l.lineTo(e+n,t+i),l.arcTo(e,t+i,e,t+i-n,n),l.lineTo(e,t+n),l.arcTo(e,t,e+n,t,n),l.closePath()},f=(u: number)=>{let y=Math.min((u-r)/1e3,.05);r=u;let M=t(),x=e.width,w=e.height,k=x/2,S=w/2,v=Math.min(x,w);i+=M.speed*y,n+=.4*y,c=Math.min(1,c+y/.55),(p-=y)<=0&&c>=1&&(p=.4+.15*Math.random(),d=[...m],c=0,m=[...h].sort(()=>Math.random()-.5));let C=d.map((e: string,t: number)=>((e: string,t: string,a: number)=>{let[l,i,n]=g(e),[r,o,s]=g(t);return`rgb(${Math.round(l+(r-l)*a)},${Math.round(i+(o-i)*a)},${Math.round(n+(s-n)*a)})`})(e,m[t],c));l.clearRect(0,0,x,w),l.fillStyle="#080810",l.fillRect(0,0,x,w);let A=M.padding,R=M.strokeWidth,F=M.intensity,I=x-2*A,P=w-2*A,$=M.cornerRadius,z=v*M.blobSize;l.save(),b(A,A,I,P,$),l.clip(),l.globalCompositeOperation="screen",s.forEach((e: any,t: number)=>{let[a,n,r]=o[t],s=k+.4*I*Math.sin(i*e.fx+e.px),h=S+.4*P*Math.cos(i*e.fy+e.py),d=l.createRadialGradient(s,h,0,s,h,z);d.addColorStop(0,`rgba(${a},${n},${r},${.82*F})`),d.addColorStop(.42,`rgba(${a},${n},${r},${.36*F})`),d.addColorStop(1,`rgba(${a},${n},${r},0)`),l.beginPath(),l.arc(s,h,z,0,2*Math.PI),l.fillStyle=d,l.fill()}),l.restore();let T=(e: number,t: number,a: number)=>{let i: any;l.save(),t>0&&(l.filter=`blur(${t}px)`),l.globalAlpha=a,i=l.createConicGradient(n-Math.PI/2,k,S),C.forEach((e: string,t: number)=>i.addColorStop(t/C.length,e)),i.addColorStop(1,C[0]),l.strokeStyle=i,l.lineWidth=e,l.lineCap="round",b(A,A,I,P,$),l.stroke(),l.restore()};T(4.5*R,26*F,.3*F),T(2.8*R,14*F,.5*F),T(1.6*R,5*F,.72*F),T(R,0,1),a=requestAnimationFrame(f)};u(),a=requestAnimationFrame(f);let y=new ResizeObserver(()=>u());return y.observe(e),()=>{cancelAnimationFrame(a),y.disconnect()}};
    return create(canvas, () => cfgRef.current);
  }, []);
  useEffect(() => {
    const canvas = siriRef.current; if (!canvas) return;
    const ctx = canvas.getContext('2d')!;
    const COLORS = ['#BC82F3','#F5B9EA','#8D9FFF','#FF6778','#FFBA71','#C686FF'];
    const LAYERS = [{w:7,blur:5,alpha:0.32,tick:500,speed:0.025},{w:5,blur:3,alpha:0.40,tick:400,speed:0.030},{w:3,blur:1,alpha:0.50,tick:400,speed:0.040},{w:2,blur:0,alpha:0.60,tick:400,speed:0.060}];
    const rnd = () => Array.from({length:6},()=>Math.random()).sort((a,b)=>a-b);
    const states = LAYERS.map(l=>({cur:rnd(),target:rnd(),speed:l.speed,lastTick:0,tick:l.tick}));
    const resize = () => {
      const p = canvas.parentElement; if (!p) return;
      canvas.style.left='0'; canvas.style.top='0';
      canvas.style.width=`${p.offsetWidth}px`; canvas.style.height=`${p.offsetHeight}px`;
      canvas.width=p.offsetWidth; canvas.height=p.offsetHeight;
    };
    resize();
    const ro = new ResizeObserver(resize); ro.observe(canvas.parentElement!);
    const frame = (t: number) => {
      const W=canvas.width,H=canvas.height; ctx.clearRect(0,0,W,H);
      LAYERS.forEach((layer,i)=>{
        const s=states[i];
        if(t-s.lastTick>layer.tick){s.target=rnd();s.lastTick=t;}
        s.cur=s.cur.map((v,j)=>v+(s.target[j]-v)*s.speed);
        const sorted=s.cur.map((pos,j)=>({pos,col:COLORS[j]})).sort((a,b)=>a.pos-b.pos);
        const grad=ctx.createConicGradient(0,W/2,H/2);
        sorted.forEach(({pos,col})=>grad.addColorStop(pos,col));
        grad.addColorStop(1,sorted[0].col);
        ctx.save();
        if(layer.blur>0) ctx.filter=`blur(${layer.blur}px)`;
        ctx.globalAlpha=layer.alpha; ctx.strokeStyle=grad; ctx.lineWidth=layer.w;
        const ins=layer.w/2;
        ctx.beginPath();
        (ctx as CanvasRenderingContext2D & {roundRect(...a: number[]):void})
          .roundRect(ins,ins,W-ins*2,H-ins*2,Math.max(ELLA_R-ins,4));
        ctx.stroke(); ctx.restore();
      });
      siriRafRef.current=requestAnimationFrame(frame);
    };
    siriRafRef.current=requestAnimationFrame(frame);
    return()=>{cancelAnimationFrame(siriRafRef.current);ro.disconnect();};
  }, []);
  return (
    <div>
      <div style={{position:'relative',borderRadius:ELLA_R,aspectRatio:'4/5'}}>
        <div style={{position:'absolute',inset:0,borderRadius:ELLA_R,overflow:'hidden'}}>
          <canvas ref={fillRef} style={{position:'absolute',inset:0,width:'100%',height:'100%',pointerEvents:'none'}} />
        </div>
        <canvas ref={siriRef} style={{position:'absolute',pointerEvents:'none',zIndex:2}} />
      </div>
      <div style={{marginTop:14,display:'flex',flexDirection:'column',gap:5}}>
        <div style={{fontFamily:SERIF,fontSize:17,fontWeight:300,color:C.text,lineHeight:1.2}}>
          Ella AI <em style={{fontStyle:'italic',color:C.text3}}>Nurse Assistant</em>
        </div>
        <a href="https://www.ellamemory.com" target="_blank" rel="noopener noreferrer"
          style={{fontFamily:MONO,fontSize:10,letterSpacing:'0.06em',color:C.text4,textDecoration:'none',transition:'color 0.15s'}}
          onMouseEnter={e=>(e.currentTarget.style.color=C.navy)}
          onMouseLeave={e=>(e.currentTarget.style.color=C.text4)}>
          www.ellamemory.com
        </a>
      </div>
    </div>
  );
}

// ── Pipeline Board ────────────────────────────────────────────────────────────

const STAGE_COLORS: Record<StageStatus, { bg: string; border: string; text: string }> = {
  idle:        { bg: C.bg2,                    border: C.line,             text: C.text4  },
  pending:     { bg: 'rgba(180,83,9,0.06)',     border: C.amber,            text: C.amber  },
  running:     { bg: 'rgba(0,113,227,0.08)',    border: C.blue,             text: C.blue   },
  complete:    { bg: 'rgba(34,197,94,0.08)',    border: 'rgba(34,197,94,0.5)', text: C.green },
  error:       { bg: 'rgba(239,68,68,0.08)',    border: C.red,              text: C.red    },
  unavailable: { bg: C.bg2,                    border: C.line,             text: C.text4  },
};

function StageBox({ stage, completedAt }: { stage: PipelineStageData; completedAt?: string }) {
  const s = STAGE_COLORS[stage.status];
  const ts = completedAt ? new Date(completedAt).toLocaleTimeString([],{hour:'2-digit',minute:'2-digit',second:'2-digit'}) : null;
  return (
    <div style={{
      flex: 1, minWidth: 0, padding: '14px 16px', borderRadius: 10,
      background: s.bg, border: `1px solid ${s.border}`, position: 'relative',
    }}>
      {stage.status === 'running' && (
        <span style={{
          position:'absolute',top:10,right:10,width:7,height:7,borderRadius:'50%',
          background:C.blue,animation:'sipulse 1.2s ease-in-out infinite',
        }} />
      )}
      {stage.status === 'complete' && (
        <span style={{position:'absolute',top:8,right:10,color:C.green,fontSize:12,fontWeight:600}}>✓</span>
      )}
      {stage.status === 'error' && (
        <span style={{position:'absolute',top:8,right:10,color:C.red,fontSize:12}}>✕</span>
      )}
      <div style={{fontFamily:MONO,fontSize:11,color:s.text,fontWeight:600,marginBottom:2}}>{stage.label}</div>
      <div style={{fontFamily:MONO,fontSize:9,color:C.text4,marginBottom:6}}>{stage.sub}</div>
      {stage.detail && (
        <div style={{fontFamily:MONO,fontSize:9,color:s.text,opacity:0.85,lineHeight:1.45,marginBottom:6}}>{stage.detail}</div>
      )}
      <div style={{
        fontFamily:MONO,fontSize:9,textTransform:'uppercase',letterSpacing:'0.08em',
        color: stage.status === 'unavailable' ? C.text4 : s.text,
        opacity: stage.status === 'idle' ? 0.55 : 1,
      }}>
        {stage.status === 'unavailable' ? 'n/a' : stage.status}
      </div>
      {ts && (
        <div style={{fontFamily:MONO,fontSize:8,color:C.text4,marginTop:4}}>{ts}</div>
      )}
    </div>
  );
}

function PipelineConnector({ from, to }: { from: StageStatus; to: StageStatus }) {
  const active  = from === 'complete' || from === 'running';
  const color   = from === 'complete' ? C.green : from === 'running' ? C.blue : 'rgba(0,0,0,0.13)';
  const dotDur  = from === 'running' ? '1.2s' : '2s';
  return (
    <svg width={52} height={24} style={{flexShrink:0,overflow:'visible',alignSelf:'center'}}>
      <line x1={2} y1={12} x2={46} y2={12} stroke={color} strokeWidth={active?1.5:1} strokeDasharray={active?'0':'4 3'} />
      <polyline points="40,7 46,12 40,17" stroke={color} strokeWidth={1.5} fill="none" />
      {active && (
        <>
          <circle r={3} fill={color} opacity={0.9}>
            <animateMotion dur={dotDur} repeatCount="indefinite" path="M2,12 L46,12" />
          </circle>
          <circle r={2} fill={color} opacity={0.45}>
            <animateMotion dur={dotDur} begin="0.4s" repeatCount="indefinite" path="M2,12 L46,12" />
          </circle>
        </>
      )}
    </svg>
  );
}

function PipelineBoard({ stages, timestamps }: { stages: PipelineStageData[]; timestamps: Record<string,string> }) {
  return (
    <div style={{display:'flex',alignItems:'stretch',gap:0,width:'100%'}}>
      {stages.map((stage, i) => (
        <div key={stage.key} style={{display:'flex',alignItems:'center',flex:'1 1 0',minWidth:0}}>
          <StageBox stage={stage} completedAt={timestamps[stage.key]} />
          {i < stages.length - 1 && (
            <PipelineConnector from={stage.status} to={stages[i+1].status} />
          )}
        </div>
      ))}
    </div>
  );
}

// ── Pilot Roster Card ─────────────────────────────────────────────────────────

function PilotRosterCard({
  room, rawCount, goldenCount,
}: {
  room: typeof PILOT_ROOMS[number];
  rawCount: number;
  goldenCount: number;
}) {
  const hasRaw    = rawCount > 0;
  const hasGolden = goldenCount > 0;
  return (
    <div className="hcard" style={{
      background:C.bg,border:`1px solid ${C.line}`,borderRadius:14,
      padding:'18px 20px',boxShadow:'0 2px 8px rgba(0,0,0,0.04)',
    }}>
      <div style={{display:'flex',alignItems:'flex-start',justifyContent:'space-between',marginBottom:12}}>
        <div>
          <div style={{fontFamily:MONO,fontSize:20,color:C.navy,fontWeight:700,lineHeight:1}}>{room.room}</div>
          <div style={{fontFamily:MONO,fontSize:9,color:C.text4,marginTop:4,letterSpacing:'0.04em'}}>{room.subject}</div>
        </div>
        <a href={room.dashboardUrl} target="_blank" rel="noopener noreferrer"
          style={{
            fontFamily:MONO,fontSize:9,color:hasGolden?C.blue:C.text4,
            textDecoration:'none',letterSpacing:'0.06em',
            padding:'4px 10px',borderRadius:6,
            background:hasGolden?'rgba(0,113,227,0.08)':C.bg2,
            border:`1px solid ${hasGolden?'rgba(0,113,227,0.2)':C.line}`,
            transition:'all 0.15s',
          }}>ella →</a>
      </div>
      <div style={{display:'flex',gap:5,marginBottom:10}}>
        {ZONES.map(z => (
          <div key={z.suffix} style={{
            flex:1,padding:'5px 4px',borderRadius:6,textAlign:'center',
            background:hasRaw?`rgba(${z.rgb},0.08)`:C.bg2,
            border:`1px solid ${hasRaw?`rgba(${z.rgb},0.22)`:C.line}`,
          }}>
            <div style={{width:6,height:6,borderRadius:'50%',background:hasRaw?z.color:C.text4,margin:'0 auto 3px'}} />
            <div style={{fontFamily:MONO,fontSize:8.5,color:hasRaw?z.color:C.text4}}>{z.suffix}</div>
          </div>
        ))}
      </div>
      <div style={{display:'flex',gap:5}}>
        {[['raw',hasRaw],[`golden`,hasGolden]].map(([lbl,has]) => (
          <div key={String(lbl)} style={{
            fontFamily:MONO,fontSize:8.5,padding:'3px 7px',borderRadius:4,
            background:has?'rgba(34,197,94,0.08)':C.bg2,
            color:has?C.green:C.text4,
            border:`1px solid ${has?'rgba(34,197,94,0.25)':C.line}`,
          }}>{lbl}{has?' ✓':' —'}</div>
        ))}
      </div>
    </div>
  );
}

// ── Scenario-aware Behavioral Timeline ───────────────────────────────────────

function ScenarioTimeline({ scenarioKey }: { scenarioKey: ScenarioKey }) {
  const profiles = getScenarioProfiles(scenarioKey);
  const MAX_ACT = scenarioKey === 'sundowning' ? 60 : 45;
  const W=824; const TH=32; const GAP=20; const PX=8; const PY=4;
  const SVG_H = PY + ZONES.length * TH + (ZONES.length - 1) * GAP + 22;
  return (
    <svg viewBox={`0 0 840 ${SVG_H}`} preserveAspectRatio="none" style={{width:'100%',height:SVG_H+8,display:'block'}}>
      {ZONES.map((z,zi) => {
        const profile = profiles[z.key] || [];
        const groupY  = PY + zi*(TH+GAP);
        const colW    = W/24;
        return (
          <g key={z.key}>
            <rect x={PX} y={groupY} width={W} height={TH} fill="rgba(0,0,0,0.035)" rx="3" />
            {profile.map((p,h) => {
              if (!p || p.activity === 0) return null;
              const op = 0.10 + (p.activity/MAX_ACT)*0.72;
              const isAlert = p.label?.startsWith('⚠');
              return <rect key={h} x={PX+(h/24)*W+1} y={groupY} width={colW-2} height={TH}
                fill={isAlert?C.red:z.color} opacity={Math.min(1,op)} rx="2" />;
            })}
            {profile.map((p,h) => {
              if (!p || !p.label || p.activity < 8) return null;
              const cx = PX+(h/24)*W+colW/2;
              return <text key={h} x={cx} y={groupY+TH/2+3.5} textAnchor="middle"
                style={{fontFamily:'var(--font-jetbrains-mono,monospace)',fontSize:7,fill:p.label.startsWith('⚠')?'#fff':z.color,opacity:0.95,letterSpacing:'0.02em'}}>
                {p.label.replace('⚠ ','')}
              </text>;
            })}
            <text x={PX} y={groupY-5}
              style={{fontFamily:'var(--font-jetbrains-mono,monospace)',fontSize:9,fill:z.color,letterSpacing:'0.08em'}}>
              {z.label.toUpperCase()}
            </text>
          </g>
        );
      })}
      {[0,3,6,9,12,15,18,21].map(h=>(
        <text key={h} x={PX+(h/24)*W} y={SVG_H-3} textAnchor={h===0?'start':'middle'}
          style={{fontFamily:'var(--font-jetbrains-mono,monospace)',fontSize:8.5,fill:'rgba(0,0,0,0.28)'}}>
          {h===0?'12am':h<12?`${h}am`:h===12?'12pm':`${h-12}pm`}
        </text>
      ))}
    </svg>
  );
}

// ── Athena Playground ─────────────────────────────────────────────────────────

function AthenaPlayground({ date: defaultDate, credentialsOk }: { date: string; credentialsOk: boolean }) {
  const [queryDate, setQueryDate] = useState(defaultDate);
  const [activeQ, setActiveQ] = useState(0);
  const [loading, setLoading] = useState(false);
  const [results, setResults] = useState<Record<string,unknown>[]|null>(null);
  const [error, setError] = useState('');
  const date = queryDate;

  const QUERIES = [
    { title: 'Activity Index — full day', queryType: 'activity_index',
      desc: 'SUM of AmbientActivityCounts per minute for one resident',
      sql: `SELECT minute, AmbientActivityIndex, AmbientOccupancy, AmbientPosture\nFROM ambient_dev_raw.v_ambient_activity_index\nWHERE date='${date}'\n  AND facility='FAC-MOCAREV-001'\n  AND subject='MOCAREV-0001'\nORDER BY minute;` },
    { title: 'Zone Activity — per-zone breakdown', queryType: 'zone_activity',
      desc: 'Per-minute activity counts filterable by zone',
      sql: `SELECT minute, zone, AmbientActivityCounts, AmbientOccupancy\nFROM ambient_dev_raw.v_zone_activity\nWHERE date='${date}'\n  AND facility='FAC-MOCAREV-001'\n  AND subject='MOCAREV-0001'\nORDER BY zone, minute;` },
    { title: 'Frame counts — all 12 subjects', queryType: 'frame_counts',
      desc: 'Verify all rooms have golden combine data',
      sql: `SELECT subject, COUNT(*) AS frame_count,\n  MIN(captured_at) AS first_frame\nFROM ambient_dev_raw.golden_frames\nWHERE date='${date}'\n  AND facility='FAC-MOCAREV-001'\nGROUP BY subject ORDER BY subject;` },
    { title: 'Posture scan — fall detection', queryType: 'posture_scan',
      desc: 'Find "On Floor" events in bathroom zone across all residents',
      sql: `SELECT subject, minute, AmbientPosture, AmbientOccupancy\nFROM ambient_dev_raw.v_zone_activity\nWHERE date='${date}'\n  AND facility='FAC-MOCAREV-001'\n  AND zone='bathroom'\n  AND AmbientPosture='On Floor'\nORDER BY subject, minute;` },
  ];

  const runQuery = async () => {
    setLoading(true); setResults(null); setError('');
    try {
      const res = await fetch('/api/simulationlab/athena', {
        method:'POST', headers:{'Content-Type':'application/json'},
        body: JSON.stringify({ date, facility:'FAC-MOCAREV-001', subject:'MOCAREV-0001', queryType: QUERIES[activeQ].queryType }),
      });
      const data = await res.json();
      if (data.success) setResults(data.rows ?? []);
      else setError(data.error ?? 'Query failed');
    } catch { setError('Network error'); }
    setLoading(false);
  };

  const exportCsv = () => {
    if (!results?.length) return;
    const headers = Object.keys(results[0]);
    const lines = [headers.join(','), ...results.map(r => headers.map(h => JSON.stringify(r[h] ?? '')).join(','))];
    const blob = new Blob([lines.join('\n')], { type: 'text/csv' });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url; a.download = `athena-${QUERIES[activeQ].queryType}-${date}.csv`;
    a.click(); URL.revokeObjectURL(url);
  };

  const q = QUERIES[activeQ];
  return (
    <div>
      <div style={{display:'flex',gap:12,marginBottom:16,alignItems:'center',flexWrap:'wrap'}}>
        <span style={{fontFamily:MONO,fontSize:10.5,color:C.text4}}>Date</span>
        <input type="date" value={queryDate} onChange={e=>{setQueryDate(e.target.value);setResults(null);setError('');}}
          style={{fontFamily:MONO,fontSize:12,padding:'6px 12px',borderRadius:8,border:`1px solid ${C.lineM}`,background:'#fff',color:'#1D1D1F',outline:'none',cursor:'pointer',colorScheme:'light'}} />
      </div>
      <div style={{display:'flex',gap:8,marginBottom:20,flexWrap:'wrap'}}>
        {QUERIES.map((qr,i) => (
          <button key={i} onClick={()=>{setActiveQ(i);setResults(null);setError('');}}
            style={{
              fontFamily:MONO,fontSize:10.5,padding:'7px 14px',borderRadius:8,cursor:'pointer',
              background:i===activeQ?C.navy:C.bg2,
              color:i===activeQ?'#fff':C.text3,
              border:`1px solid ${i===activeQ?C.navy:C.line}`,
              transition:'all 0.15s',
            }}>{qr.title}</button>
        ))}
      </div>
      <div style={{fontFamily:MONO,fontSize:10.5,color:C.text3,marginBottom:14}}>{q.desc}</div>
      <div style={{borderRadius:12,overflow:'hidden',border:`1px solid ${C.lineM}`,marginBottom:16}}>
        <div style={{display:'flex',alignItems:'center',justifyContent:'space-between',padding:'9px 16px',background:'#1A1E26',borderBottom:'1px solid rgba(255,255,255,0.07)'}}>
          <span style={{fontFamily:MONO,fontSize:10,color:'rgba(255,255,255,0.3)'}}>sql</span>
          <div style={{display:'flex',gap:8}}>
            <CopyButton text={q.sql} />
            {credentialsOk && (
              <button onClick={runQuery} disabled={loading}
                style={{
                  fontFamily:MONO,fontSize:10.5,padding:'4px 12px',borderRadius:4,
                  background:loading?'rgba(0,113,227,0.2)':'rgba(0,113,227,0.15)',
                  color:C.blue,border:'1px solid rgba(0,113,227,0.3)',
                  cursor:loading?'default':'pointer',transition:'all 0.15s',
                }}>
                {loading ? 'Running…' : '▶ Run'}
              </button>
            )}
          </div>
        </div>
        <pre style={{margin:0,padding:'16px 18px',fontFamily:MONO,fontSize:12,lineHeight:1.75,color:'#ABB2BF',background:'#1A1E26',overflowX:'auto'}}>
          {q.sql.split('\n').map((line,i)=>{
            if(line.trim().startsWith('--')) return <span key={i} style={{color:'#5C6370'}}>{line}{'\n'}</span>;
            const kws = ['SELECT','FROM','WHERE','AND','ORDER','BY','GROUP','IN','COUNT','MIN','MAX','AS','LIMIT'];
            const colored = kws.reduce((s,k)=>s.replace(new RegExp(`\\b${k}\\b`,'g'),`\x00${k}\x01`), line);
            return <span key={i}>{colored.split(/\x00|\x01/).map((t,j)=>kws.includes(t)?<span key={j} style={{color:'#C678DD'}}>{t}</span>:<span key={j}>{t}</span>)}{'\n'}</span>;
          })}
        </pre>
      </div>
      {error && <div style={{fontFamily:MONO,fontSize:11,color:C.red,padding:'10px 14px',background:'rgba(239,68,68,0.06)',borderRadius:8,border:`1px solid rgba(239,68,68,0.2)`,marginBottom:12}}>{error}</div>}
      {!credentialsOk && (
        <div style={{fontFamily:MONO,fontSize:11,color:C.text3,padding:'10px 14px',background:C.bg2,borderRadius:8,border:`1px solid ${C.line}`}}>
          Configure <span style={{color:C.navy}}>AWS_ACCESS_KEY_ID</span> + <span style={{color:C.navy}}>AWS_SECRET_ACCESS_KEY</span> in Vercel env settings to run queries live.
        </div>
      )}
      {results && (
        <div style={{background:C.bg,border:`1px solid ${C.line}`,borderRadius:12,overflow:'hidden'}}>
          <div style={{padding:'10px 16px',borderBottom:`1px solid ${C.line}`,background:C.bg2,display:'flex',alignItems:'center',justifyContent:'space-between'}}>
            <span style={{fontFamily:MONO,fontSize:10.5,color:C.text4}}>{results.length} rows returned</span>
            <button onClick={exportCsv} style={{fontFamily:MONO,fontSize:10,padding:'3px 10px',borderRadius:5,border:`1px solid ${C.line}`,background:C.bg,color:C.text3,cursor:'pointer'}}>↓ CSV</button>
          </div>
          <div style={{overflowX:'auto',maxHeight:280}}>
            <table style={{width:'100%',borderCollapse:'collapse',fontSize:11}}>
              <thead>
                <tr style={{background:C.bg2}}>
                  {Object.keys(results[0]||{}).map(k=>(
                    <th key={k} style={{fontFamily:MONO,fontSize:9.5,color:C.text4,textTransform:'uppercase',letterSpacing:'0.08em',padding:'8px 14px',textAlign:'left',fontWeight:500,borderBottom:`1px solid ${C.line}`}}>{k}</th>
                  ))}
                </tr>
              </thead>
              <tbody>
                {results.slice(0,50).map((row,i)=>(
                  <tr key={i} style={{background:i%2===1?C.bg2:C.bg,borderBottom:`1px solid ${C.line}`}}>
                    {Object.values(row).map((v,j)=>(
                      <td key={j} style={{fontFamily:MONO,fontSize:11,color:C.text2,padding:'7px 14px',whiteSpace:'nowrap'}}>{String(v??'—')}</td>
                    ))}
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </div>
      )}
    </div>
  );
}

// ── Cost Model ────────────────────────────────────────────────────────────────

function CostModel({ rooms }: { rooms: number }) {
  const devices  = rooms * 3;
  const pqGB     = (pq_mb * devices) / 1024;
  const rows = [
    { service:'S3 PUT requests',       formula:`${devices} files × $0.000005`,       perRun: (devices/1000)*0.005,               monthly: (devices/1000)*0.005*30 },
    { service:'S3 Storage (raw+golden)',formula:`${pqGB.toFixed(2)} GB × 2 × $0.023`, perRun: 0,                                  monthly: pqGB*2*30*0.023 },
    { service:'Lambda golden-combine', formula:'600s × 256 MB × $0.0000167/GB-s',    perRun: 600*(256/1024)*0.0000166667+0.0000002, monthly:(600*(256/1024)*0.0000166667+0.0000002)*30 },
    { service:'Athena scan',           formula:`${(pqGB*0.85).toFixed(3)} GB × $5/TB`,perRun:(pqGB*0.85/1024)*5,                  monthly:(pqGB*0.85/1024)*5*30 },
  ];
  const totalRun = rows.reduce((s,r)=>s+r.perRun,0);
  const totalMo  = rows.reduce((s,r)=>s+r.monthly,0);
  const fmt$ = (n: number) => n < 0.001 ? `<$0.001` : `$${n.toFixed(3)}`;
  return (
    <div style={{background:C.bg,border:`1px solid ${C.line}`,borderRadius:14,overflow:'hidden',boxShadow:'0 2px 12px rgba(0,0,0,0.04)'}}>
      <table style={{width:'100%',borderCollapse:'collapse'}}>
        <thead>
          <tr style={{background:C.bg2,borderBottom:`1px solid ${C.line}`}}>
            {['Service','Formula','Per run','Per month (daily runs)'].map(h=>(
              <th key={h} style={{fontFamily:MONO,fontSize:10,color:C.text4,textTransform:'uppercase',letterSpacing:'0.1em',padding:'12px 18px',textAlign:'left',fontWeight:500}}>{h}</th>
            ))}
          </tr>
        </thead>
        <tbody>
          {rows.map((r,i)=>(
            <tr key={r.service} style={{background:i%2===1?C.bg2:C.bg,borderBottom:`1px solid ${C.line}`}}>
              <td style={{fontFamily:MONO,fontSize:11,color:C.navy,padding:'11px 18px'}}>{r.service}</td>
              <td style={{fontFamily:MONO,fontSize:10.5,color:C.text3,padding:'11px 18px'}}>{r.formula}</td>
              <td style={{fontFamily:MONO,fontSize:11,color:r.perRun>0?C.text2:C.text4,padding:'11px 18px'}}>{r.perRun>0?fmt$(r.perRun):'—'}</td>
              <td style={{fontFamily:MONO,fontSize:11,color:C.text2,padding:'11px 18px'}}>{fmt$(r.monthly)}</td>
            </tr>
          ))}
          <tr style={{background:C.bg3,borderTop:`1px solid ${C.lineM}`}}>
            <td colSpan={2} style={{fontFamily:MONO,fontSize:11,color:C.text4,padding:'11px 18px',fontWeight:600}}>TOTAL</td>
            <td style={{fontFamily:MONO,fontSize:12,color:C.navy,padding:'11px 18px',fontWeight:600}}>{fmt$(totalRun)}</td>
            <td style={{fontFamily:MONO,fontSize:12,color:C.navy,padding:'11px 18px',fontWeight:600}}>{fmt$(totalMo)}/mo</td>
          </tr>
        </tbody>
      </table>
    </div>
  );
}

// ── Run History ───────────────────────────────────────────────────────────────

function fmtDuration(ms?: number) {
  if (!ms) return '—';
  const s = Math.floor(ms / 1000);
  const m = Math.floor(s / 60);
  return m > 0 ? `${m}m ${s % 60}s` : `${s}s`;
}

function RunHistory({ log, onClear }: { log: RunRecord[]; onClear: () => void }) {
  const STATUS_COLOR: Record<string,string> = {
    running: C.blue, complete: C.green, error: C.red, 'cli-only': C.text3,
  };
  if (log.length === 0) return (
    <div style={{fontFamily:MONO,fontSize:11,color:C.text4,padding:'32px',textAlign:'center'}}>
      No simulation runs recorded — launch one above or run via CLI and reload.
    </div>
  );
  return (
    <div>
      <div style={{background:C.bg,border:`1px solid ${C.line}`,borderRadius:14,overflow:'hidden',boxShadow:'0 2px 8px rgba(0,0,0,0.04)'}}>
        <table style={{width:'100%',borderCollapse:'collapse'}}>
          <thead>
            <tr style={{background:C.bg2,borderBottom:`1px solid ${C.line}`}}>
              {['Started','Date','Scenario','Rooms','Status','Files','Duration'].map(h=>(
                <th key={h} style={{fontFamily:MONO,fontSize:10,color:C.text4,textTransform:'uppercase',letterSpacing:'0.1em',padding:'11px 16px',textAlign:'left',fontWeight:500}}>{h}</th>
              ))}
            </tr>
          </thead>
          <tbody>
            {log.map((r,i)=>{
              const sc = SCENARIOS.find(s=>s.key===r.scenario);
              return (
                <tr key={r.id} style={{background:i%2===1?C.bg2:C.bg,borderBottom:`1px solid ${C.line}`}}>
                  <td style={{fontFamily:MONO,fontSize:10.5,color:C.text3,padding:'10px 16px',whiteSpace:'nowrap'}}>
                    {new Date(r.startedAt).toLocaleTimeString([],{hour:'2-digit',minute:'2-digit'})}
                  </td>
                  <td style={{fontFamily:MONO,fontSize:10.5,color:C.navy,padding:'10px 16px'}}>{r.date}</td>
                  <td style={{padding:'10px 16px'}}>
                    <span style={{fontFamily:MONO,fontSize:10,padding:'2px 8px',borderRadius:4,background:`rgba(0,0,0,0.05)`,color:sc?.accent??C.text3}}>{sc?.label??r.scenario}</span>
                  </td>
                  <td style={{fontFamily:MONO,fontSize:10.5,color:C.text2,padding:'10px 16px'}}>{r.rooms}</td>
                  <td style={{padding:'10px 16px'}}>
                    <span style={{fontFamily:MONO,fontSize:10,color:STATUS_COLOR[r.status]??C.text3,textTransform:'uppercase',letterSpacing:'0.06em'}}>{r.status}</span>
                  </td>
                  <td style={{fontFamily:MONO,fontSize:10.5,color:C.text3,padding:'10px 16px'}}>{r.rawObjects} raw · {r.goldenObjects} golden</td>
                  <td style={{fontFamily:MONO,fontSize:10.5,color:C.text4,padding:'10px 16px'}}>{fmtDuration(r.durationMs)}</td>
                </tr>
              );
            })}
          </tbody>
        </table>
      </div>
      <div style={{marginTop:12,display:'flex',justifyContent:'flex-end'}}>
        <button onClick={onClear} style={{fontFamily:MONO,fontSize:10.5,padding:'6px 14px',borderRadius:6,border:`1px solid ${C.line}`,background:C.bg2,color:C.text4,cursor:'pointer'}}>
          Clear history
        </button>
      </div>
    </div>
  );
}

// ── Coverage Matrix ───────────────────────────────────────────────────────────

function CoverageMatrix({ log }: { log: RunRecord[] }) {
  const completed = log.filter(r => r.status === 'complete');
  const dates = [...new Set(completed.map(r => r.date))].sort().reverse().slice(0, 7);
  if (dates.length === 0) return (
    <div style={{fontFamily:MONO,fontSize:11,color:C.text4,padding:'20px',textAlign:'center'}}>
      No completed runs yet — coverage will appear here.
    </div>
  );
  return (
    <div style={{marginTop:28,overflowX:'auto'}}>
      <div style={{fontFamily:MONO,fontSize:10,color:C.text4,textTransform:'uppercase',letterSpacing:'0.12em',marginBottom:12}}>Scenario Coverage</div>
      <table style={{borderCollapse:'collapse',fontSize:10}}>
        <thead>
          <tr>
            <th style={{fontFamily:MONO,fontSize:9,color:C.text4,padding:'6px 12px 6px 0',textAlign:'left',fontWeight:500,whiteSpace:'nowrap'}}>Scenario</th>
            {dates.map(d => (
              <th key={d} style={{fontFamily:MONO,fontSize:9,color:C.text4,padding:'6px 10px',textAlign:'center',fontWeight:500,whiteSpace:'nowrap'}}>{d.slice(5)}</th>
            ))}
          </tr>
        </thead>
        <tbody>
          {SCENARIOS.map(sc => (
            <tr key={sc.key}>
              <td style={{fontFamily:MONO,fontSize:10,color:sc.accent,padding:'5px 12px 5px 0',whiteSpace:'nowrap'}}>{sc.label}</td>
              {dates.map(d => {
                const hit = completed.some(r => r.date === d && r.scenario === sc.key);
                return (
                  <td key={d} style={{textAlign:'center',padding:'5px 10px'}}>
                    <span style={{fontFamily:MONO,fontSize:10,color:hit?C.green:C.text4}}>{hit?'✓':'—'}</span>
                  </td>
                );
              })}
            </tr>
          ))}
        </tbody>
      </table>
    </div>
  );
}

// ── Validation Panel ──────────────────────────────────────────────────────────

function ValidationPanel({ validation }: { validation: ValidationResult | null }) {
  if (!validation) return null;
  if (validation.status === 'loading') return (
    <div style={{padding:'16px 20px',borderRadius:10,background:'rgba(0,113,227,0.05)',border:`1px solid rgba(0,113,227,0.15)`,fontFamily:MONO,fontSize:11,color:C.blue,marginTop:16}}>
      Validating frame counts across all 12 rooms…
    </div>
  );
  const passed = validation.rooms.filter(r => r.pass).length;
  const total  = validation.rooms.length || 12;
  const allPass = passed === total && total === 12;
  return (
    <div style={{marginTop:16,background:allPass?'rgba(34,197,94,0.05)':'rgba(239,68,68,0.05)',border:`1px solid ${allPass?'rgba(34,197,94,0.2)':'rgba(239,68,68,0.2)'}`,borderRadius:12,padding:'16px 20px'}}>
      <div style={{display:'flex',alignItems:'center',gap:10,marginBottom:12}}>
        <span style={{fontFamily:MONO,fontSize:12,color:allPass?C.green:C.red,fontWeight:600}}>{allPass?'✓ All rooms validated':'⚠ Validation issues'}</span>
        <span style={{fontFamily:MONO,fontSize:10,color:C.text4}}>{passed}/{total} rooms with frames</span>
      </div>
      <div style={{display:'grid',gridTemplateColumns:'repeat(6,1fr)',gap:6}}>
        {PILOT_ROOMS.map(pr => {
          const r = validation.rooms.find(x => x.subject === pr.subject);
          return (
            <div key={pr.room} style={{padding:'6px 8px',borderRadius:6,textAlign:'center',
              background:r?.pass?'rgba(34,197,94,0.08)':r?'rgba(239,68,68,0.08)':'rgba(0,0,0,0.04)',
              border:`1px solid ${r?.pass?'rgba(34,197,94,0.2)':r?'rgba(239,68,68,0.2)':C.line}`}}>
              <div style={{fontFamily:MONO,fontSize:10,color:r?.pass?C.green:r?C.red:C.text4}}>{pr.room}</div>
              <div style={{fontFamily:MONO,fontSize:8,color:C.text4,marginTop:2}}>{r ? r.frameCount.toLocaleString() : '—'}</div>
            </div>
          );
        })}
      </div>
    </div>
  );
}

// ── Signal Check ──────────────────────────────────────────────────────────────

function SignalCheck({ results }: { results: SignalResult[] | null }) {
  if (!results?.length) return null;
  return (
    <div style={{marginTop:12,display:'flex',flexDirection:'column',gap:6}}>
      <div style={{fontFamily:MONO,fontSize:10,color:C.text4,textTransform:'uppercase',letterSpacing:'0.12em',marginBottom:4}}>Scenario Signal Check</div>
      {results.map((r, i) => (
        <div key={i} style={{display:'flex',alignItems:'center',gap:10,padding:'8px 14px',borderRadius:8,
          background:r.loading?'rgba(0,0,0,0.03)':r.pass===null?'rgba(0,0,0,0.03)':r.pass?'rgba(34,197,94,0.06)':'rgba(239,68,68,0.06)',
          border:`1px solid ${r.loading||r.pass===null?C.line:r.pass?'rgba(34,197,94,0.2)':'rgba(239,68,68,0.2)'}`}}>
          <span style={{fontFamily:MONO,fontSize:12,color:r.loading?C.text4:r.pass===null?C.text4:r.pass?C.green:C.red,width:14,textAlign:'center'}}>
            {r.loading?'…':r.pass===null?'?':r.pass?'✓':'✕'}
          </span>
          <div>
            <div style={{fontFamily:MONO,fontSize:11,color:C.text2}}>{r.label}</div>
            <div style={{fontFamily:MONO,fontSize:9.5,color:C.text4,marginTop:1}}>{r.description}</div>
          </div>
        </div>
      ))}
    </div>
  );
}

// ── Narrative Preview ─────────────────────────────────────────────────────────

function NarrativePreview({ data, subject, loading, onFetch, credOk }: {
  data: NarrativeData | null; subject: string; loading: boolean;
  onFetch: (sub: string) => void; credOk: boolean;
}) {
  return (
    <div style={{marginTop:24,padding:'20px 24px',borderRadius:14,background:'rgba(91,33,182,0.04)',border:'1px solid rgba(91,33,182,0.14)'}}>
      <div style={{display:'flex',alignItems:'center',gap:12,marginBottom:14,flexWrap:'wrap'}}>
        <span style={{fontFamily:MONO,fontSize:10,color:C.violet,textTransform:'uppercase',letterSpacing:'0.12em'}}>Ella Narrative Output</span>
        <select value={subject} onChange={e=>onFetch(e.target.value)}
          style={{fontFamily:MONO,fontSize:10.5,padding:'4px 10px',borderRadius:6,border:`1px solid ${C.line}`,background:C.bg2,color:C.navy,outline:'none',cursor:'pointer'}}>
          {PILOT_ROOMS.map(r=><option key={r.subject} value={r.subject}>{r.subject} · Room {r.room}</option>)}
        </select>
        {credOk && (
          <button onClick={()=>onFetch(subject)} disabled={loading}
            style={{fontFamily:MONO,fontSize:10,padding:'4px 12px',borderRadius:6,border:`1px solid rgba(91,33,182,0.25)`,background:'rgba(91,33,182,0.08)',color:C.violet,cursor:loading?'default':'pointer'}}>
            {loading?'Fetching…':'Refresh'}
          </button>
        )}
        {data?.success && data.updatedAt && (
          <span style={{fontFamily:MONO,fontSize:9,color:C.text4,marginLeft:'auto'}}>updated {new Date(data.updatedAt).toLocaleString()}</span>
        )}
      </div>
      {!credOk ? (
        <div style={{fontFamily:MONO,fontSize:11,color:C.text3}}>
          Configure AWS credentials to fetch narrative. Or view on{' '}
          <a href={PILOT_ROOMS.find(r=>r.subject===subject)?.dashboardUrl} target="_blank" rel="noopener noreferrer" style={{color:C.violet}}>ellamemory.com →</a>
        </div>
      ) : loading ? (
        <div style={{fontFamily:MONO,fontSize:11,color:C.text4}}>Fetching from DynamoDB…</div>
      ) : data?.success && data.narrative ? (
        <div style={{fontSize:13.5,color:C.text2,lineHeight:1.75,fontFamily:'var(--font-newsreader,Georgia,serif)',fontWeight:300}}>{data.narrative}</div>
      ) : data ? (
        <div style={{fontFamily:MONO,fontSize:11,color:C.text4}}>
          {data.error ?? 'No narrative available.'}{' '}
          <a href={PILOT_ROOMS.find(r=>r.subject===subject)?.dashboardUrl} target="_blank" rel="noopener noreferrer" style={{color:C.violet}}>View on ellamemory.com →</a>
        </div>
      ) : (
        <div style={{fontFamily:MONO,fontSize:11,color:C.text4}}>
          Pipeline complete — fetching Ella narrative…
        </div>
      )}
    </div>
  );
}

// ── CopyButton ────────────────────────────────────────────────────────────────

function CopyButton({ text }: { text: string }) {
  const [copied, setCopied] = useState(false);
  const copy = useCallback(() => {
    navigator.clipboard.writeText(text).then(() => { setCopied(true); setTimeout(()=>setCopied(false),1800); });
  }, [text]);
  return (
    <button onClick={copy} style={{
      fontFamily:MONO,fontSize:10.5,padding:'4px 10px',borderRadius:4,
      border:'1px solid rgba(255,255,255,0.13)',
      background:copied?'rgba(61,204,145,0.15)':'rgba(255,255,255,0.06)',
      color:copied?'#3DCC91':'rgba(255,255,255,0.5)',
      cursor:'pointer',transition:'all 0.18s',letterSpacing:'0.04em',textTransform:'uppercase',
    }}>
      {copied ? 'Copied' : 'Copy'}
    </button>
  );
}

// ── SectionHead ───────────────────────────────────────────────────────────────

function SectionHead({ num, title, sub }: { num: string; title: string; sub: string }) {
  return (
    <div style={{marginBottom:32}}>
      <div style={{fontFamily:MONO,fontSize:10.5,fontWeight:500,letterSpacing:'0.14em',textTransform:'uppercase',color:C.text4,marginBottom:10}}>{num}</div>
      <h2 style={{fontFamily:SERIF,fontWeight:300,fontSize:'clamp(30px,4vw,44px)',letterSpacing:'-0.02em',color:C.navy,margin:'0 0 8px',lineHeight:1.1}}>{title}</h2>
      <div style={{fontFamily:MONO,fontSize:11,color:C.text3,letterSpacing:'0.06em'}}>{sub}</div>
    </div>
  );
}

function fmt(n: number): string {
  if (n >= 1_000_000) return `${(n/1_000_000).toFixed(2)}M`;
  if (n >= 1_000)     return `${(n/1_000).toFixed(0)}K`;
  return String(n);
}

// ── Main page ─────────────────────────────────────────────────────────────────

export default function SimulationLab() {
  const today = new Date().toISOString().split('T')[0];

  const [scenario,        setScenario]        = useState<ScenarioKey>('normal');
  const [compareScenario, setCompareScenario] = useState<ScenarioKey | null>(null);
  const [runDate,         setRunDate]         = useState(today);
  const [endDate,         setEndDate]         = useState(today);
  const [dateRangeMode,   setDateRangeMode]   = useState(false);
  const [roomScope,       setRoomScope]       = useState<'all'|'first6'|'last6'|'single'>('all');
  const [singleRoom,      setSingleRoom]      = useState('301');
  const [runState,        setRunState]        = useState<'idle'|'running'|'complete'|'error'>('idle');
  const [stages,          setStages]          = useState<PipelineStageData[]>(INIT_STAGES);
  const [stageTimestamps, setStageTimestamps] = useState<Record<string,string>>({});
  const [roomStatuses,    setRoomStatuses]    = useState<Record<string,{rawCount:number;goldenCount:number}>>({});
  const [runLog,          setRunLog]          = useState<RunRecord[]>([]);
  const [runMsg,          setRunMsg]          = useState('');
  const [cliCmd,          setCliCmd]          = useState('');
  const [cliMode,         setCliMode]         = useState(false);
  const [credOk,          setCredOk]          = useState<boolean|null>(null);
  const [histOpen,        setHistOpen]        = useState(false);
  const [overwriteWarning,setOverwriteWarning]= useState(false);
  const [showConfirm,     setShowConfirm]     = useState(false);
  const [validation,      setValidation]      = useState<ValidationResult|null>(null);
  const [signalResults,   setSignalResults]   = useState<SignalResult[]|null>(null);
  const [narrative,       setNarrative]       = useState<NarrativeData|null>(null);
  const [narrativeSubject,setNarrativeSubject]= useState('MOCAREV-0001');
  const [narrativeLoading,setNarrativeLoading]= useState(false);
  const [multiProgress,   setMultiProgress]   = useState<{current:number;total:number}|null>(null);
  const pollingRef        = useRef<ReturnType<typeof setInterval>|null>(null);
  const runStartRef       = useRef<number>(0);
  const currentRunRef     = useRef<RunRecord|null>(null);
  const notifGrantedRef   = useRef(false);

  const applyStatusData = useCallback((data: {
    credentialsConfigured: boolean;
    stages: Record<string,{status:string;detail?:string;count?:number}>;
    roomStatuses?: Record<string,{rawCount:number;goldenCount:number}>;
  }) => {
    setCredOk(data.credentialsConfigured);
    if (data.credentialsConfigured) {
      const now = new Date().toISOString();
      setStageTimestamps(prev => {
        const next = { ...prev };
        for (const [key, stage] of Object.entries(data.stages)) {
          if (stage.status === 'complete' && !prev[key]) next[key] = now;
        }
        return next;
      });
      setStages(INIT_STAGES.map(s => ({
        ...s,
        status: (data.stages[s.key]?.status ?? 'idle') as StageStatus,
        detail: data.stages[s.key]?.detail ?? '',
      })));
      if (data.roomStatuses) setRoomStatuses(data.roomStatuses);
      setOverwriteWarning((data.stages.s3_raw?.count ?? 0) > 0);
    }
  }, []);

  const runValidation = useCallback(async (date: string, sc: ScenarioKey) => {
    setValidation({ status: 'loading', rooms: [] });
    try {
      const res = await fetch('/api/simulationlab/athena', {
        method:'POST', headers:{'Content-Type':'application/json'},
        body: JSON.stringify({ date, facility:'FAC-MOCAREV-001', queryType:'frame_counts' }),
      });
      const data = await res.json();
      if (data.success) {
        const rooms = PILOT_ROOMS.map(pr => {
          const row = (data.rows as Record<string,unknown>[]).find(r => r.subject === pr.subject);
          const fc = row ? Number(row.frame_count ?? 0) : 0;
          return { subject: pr.subject, room: pr.room, frameCount: fc, pass: fc > 0 };
        });
        setValidation({ status: 'done', rooms });
        // Signal check
        const signals = SCENARIO_SIGNALS[sc];
        if (signals?.length) {
          setSignalResults(signals.map(s => ({ label: s.label, description: s.description, pass: null, loading: true })));
          const sigRes = await fetch('/api/simulationlab/athena', {
            method:'POST', headers:{'Content-Type':'application/json'},
            body: JSON.stringify({ date, facility:'FAC-MOCAREV-001', subject:'MOCAREV-0001', queryType: signals[0].queryType }),
          });
          const sigData = await sigRes.json();
          if (sigData.success) {
            setSignalResults(signals.map(s => ({
              label: s.label, description: s.description, loading: false,
              pass: s.check(sigData.rows ?? []),
            })));
          } else {
            setSignalResults(signals.map(s => ({ label: s.label, description: s.description, loading: false, pass: null })));
          }
        }
      } else {
        setValidation({ status: 'done', rooms: [] });
      }
    } catch { setValidation({ status: 'done', rooms: [] }); }
  }, []);

  const fetchNarrative = useCallback(async (subject: string, date: string) => {
    setNarrativeSubject(subject);
    setNarrativeLoading(true);
    try {
      const res = await fetch(`/api/simulationlab/narrative?subject=${subject}&date=${date}`);
      setNarrative(await res.json());
    } catch { setNarrative({ success: false, error: 'Network error' }); }
    setNarrativeLoading(false);
  }, []);

  const pollStatus = useCallback(async (date: string, currentScenario?: ScenarioKey) => {
    try {
      const res = await fetch(`/api/simulationlab/status?date=${date}`);
      const data = await res.json();
      applyStatusData(data);
      if (data.credentialsConfigured && data.stages?.ella?.status === 'complete') {
        setRunState(prev => {
          if (prev === 'running') {
            if (notifGrantedRef.current) {
              try { new Notification('Simulation complete', { body: `Pipeline finished for ${date}`, icon: '/favicon.ico' }); } catch {}
            }
          }
          return 'complete';
        });
        if (pollingRef.current) { clearInterval(pollingRef.current); pollingRef.current = null; }
        if (currentRunRef.current) {
          const elapsed = Date.now() - runStartRef.current;
          const rawC    = data.stages?.s3_raw?.count ?? 0;
          const goldC   = data.stages?.golden?.count ?? 0;
          const updated = { ...currentRunRef.current, status: 'complete' as const, rawObjects: rawC, goldenObjects: goldC, durationMs: elapsed };
          currentRunRef.current = updated;
          setRunLog(prev => [updated, ...prev.filter(r=>r.id!==updated.id).slice(0,18)]);
          if (currentScenario) {
            runValidation(date, currentScenario);
            fetchNarrative('MOCAREV-0001', date);
          }
        }
      }
    } catch { /* silently ignore poll errors */ }
  }, [applyStatusData, runValidation, fetchNarrative]);

  // Initial status load + poll cleanup
  useEffect(() => { pollStatus(runDate); return () => { if (pollingRef.current) clearInterval(pollingRef.current); }; }, [runDate, pollStatus]);

  // Request notification permission on first run attempt
  const requestNotification = useCallback(async () => {
    if (typeof Notification === 'undefined') return;
    if (Notification.permission === 'granted') { notifGrantedRef.current = true; return; }
    if (Notification.permission !== 'denied') {
      const perm = await Notification.requestPermission();
      notifGrantedRef.current = perm === 'granted';
    }
  }, []);

  // localStorage persistence
  useEffect(() => {
    try { const s = localStorage.getItem('sim-run-log'); if (s) setRunLog(JSON.parse(s)); } catch {}
  }, []);
  useEffect(() => {
    try { localStorage.setItem('sim-run-log', JSON.stringify(runLog.slice(0,20))); } catch {}
  }, [runLog]);

  const handleRun = useCallback(async (dateOverride?: string) => {
    const date = dateOverride ?? runDate;
    await requestNotification();
    setRunState('running'); setRunMsg(''); setCliCmd(''); setCliMode(false);
    setValidation(null); setSignalResults(null); setNarrative(null);
    setStageTimestamps({});
    runStartRef.current = Date.now();
    const rooms = roomScope === 'all' ? undefined : roomScope === 'first6' ? ['301','302','303','304','305','306'] : roomScope === 'last6' ? ['307','308','309','310','311','312'] : [singleRoom];
    const roomsLabel = roomScope === 'all' ? 'All 12' : roomScope === 'first6' ? '301–306' : roomScope === 'last6' ? '307–312' : `Room ${singleRoom}`;
    const record: RunRecord = {
      id:`run-${Date.now()}`, startedAt: new Date().toISOString(), date,
      scenario, rooms: roomsLabel,
      fps:FPS, status:'running', rawObjects:0, goldenObjects:0,
    };
    currentRunRef.current = record;
    setRunLog(prev => [record, ...prev.slice(0,18)]);
    const sc = scenario;
    try {
      const res = await fetch('/api/simulationlab/run', {
        method:'POST', headers:{'Content-Type':'application/json'},
        body: JSON.stringify({ date, rooms, fps:FPS, scenario, triggerGolden:true }),
      });
      const data = await res.json();
      if (data.cliMode) {
        setCliMode(true); setCliCmd(data.cliCommand ?? ''); setRunMsg(data.message ?? 'Use CLI — AWS credentials not configured');
        setRunState('idle');
        const updated = { ...record, status:'cli-only' as const };
        currentRunRef.current = updated;
        setRunLog(prev => [updated, ...prev.filter(r=>r.id!==record.id).slice(0,18)]);
        pollingRef.current = setInterval(() => pollStatus(date, sc), 10000);
        return;
      }
      if (!data.success) { setRunState('error'); setRunMsg(data.error ?? 'Run failed'); return; }
      setRunMsg(`Simulation launched · ${data.runId}`);
      pollingRef.current = setInterval(() => pollStatus(date, sc), 8000);
    } catch { setRunState('error'); setRunMsg('Network error — check console'); }
  }, [runDate, scenario, roomScope, singleRoom, pollStatus, requestNotification]);

  const handleMultiRun = useCallback(async () => {
    const start = new Date(runDate); const end = new Date(endDate);
    const dates: string[] = [];
    const cur = new Date(start);
    while (cur <= end && dates.length < 14) {
      dates.push(cur.toISOString().split('T')[0]);
      cur.setDate(cur.getDate() + 1);
    }
    if (!dates.length) return;
    setMultiProgress({ current: 0, total: dates.length });
    const rooms = roomScope === 'all' ? undefined : roomScope === 'first6' ? ['301','302','303','304','305','306'] : roomScope === 'last6' ? ['307','308','309','310','311','312'] : [singleRoom];
    for (let i = 0; i < dates.length; i++) {
      setMultiProgress({ current: i + 1, total: dates.length });
      try {
        await fetch('/api/simulationlab/run', {
          method:'POST', headers:{'Content-Type':'application/json'},
          body: JSON.stringify({ date: dates[i], rooms, fps:18, scenario, triggerGolden:true }),
        });
      } catch { /* continue */ }
      if (i < dates.length - 1) await new Promise(r => setTimeout(r, 2000));
    }
    setMultiProgress(null);
    setRunMsg(`${dates.length} simulation${dates.length>1?'s':''} launched for ${dates[0]}–${dates[dates.length-1]}`);
  }, [runDate, endDate, roomScope, singleRoom, scenario]);

  const activeSc = SCENARIOS.find(s=>s.key===scenario)!;
  const roomCount = roomScope === 'all' ? 12 : roomScope === 'single' ? 1 : 6;

  return (
    <>
      <style>{`
        @keyframes sfade { from { opacity:0; transform:translateY(18px) } to { opacity:1; transform:translateY(0) } }
        @keyframes sipulse { 0%,100% { opacity:1; transform:scale(1) } 50% { opacity:0.5; transform:scale(1.5) } }
        .s0 { animation: sfade 0.65s 0s    ease both }
        .s1 { animation: sfade 0.65s 0.12s ease both }
        .s2 { animation: sfade 0.65s 0.24s ease both }
        .s3 { animation: sfade 0.65s 0.38s ease both }
        .s4 { animation: sfade 0.65s 0.52s ease both }
        .hcard { transition: transform 0.2s ease, box-shadow 0.2s ease; }
        .hcard:hover { transform: translateY(-3px); box-shadow: 0 8px 28px rgba(0,0,0,0.09) !important; }
        .sccard { transition: all 0.15s ease; cursor: pointer; }
        .sccard:hover { transform: translateY(-2px); }
      `}</style>

      <div style={{background:C.bg,color:C.text,minHeight:'100vh',fontFamily:'var(--font-inter-tight,-apple-system,Helvetica,sans-serif)',fontSize:14}}>

        {/* Nav */}
        <nav style={{position:'fixed',top:0,left:0,right:0,zIndex:100,height:52,display:'flex',alignItems:'center',padding:'0 40px',backdropFilter:'saturate(180%) blur(24px)',WebkitBackdropFilter:'saturate(180%) blur(24px)',background:'rgba(255,255,255,0.82)',borderBottom:`1px solid ${C.line}`}}>
          <span style={{fontFamily:MONO,fontSize:11,color:C.text4,letterSpacing:'0.1em',textTransform:'uppercase'}}>AmbientCloud</span>
          <span style={{fontFamily:MONO,fontSize:11,color:C.text4,margin:'0 10px'}}>·</span>
          <span style={{fontFamily:MONO,fontSize:11,color:C.navy,letterSpacing:'0.08em',fontWeight:500}}>Simulation Lab</span>
          <div style={{marginLeft:'auto',display:'flex',gap:6,alignItems:'center'}}>
            {credOk === true && <span style={{fontFamily:MONO,fontSize:9.5,color:C.green,letterSpacing:'0.06em'}}>● AWS Connected</span>}
            {credOk === false && <span style={{fontFamily:MONO,fontSize:9.5,color:C.text4,letterSpacing:'0.06em'}}>○ CLI Mode</span>}
          </div>
        </nav>

        {/* Hero */}
        <div style={{position:'relative',minHeight:'100vh',paddingTop:52,backgroundImage:`radial-gradient(circle at 1px 1px, rgba(0,0,0,0.042) 1px, transparent 0)`,backgroundSize:'28px 28px',display:'flex',alignItems:'center',overflow:'hidden'}}>
          <div style={{position:'absolute',inset:0,background:'radial-gradient(ellipse 70% 55% at 65% 50%, rgba(0,113,227,0.04) 0%, transparent 70%)',pointerEvents:'none'}} />
          <div style={{position:'relative',zIndex:1,maxWidth:1200,margin:'0 auto',padding:'80px 56px',display:'flex',alignItems:'center',gap:80,width:'100%'}}>
            <div style={{flex:1,minWidth:0}}>
              <div className="s0" style={{fontFamily:MONO,fontSize:10.5,fontWeight:500,letterSpacing:'0.18em',textTransform:'uppercase',color:C.text4,marginBottom:22}}>
                FAC-MOCAREV-001 · IWR6843AOP · Phase I Pilot
              </div>
              <h1 className="s1" style={{fontFamily:SERIF,fontWeight:300,fontSize:'clamp(52px,7.5vw,88px)',letterSpacing:'-0.03em',color:C.navy,margin:'0 0 28px',lineHeight:0.96}}>
                Simulation<br /><em style={{fontStyle:'italic',color:C.blue}}>Lab.</em>
              </h1>
              <p className="s2" style={{fontSize:17,color:C.text2,maxWidth:500,lineHeight:1.65,margin:'0 0 44px'}}>
                Generate 24-hour behavioral datasets for the 12-room Mount Olivet Careview Home pilot. Launch simulations, monitor the AWS pipeline end-to-end, and verify data arrives on resident dashboards.
              </p>
              <div className="s3" style={{display:'flex',gap:10,flexWrap:'wrap'}}>
                {[
                  { value: String(TOTAL_DEVICES),                              label: 'devices' },
                  { value: `${FPS} fps`,                                       label: 'per device' },
                  { value: `${(FRAMES_PER_DAY/1_000_000).toFixed(2)}M`,       label: 'frames / device / day' },
                  { value: `${(pq_mb*TOTAL_DEVICES/1024).toFixed(1)} GB`,     label: 'parquet / day / pilot' },
                  { value: '6',                                                 label: 'clinical scenarios' },
                ].map(s=>(
                  <div key={s.label} className="hcard" style={{background:C.bg2,border:`1px solid ${C.line}`,borderRadius:12,padding:'14px 22px',boxShadow:'0 2px 8px rgba(0,0,0,0.04)'}}>
                    <div style={{fontFamily:MONO,fontSize:19,letterSpacing:'-0.02em',color:C.navy,lineHeight:1}}>{s.value}</div>
                    <div style={{fontFamily:MONO,fontSize:10,color:C.text4,marginTop:4,letterSpacing:'0.06em'}}>{s.label}</div>
                  </div>
                ))}
              </div>
            </div>
            <div className="s4" style={{flexShrink:0,width:320}}>
              <EllaPortrait />
            </div>
          </div>
        </div>

        {/* Body */}
        <div style={{maxWidth:1200,margin:'0 auto',padding:'88px 56px 100px'}}>

          {/* 00 — Simulation Console */}
          <SectionHead num="00" title="Simulation Console" sub="Select a scenario · configure parameters · launch · watch the pipeline" />

          {/* Scenario picker */}
          <div style={{display:'grid',gridTemplateColumns:'repeat(3,1fr)',gap:12,marginBottom:28}}>
            {SCENARIOS.map(sc => {
              const active = scenario === sc.key;
              return (
                <div key={sc.key} className="sccard"
                  onClick={()=>setScenario(sc.key)}
                  style={{
                    padding:'18px 20px',borderRadius:12,
                    background: active ? `rgba(${sc.accent === C.blue ? '0,113,227' : sc.accent === C.violet ? '91,33,182' : sc.accent === C.amber ? '180,83,9' : '107,114,128'},0.06)` : C.bg2,
                    border: `1.5px solid ${active ? sc.accent : C.line}`,
                    boxShadow: active ? `0 4px 20px rgba(0,0,0,0.08)` : 'none',
                  }}>
                  <div style={{display:'flex',alignItems:'center',justifyContent:'space-between',marginBottom:8}}>
                    <div style={{fontFamily:SERIF,fontWeight:300,fontSize:16,color:active?sc.accent:C.navy,lineHeight:1.2}}>{sc.label}</div>
                    <span style={{fontFamily:MONO,fontSize:8.5,padding:'2px 8px',borderRadius:4,background:`rgba(0,0,0,0.05)`,color:active?sc.accent:C.text4,letterSpacing:'0.08em'}}>{sc.tag}</span>
                  </div>
                  <div style={{fontFamily:MONO,fontSize:10.5,color:C.text3,lineHeight:1.55}}>{sc.description}</div>
                  {active && <div style={{marginTop:10,fontFamily:MONO,fontSize:9,color:sc.accent,letterSpacing:'0.06em'}}>● SELECTED</div>}
                </div>
              );
            })}
          </div>

          {/* Parameters + Run */}
          <div style={{display:'flex',alignItems:'flex-end',gap:16,marginBottom:28,flexWrap:'wrap'}}>
            <div>
              <div style={{display:'flex',alignItems:'center',gap:8,marginBottom:7}}>
                <div style={{fontFamily:MONO,fontSize:10,color:C.text4,textTransform:'uppercase',letterSpacing:'0.12em'}}>Date</div>
                <button onClick={()=>setDateRangeMode(m=>!m)} style={{fontFamily:MONO,fontSize:9,padding:'2px 8px',borderRadius:4,border:`1px solid ${C.line}`,background:dateRangeMode?C.navy:C.bg2,color:dateRangeMode?'#fff':C.text4,cursor:'pointer'}}>
                  {dateRangeMode?'Range':'Single'}
                </button>
                {overwriteWarning && !dateRangeMode && (
                  <span style={{fontFamily:MONO,fontSize:9,color:C.amber,padding:'2px 8px',borderRadius:4,background:'rgba(180,83,9,0.08)',border:'1px solid rgba(180,83,9,0.2)'}}>⚠ data exists</span>
                )}
              </div>
              <div style={{display:'flex',gap:8,alignItems:'center'}}>
                <input type="date" value={runDate} onChange={e=>setRunDate(e.target.value)}
                  style={{fontFamily:MONO,fontSize:12,padding:'9px 14px',borderRadius:8,border:`1px solid ${overwriteWarning&&!dateRangeMode?C.amber:C.lineM}`,background:'#fff',color:'#1D1D1F',outline:'none',cursor:'pointer',colorScheme:'light'}} />
                {dateRangeMode && <>
                  <span style={{fontFamily:MONO,fontSize:11,color:C.text4}}>→</span>
                  <input type="date" value={endDate} min={runDate} onChange={e=>setEndDate(e.target.value)}
                    style={{fontFamily:MONO,fontSize:12,padding:'9px 14px',borderRadius:8,border:`1px solid ${C.line}`,background:C.bg2,color:C.navy,outline:'none',cursor:'pointer'}} />
                </>}
              </div>
            </div>
            <div>
              <div style={{fontFamily:MONO,fontSize:10,color:C.text4,textTransform:'uppercase',letterSpacing:'0.12em',marginBottom:7}}>Rooms</div>
              <div style={{display:'flex',gap:6}}>
                {(['all','first6','last6','single'] as const).map(r => (
                  <button key={r} onClick={()=>setRoomScope(r)}
                    style={{fontFamily:MONO,fontSize:11,padding:'9px 14px',borderRadius:8,cursor:'pointer',transition:'all 0.15s',
                      background:roomScope===r?C.navy:C.bg2, color:roomScope===r?'#fff':C.text3,
                      border:`1px solid ${roomScope===r?C.navy:C.line}`}}>
                    {r==='all'?'All 12':r==='first6'?'301–306':r==='last6'?'307–312':'Single'}
                  </button>
                ))}
                {roomScope === 'single' && (
                  <select value={singleRoom} onChange={e=>setSingleRoom(e.target.value)}
                    style={{fontFamily:MONO,fontSize:11,padding:'9px 12px',borderRadius:8,border:`1px solid ${C.navy}`,background:C.bg2,color:C.navy,outline:'none',cursor:'pointer'}}>
                    {PILOT_ROOMS.map(r=><option key={r.room} value={r.room}>Room {r.room} · {r.subject}</option>)}
                  </select>
                )}
              </div>
            </div>
            <div style={{flex:1}} />
            {multiProgress && (
              <div style={{fontFamily:MONO,fontSize:11,color:C.blue,padding:'9px 16px',borderRadius:8,background:'rgba(0,113,227,0.07)',border:`1px solid rgba(0,113,227,0.18)`}}>
                Launching {multiProgress.current}/{multiProgress.total}…
              </div>
            )}
            {showConfirm ? (
              <div style={{display:'flex',gap:8,alignItems:'center',padding:'10px 16px',borderRadius:10,background:'rgba(180,83,9,0.07)',border:'1px solid rgba(180,83,9,0.2)'}}>
                <span style={{fontFamily:MONO,fontSize:11,color:C.amber}}>Date already has data — overwrite?</span>
                <button onClick={()=>{setShowConfirm(false);handleRun();}} style={{fontFamily:MONO,fontSize:10.5,padding:'5px 12px',borderRadius:6,background:C.amber,color:'#fff',border:'none',cursor:'pointer'}}>Overwrite</button>
                <button onClick={()=>setShowConfirm(false)} style={{fontFamily:MONO,fontSize:10.5,padding:'5px 12px',borderRadius:6,background:C.bg2,color:C.text3,border:`1px solid ${C.line}`,cursor:'pointer'}}>Cancel</button>
              </div>
            ) : (
            <button onClick={()=>{
                if (dateRangeMode) { handleMultiRun(); return; }
                if (overwriteWarning) { setShowConfirm(true); return; }
                handleRun();
              }} disabled={runState==='running'||!!multiProgress}
              style={{
                fontFamily:SERIF,fontWeight:300,fontSize:18,fontStyle:'italic',
                padding:'12px 40px',borderRadius:12,cursor:(runState==='running'||!!multiProgress)?'default':'pointer',
                background:runState==='running'?'rgba(0,113,227,0.12)':runState==='complete'?'rgba(34,197,94,0.1)':runState==='error'?'rgba(239,68,68,0.08)':C.navy,
                color:runState==='running'?C.blue:runState==='complete'?C.green:runState==='error'?C.red:'#fff',
                border:`1.5px solid ${runState==='running'?C.blue:runState==='complete'?C.green:runState==='error'?C.red:C.navy}`,
                transition:'all 0.2s',
                boxShadow:runState==='idle'?'0 4px 24px rgba(10,37,64,0.18)':'none',
              }}>
              {dateRangeMode?'Run Range':runState==='running'?'Running…':runState==='complete'?'Complete ✓':runState==='error'?'Error — retry':'Run Simulation'}
            </button>
            )}
            {runState !== 'idle' && (
              <button onClick={()=>{setRunState('idle');setRunMsg('');setCliCmd('');setCliMode(false);setStages(INIT_STAGES);setStageTimestamps({});setValidation(null);setSignalResults(null);setNarrative(null);if(pollingRef.current){clearInterval(pollingRef.current);pollingRef.current=null;}}}
                style={{fontFamily:MONO,fontSize:11,padding:'9px 16px',borderRadius:8,cursor:'pointer',background:C.bg2,color:C.text3,border:`1px solid ${C.line}`}}>
                Reset
              </button>
            )}
          </div>

          {/* CLI fallback / run message */}
          {runMsg && (
            <div style={{marginBottom:20,padding:'12px 18px',borderRadius:10,background:cliMode?C.bg2:runState==='error'?'rgba(239,68,68,0.06)':'rgba(34,197,94,0.06)',border:`1px solid ${cliMode?C.line:runState==='error'?'rgba(239,68,68,0.25)':'rgba(34,197,94,0.25)'}`,fontFamily:MONO,fontSize:11,color:cliMode?C.text3:runState==='error'?C.red:C.green}}>
              {runMsg}
            </div>
          )}
          {cliMode && cliCmd && (
            <div style={{marginBottom:28,borderRadius:12,overflow:'hidden',border:`1px solid ${C.lineM}`}}>
              <div style={{display:'flex',alignItems:'center',justifyContent:'space-between',padding:'9px 16px',background:'#1A1E26',borderBottom:'1px solid rgba(255,255,255,0.07)'}}>
                <span style={{fontFamily:MONO,fontSize:10,color:'rgba(255,255,255,0.3)'}}>CLI fallback — AWS Lambda not deployed</span>
                <CopyButton text={cliCmd} />
              </div>
              <pre style={{margin:0,padding:'16px 18px',fontFamily:MONO,fontSize:12,lineHeight:1.75,color:'#ABB2BF',background:'#1A1E26',overflowX:'auto'}}>{cliCmd}</pre>
            </div>
          )}

          {/* Pipeline Board */}
          <div style={{background:C.bg,border:`1px solid ${C.line}`,borderRadius:16,padding:'24px 28px',marginBottom:80,boxShadow:'0 2px 16px rgba(0,0,0,0.04)'}}>
            <div style={{display:'flex',alignItems:'center',justifyContent:'space-between',marginBottom:20}}>
              <div style={{fontFamily:MONO,fontSize:10.5,color:C.text4,textTransform:'uppercase',letterSpacing:'0.12em'}}>Pipeline Status</div>
              <button onClick={()=>pollStatus(runDate)} style={{fontFamily:MONO,fontSize:10,padding:'4px 12px',borderRadius:6,border:`1px solid ${C.line}`,background:C.bg2,color:C.text4,cursor:'pointer'}}>
                Refresh
              </button>
            </div>
            <PipelineBoard stages={stages} timestamps={stageTimestamps} />
            {credOk === false && (
              <div style={{marginTop:16,fontFamily:MONO,fontSize:10.5,color:C.text4,padding:'10px 14px',background:C.bg2,borderRadius:8,border:`1px solid ${C.line}`}}>
                Configure <span style={{color:C.navy}}>AWS_ACCESS_KEY_ID</span> + <span style={{color:C.navy}}>AWS_SECRET_ACCESS_KEY</span> + <span style={{color:C.navy}}>AWS_REGION</span> in Vercel settings to enable live status.
              </div>
            )}
            {typeof Notification !== 'undefined' && Notification.permission === 'default' && (
              <div style={{marginTop:12,display:'flex',alignItems:'center',gap:10}}>
                <button onClick={requestNotification} style={{fontFamily:MONO,fontSize:10,padding:'4px 12px',borderRadius:6,border:`1px solid ${C.line}`,background:C.bg2,color:C.text4,cursor:'pointer'}}>
                  Enable notifications
                </button>
                <span style={{fontFamily:MONO,fontSize:9.5,color:C.text4}}>Get alerted when the pipeline completes</span>
              </div>
            )}
            <ValidationPanel validation={validation} />
            <SignalCheck results={signalResults} />
            {(runState === 'complete' || narrative) && (
              <NarrativePreview
                data={narrative} subject={narrativeSubject} loading={narrativeLoading}
                credOk={credOk === true}
                onFetch={sub => fetchNarrative(sub, runDate)}
              />
            )}
          </div>

          {/* 01 — Pilot Roster */}
          <SectionHead num="01" title="Pilot Roster" sub="12 rooms · FAC-MOCAREV-001 · Mount Olivet Careview Home" />
          <div style={{display:'grid',gridTemplateColumns:'repeat(4,1fr)',gap:12,marginBottom:80}}>
            {PILOT_ROOMS.map(room => {
              const s = roomStatuses[room.room] ?? { rawCount:0, goldenCount:0 };
              return <PilotRosterCard key={room.room} room={room} rawCount={s.rawCount} goldenCount={s.goldenCount} />;
            })}
          </div>

          {/* 02 — Activity Preview */}
          <div style={{display:'flex',alignItems:'baseline',gap:16,flexWrap:'wrap',marginBottom:32}}>
            <div style={{flex:1}}>
              <SectionHead num="02" title="Activity Preview" sub={`${activeSc.label} scenario · 24-hour behavioral model`} />
            </div>
            <div style={{display:'flex',alignItems:'center',gap:8,paddingBottom:4}}>
              <span style={{fontFamily:MONO,fontSize:10,color:C.text4}}>Compare with</span>
              <select value={compareScenario ?? ''} onChange={e=>setCompareScenario(e.target.value as ScenarioKey || null)}
                style={{fontFamily:MONO,fontSize:11,padding:'6px 10px',borderRadius:7,border:`1px solid ${C.line}`,background:C.bg2,color:C.navy,outline:'none',cursor:'pointer'}}>
                <option value="">— none —</option>
                {SCENARIOS.filter(s=>s.key!==scenario).map(s=><option key={s.key} value={s.key}>{s.label}</option>)}
              </select>
            </div>
          </div>
          <div style={{display:'grid',gridTemplateColumns:compareScenario?'1fr 1fr':'1fr',gap:16,marginBottom:16}}>
            <div style={{background:C.bg2,border:`1px solid ${C.line}`,borderRadius:14,padding:'24px 26px',boxShadow:'0 2px 12px rgba(0,0,0,0.04)'}}>
              {compareScenario && <div style={{fontFamily:MONO,fontSize:9.5,color:activeSc.accent,textTransform:'uppercase',letterSpacing:'0.1em',marginBottom:10}}>{activeSc.label}</div>}
              <ScenarioTimeline scenarioKey={scenario} />
            </div>
            {compareScenario && (() => { const csc = SCENARIOS.find(s=>s.key===compareScenario)!; return (
              <div style={{background:C.bg2,border:`1px solid rgba(0,0,0,0.08)`,borderRadius:14,padding:'24px 26px',boxShadow:'0 2px 12px rgba(0,0,0,0.04)'}}>
                <div style={{fontFamily:MONO,fontSize:9.5,color:csc.accent,textTransform:'uppercase',letterSpacing:'0.1em',marginBottom:10}}>{csc.label}</div>
                <ScenarioTimeline scenarioKey={compareScenario} />
              </div>
            ); })()}
          </div>
          <div style={{display:'flex',gap:24,marginBottom:12,flexWrap:'wrap'}}>
            {ZONES.map(z=>(
              <div key={z.key} style={{display:'flex',alignItems:'center',gap:7}}>
                <span style={{width:9,height:9,borderRadius:2,background:z.color,display:'inline-block',flexShrink:0}} />
                <span style={{fontFamily:MONO,fontSize:10.5,color:C.text3,textTransform:'uppercase',letterSpacing:'0.08em'}}>{z.label}</span>
              </div>
            ))}
            <span style={{fontFamily:MONO,fontSize:10.5,color:C.text4,marginLeft:'auto'}}>opacity = activity intensity · each column = 1 hour</span>
          </div>
          {scenario !== 'normal' && (
            <div style={{padding:'10px 16px',background:`rgba(0,0,0,0.03)`,borderRadius:8,border:`1px solid ${C.line}`,marginBottom:16}}>
              <span style={{fontFamily:MONO,fontSize:10.5,color:activeSc.accent}}>⚡ {activeSc.label}</span>
              <span style={{fontFamily:MONO,fontSize:10.5,color:C.text3,marginLeft:10}}>{activeSc.description}</span>
              <span style={{fontFamily:MONO,fontSize:10.5,color:C.text4,marginLeft:10}}>CLI flag: <span style={{color:C.navy}}>{activeSc.cliFlag}</span></span>
            </div>
          )}
          <div style={{display:'grid',gridTemplateColumns:'repeat(3,1fr)',gap:12,marginBottom:80}}>
            {[
              { label:'Night 22:00–06:00', accent:C.text3, notes:['Asleep, low activity','3× overnight bathroom trips (01h, 03:30h, 05h)','Entry near-zero; no staff visits'] },
              { label:'Day 06:00–15:00', accent:C.text3, notes:['Morning care: hygiene + standing','Absent at dining 07:45–08:15, 11:45–12:30','Staff check-ins every ~2h on entry zone'] },
              { label:'Sundowning 15:00–19:00', accent:C.amber, notes:['Living room activity spikes 25–40 counts','Entry zone: repeated door-checking bursts','Bathroom mostly empty during agitation'] },
            ].map(g=>(
              <div key={g.label} className="hcard" style={{background:C.bg,border:`1px solid ${C.line}`,borderRadius:12,padding:'18px 20px',boxShadow:'0 2px 8px rgba(0,0,0,0.04)'}}>
                <div style={{fontFamily:MONO,fontSize:10.5,color:g.accent,letterSpacing:'0.08em',textTransform:'uppercase',marginBottom:12}}>{g.label}</div>
                <ul style={{margin:0,padding:'0 0 0 14px',display:'flex',flexDirection:'column',gap:6}}>
                  {g.notes.map(n=><li key={n} style={{color:C.text2,fontSize:12.5,lineHeight:1.55}}>{n}</li>)}
                </ul>
              </div>
            ))}
          </div>

          {/* 03 — Device Configuration */}
          <SectionHead num="03" title="Device Configuration" sub="3 zones · 1 device per zone · IWR6843AOP mmWave radar" />
          <div style={{display:'grid',gridTemplateColumns:'repeat(3,1fr)',gap:16,marginBottom:80}}>
            {ZONES.map(z=>(
              <div key={z.key} className="hcard" style={{background:C.bg,border:`1px solid ${C.line}`,borderRadius:14,padding:'24px 26px',boxShadow:'0 2px 8px rgba(0,0,0,0.04)'}}>
                <div style={{display:'flex',alignItems:'center',gap:10,marginBottom:16}}>
                  <div style={{width:10,height:10,borderRadius:'50%',background:z.color,flexShrink:0}} />
                  <span style={{fontFamily:MONO,fontSize:12,color:z.color,fontWeight:600,letterSpacing:'0.04em'}}>{z.label}</span>
                </div>
                {[['Device ID','DEV-MOH-301-'+z.suffix],['Mount',z.mount],['Zone key',z.key],['FPS',String(FPS)],['Suffix',z.suffix],['Zone color',z.rgb]].map(([k,v])=>(
                  <div key={k} style={{display:'flex',justifyContent:'space-between',padding:'8px 0',borderBottom:`1px solid ${C.line}`}}>
                    <span style={{fontFamily:MONO,fontSize:10.5,color:C.text4}}>{k}</span>
                    <span style={{fontFamily:MONO,fontSize:10.5,color:C.text2}}>{v}</span>
                  </div>
                ))}
              </div>
            ))}
          </div>

          {/* 04 — How to Run */}
          <SectionHead num="04" title="How to Run" sub="scripts/generate_sim_frames.py · ambientcloud repo · Python 3.12+" />
          <div style={{display:'flex',flexDirection:'column',gap:12,marginBottom:80}}>
            {[
              { n:'01', title:'Authenticate to AWS', code:'eval "$(./scripts/resolve_env.sh dev)"\nexport AWS_PROFILE=pilot AWS_DEFAULT_REGION=us-east-1\n\n# Verify access\naws sts get-caller-identity' },
              { n:'02', title:'Dry-run (validates schema, prints frame counts, skips S3 upload)', code:'python3 scripts/generate_sim_frames.py --fps 18 --dry-run\n# Output: 36 devices × 1,555,200 frames × 160 bytes ≈ 8.5 GB raw\n#         Parquet+ZSTD: ~197 MB for full pilot · day' },
              { n:'03', title:'Generate full 12-room pilot at 18 fps', code:'python3 scripts/generate_sim_frames.py --fps 18\n# Writes to s3://ambient-dev-parquet-<acct>/raw/date={today}/...\n# One file per device: raw/date=.../facility=.../subject=.../device=.../sim_frames.parquet' },
              { n:'04', title:'Generate with a clinical scenario', code:`python3 scripts/generate_sim_frames.py --fps 18 --scenario fall\n# Available: normal | fall | wandering | isolation | sundowning | care_visit\n# Modifies AmbientPosture, AmbientActivityCounts per scenario model` },
              { n:'05', title:'Trigger golden combine (merges 3 zone files per room)', code:'aws lambda invoke \\\n  --function-name ambient-dev-golden-combine \\\n  --payload \'{"date":"2026-05-19"}\' \\\n  --cli-binary-format raw-in-base64-out \\\n  /tmp/golden-out.json\n\ncat /tmp/golden-out.json\n# {"date":"2026-05-19","combined":12,"skipped":0}' },
              { n:'06', title:'Verify golden files + Athena smoke query', code:'aws s3 ls s3://ambient-dev-parquet-<acct>/golden/date=2026-05-19/ --recursive\n\naws athena start-query-execution \\\n  --query-string "SELECT COUNT(*) FROM ambient_dev_raw.golden_frames WHERE date=\'2026-05-19\' AND facility=\'FAC-MOCAREV-001\' AND subject=\'MOCAREV-0001\'" \\\n  --work-group ambient-dev-analytics \\\n  --query-execution-context Database=ambient_dev_raw' },
            ].map(step=>(
              <div key={step.n} className="hcard" style={{background:C.bg,border:`1px solid ${C.line}`,borderRadius:14,overflow:'hidden',boxShadow:'0 2px 8px rgba(0,0,0,0.04)'}}>
                <div style={{display:'flex',alignItems:'center',gap:16,padding:'16px 22px',borderBottom:`1px solid ${C.line}`,background:C.bg2}}>
                  <span style={{fontFamily:MONO,fontSize:10.5,color:C.navy,fontWeight:600,letterSpacing:'0.1em',flexShrink:0}}>STEP {step.n}</span>
                  <span style={{fontSize:13.5,color:C.text,fontWeight:500}}>{step.title}</span>
                </div>
                <pre style={{margin:0,padding:'16px 20px',fontFamily:MONO,fontSize:12,lineHeight:1.7,color:'#ABB2BF',background:'#1A1E26',overflowX:'auto'}}>
                  {step.code.split('\n').map((line,i)=>{
                    if(line.startsWith('#')) return <span key={i} style={{color:'#5C6370'}}>{line}{'\n'}</span>;
                    if(line.startsWith('aws ')||line.startsWith('python3')||line.startsWith('eval')||line.startsWith('export')) {
                      const parts=line.split(' ');
                      return <span key={i}><span style={{color:'#61AFEF'}}>{parts[0]}</span>{' '}<span style={{color:'#ABB2BF'}}>{parts.slice(1).join(' ')}</span>{'\n'}</span>;
                    }
                    return <span key={i}>{line}{'\n'}</span>;
                  })}
                </pre>
              </div>
            ))}
          </div>

          {/* 05 — Golden Parquet */}
          <SectionHead num="05" title="Golden Parquet" sub="AWS golden-combine Lambda · merges 3 zone files → 1 room file · powers ellamemory.com" />
          <div style={{display:'grid',gridTemplateColumns:'1fr 1fr',gap:16,marginBottom:24}}>
            <div className="hcard" style={{background:C.bg,border:`1px solid ${C.line}`,borderRadius:14,padding:'24px 26px',boxShadow:'0 2px 8px rgba(0,0,0,0.04)'}}>
              <div style={{fontFamily:MONO,fontSize:10.5,color:C.text4,textTransform:'uppercase',letterSpacing:'0.12em',marginBottom:12}}>Per-device (raw/)</div>
              <div style={{display:'flex',flexDirection:'column',gap:8}}>
                {ZONES.map(z=>(
                  <div key={z.key} style={{display:'flex',alignItems:'center',gap:10,padding:'10px 14px',background:C.bg2,borderRadius:8,border:`1px solid ${C.line}`}}>
                    <span style={{width:8,height:8,borderRadius:'50%',background:z.color,flexShrink:0}} />
                    <span style={{fontFamily:MONO,fontSize:11,color:C.text2}}>DEV-MOH-301-{z.suffix}</span>
                    <span style={{fontFamily:MONO,fontSize:10,color:C.text4,marginLeft:'auto'}}>{z.label}</span>
                  </div>
                ))}
              </div>
              <div style={{fontFamily:MONO,fontSize:10,color:C.text4,marginTop:14,lineHeight:1.6}}>14-column Schema V2 · no zone column · device partition in S3 path only</div>
            </div>
            <div className="hcard" style={{background:C.bg,border:`1px solid ${C.navy}22`,borderRadius:14,padding:'24px 26px',boxShadow:'0 4px 16px rgba(10,37,64,0.06)'}}>
              <div style={{fontFamily:MONO,fontSize:10.5,color:C.navy,textTransform:'uppercase',letterSpacing:'0.12em',marginBottom:12}}>Golden (golden/)</div>
              <div style={{padding:'12px 14px',background:`rgba(10,37,64,0.04)`,borderRadius:8,border:`1px solid rgba(10,37,64,0.08)`,marginBottom:12}}>
                <div style={{fontFamily:MONO,fontSize:11,color:C.navy,marginBottom:4}}>golden_frames</div>
                <div style={{fontFamily:MONO,fontSize:10.5,color:C.text3,lineHeight:1.7}}>
                  14 columns + <span style={{color:C.blue}}>zone</span> string<br/>partition: date / facility / subject<br/>UNION ALL of A + B + C
                </div>
              </div>
              <div style={{display:'flex',flexDirection:'column',gap:6}}>
                {[{view:'v_ambient_activity_index',desc:'SUM(ActivityCounts) per minute'},{view:'v_zone_activity',desc:'Per-zone rows, filterable'}].map(v=>(
                  <div key={v.view} style={{padding:'8px 12px',background:C.bg2,borderRadius:6,border:`1px solid ${C.line}`}}>
                    <div style={{fontFamily:MONO,fontSize:10.5,color:C.blue}}>{v.view}</div>
                    <div style={{fontFamily:MONO,fontSize:10,color:C.text4,marginTop:2}}>{v.desc}</div>
                  </div>
                ))}
              </div>
            </div>
          </div>
          <div style={{background:C.bg2,border:`1px solid ${C.line}`,borderRadius:12,padding:'18px 24px',marginBottom:80}}>
            <div style={{fontFamily:MONO,fontSize:10.5,color:C.text4,textTransform:'uppercase',letterSpacing:'0.12em',marginBottom:10}}>Golden S3 Path</div>
            <code style={{fontFamily:MONO,fontSize:12.5,color:C.blue,display:'block',wordBreak:'break-all',lineHeight:1.7}}>
              s3://ambient-dev-parquet-data/golden/
              <span style={{color:C.amber}}>date=</span>{runDate}/
              <span style={{color:C.amber}}>facility=</span>FAC-MOCAREV-001/
              <span style={{color:C.amber}}>subject=</span>MOCAREV-0001/
              *.parquet
            </code>
            <div style={{marginTop:10,fontFamily:MONO,fontSize:10.5,color:C.text4}}>Athena UNLOAD writes multiple shards per subject. Partition projection on date/facility/subject — no device partition.</div>
          </div>

          {/* 06 — Athena Query Playground */}
          <SectionHead num="06" title="Athena Query Playground" sub="Pre-built queries · live execution when AWS credentials configured" />
          <div style={{marginBottom:80}}>
            <AthenaPlayground date={runDate} credentialsOk={credOk === true} />
          </div>

          {/* 07 — Cost Model */}
          <SectionHead num="07" title="Cost Model" sub={`${roomCount} rooms · ${roomCount*3} devices · us-east-1 pricing · daily run cadence`} />
          <div style={{marginBottom:80}}>
            <CostModel rooms={roomCount} />
          </div>

          {/* 08 — Data Volume */}
          <SectionHead num="08" title="Data Volume" sub={`At ${FPS} fps sustained · us-east-1 pricing`} />
          <div style={{background:C.bg,border:`1px solid ${C.line}`,borderRadius:14,overflow:'hidden',marginBottom:80,boxShadow:'0 2px 12px rgba(0,0,0,0.04)'}}>
            <table style={{width:'100%',borderCollapse:'collapse'}}>
              <thead>
                <tr style={{borderBottom:`1px solid ${C.line}`,background:C.bg2}}>
                  {['Metric','Per device','Per room (3 devices)',`Full pilot (${TOTAL_DEVICES} devices)`].map(h=>(
                    <th key={h} style={{fontFamily:MONO,fontSize:10.5,color:C.text4,textTransform:'uppercase',letterSpacing:'0.1em',padding:'13px 18px',textAlign:'left',fontWeight:500}}>{h}</th>
                  ))}
                </tr>
              </thead>
              <tbody>
                {[
                  ['Frames / day',fmt(FRAMES_PER_DAY),fmt(FRAMES_PER_DAY*3),fmt(FRAMES_PER_DAY*TOTAL_DEVICES)],
                  ['Raw JSON / day',`${raw_mb_per_device.toFixed(0)} MB`,`${(raw_mb_per_device*3).toFixed(0)} MB`,`${(raw_mb_per_device*TOTAL_DEVICES/1024).toFixed(1)} GB`],
                  ['Gzip NDJSON / day',`${gz_mb.toFixed(0)} MB`,`${(gz_mb*3).toFixed(0)} MB`,`${(gz_mb*TOTAL_DEVICES/1024).toFixed(1)} GB`],
                  ['Parquet+ZSTD / day',`${pq_mb.toFixed(0)} MB`,`${(pq_mb*3).toFixed(0)} MB`,`${(pq_mb*TOTAL_DEVICES/1024).toFixed(1)} GB`],
                  ['Parquet / month',`${(pq_mb*30).toFixed(0)} MB`,`${(pq_mb*3*30/1024).toFixed(1)} GB`,`${(pq_mb*TOTAL_DEVICES*30/1024).toFixed(1)} GB`],
                ].map(([label,...cells],ri)=>(
                  <tr key={label as string} style={{background:ri%2===1?C.bg2:C.bg,borderBottom:`1px solid ${C.line}`}}>
                    <td style={{fontFamily:MONO,fontSize:11,color:C.text3,padding:'12px 18px'}}>{label}</td>
                    {cells.map((c,ci)=>(
                      <td key={ci} style={{fontFamily:MONO,fontSize:12,color:ci===2?C.navy:C.text2,padding:'12px 18px',fontWeight:ci===2?500:400}}>{c}</td>
                    ))}
                  </tr>
                ))}
              </tbody>
            </table>
          </div>

          {/* 09 — CLI Reference */}
          <SectionHead num="09" title="CLI Reference" sub="scripts/generate_sim_frames.py · ambientcloud repo" />
          <div style={{borderRadius:14,overflow:'hidden',marginBottom:24,border:`1px solid ${C.lineM}`,boxShadow:'0 2px 12px rgba(0,0,0,0.06)'}}>
            <div style={{display:'flex',alignItems:'center',justifyContent:'space-between',padding:'10px 18px',background:'#1A1E26',borderBottom:'1px solid rgba(255,255,255,0.07)'}}>
              <span style={{fontFamily:MONO,fontSize:10.5,color:'rgba(255,255,255,0.3)'}}>zsh</span>
              <CopyButton text={CLI_FULL} />
            </div>
            <pre style={{margin:0,padding:'20px 22px',fontFamily:MONO,fontSize:12.5,lineHeight:1.75,color:'#ABB2BF',background:'#1A1E26',overflowX:'auto'}}>
              {CLI_FULL.split('\n').map((line,i)=>{
                if(line.startsWith('#')) return <span key={i} style={{color:'#5C6370'}}>{line}{'\n'}</span>;
                if(line.startsWith('eval')||line.startsWith('export')) return <span key={i} style={{color:'#98C379'}}>{line}{'\n'}</span>;
                if(line.startsWith('python3')){const parts=line.split(' ');return <span key={i}><span style={{color:'#61AFEF'}}>{parts[0]}</span>{' '}<span style={{color:'#ABB2BF'}}>{parts.slice(1).join(' ')}</span>{'\n'}</span>;}
                return <span key={i}>{line}{'\n'}</span>;
              })}
            </pre>
          </div>
          <div style={{background:C.bg2,border:`1px solid ${C.line}`,borderRadius:12,padding:'20px 24px',marginBottom:80}}>
            <div style={{fontFamily:MONO,fontSize:10.5,color:C.text4,textTransform:'uppercase',letterSpacing:'0.12em',marginBottom:10}}>S3 Partition Path</div>
            <code style={{fontFamily:MONO,fontSize:12.5,color:C.blue,display:'block',wordBreak:'break-all',lineHeight:1.7}}>
              s3://ambient-dev-parquet-data/raw/<span style={{color:C.amber}}>date=</span>{runDate}/<span style={{color:C.amber}}>facility=</span>FAC-MOCAREV-001/<span style={{color:C.amber}}>subject=</span>MOCAREV-0001/<span style={{color:C.amber}}>device=</span>DEV-MOH-301-A/sim_frames.parquet
            </code>
            <div style={{marginTop:10,fontFamily:MONO,fontSize:10.5,color:C.text4}}>Partition columns (date / facility / subject / device) are path components only — not stored in the Parquet file body. Athena reads them via partition projection.</div>
          </div>

          {/* 10 — Schema V2 */}
          <SectionHead num="10" title="Frame Schema V2" sub="15 data columns + 4 partition columns · ZSTD compression" />
          <div style={{background:C.bg,border:`1px solid ${C.line}`,borderRadius:14,overflow:'hidden',marginBottom:24,boxShadow:'0 2px 12px rgba(0,0,0,0.04)'}}>
            <table style={{width:'100%',borderCollapse:'collapse'}}>
              <thead>
                <tr style={{borderBottom:`1px solid ${C.line}`,background:C.bg2}}>
                  {['Field','Type','Description'].map(h=>(
                    <th key={h} style={{fontFamily:MONO,fontSize:10.5,color:C.text4,textTransform:'uppercase',letterSpacing:'0.1em',padding:'13px 18px',textAlign:'left',fontWeight:500}}>{h}</th>
                  ))}
                </tr>
              </thead>
              <tbody>
                {SCHEMA_V2.map((f,i)=>(
                  <tr key={f.name} style={{background:i%2===1?C.bg2:C.bg,borderBottom:`1px solid ${C.line}`}}>
                    <td style={{fontFamily:MONO,fontSize:12,color:C.blue,padding:'10px 18px',whiteSpace:'nowrap'}}>{f.name}</td>
                    <td style={{fontFamily:MONO,fontSize:11,color:C.amber,padding:'10px 18px',whiteSpace:'nowrap'}}>{f.type}</td>
                    <td style={{fontSize:12.5,color:C.text2,padding:'10px 18px'}}>{f.desc}</td>
                  </tr>
                ))}
                <tr style={{background:C.bg3,borderTop:`1px solid ${C.lineM}`}}>
                  <td colSpan={3} style={{fontFamily:MONO,fontSize:10.5,color:C.text4,padding:'10px 18px',textTransform:'uppercase',letterSpacing:'0.1em'}}>Partition columns — path only, not in file body</td>
                </tr>
                {PARTITION_COLS.map((p,i)=>(
                  <tr key={p.name} style={{background:i%2===1?C.bg2:C.bg,borderBottom:`1px solid ${C.line}`}}>
                    <td style={{fontFamily:MONO,fontSize:12,color:C.text3,padding:'10px 18px'}}>{p.name}</td>
                    <td style={{fontFamily:MONO,fontSize:11,color:C.text4,padding:'10px 18px'}}>string</td>
                    <td style={{fontFamily:MONO,fontSize:11.5,color:C.text3,padding:'10px 18px'}}>e.g. {p.example}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>

          {/* Run History */}
          <div style={{borderTop:`1px solid ${C.line}`,paddingTop:48,marginTop:20}}>
            <button onClick={()=>setHistOpen(o=>!o)} style={{display:'flex',alignItems:'center',gap:10,background:'none',border:'none',cursor:'pointer',padding:0,marginBottom:histOpen?28:0}}>
              <span style={{fontFamily:MONO,fontSize:10.5,color:C.text4,textTransform:'uppercase',letterSpacing:'0.14em',marginBottom:0}}>Run History</span>
              <span style={{fontFamily:MONO,fontSize:11,color:C.text4}}>{histOpen?'▲':'▼'}</span>
              {runLog.length > 0 && <span style={{fontFamily:MONO,fontSize:9.5,color:C.text4,background:C.bg2,border:`1px solid ${C.line}`,borderRadius:10,padding:'1px 8px'}}>{runLog.length}</span>}
            </button>
            {histOpen && (
              <>
                <RunHistory log={runLog} onClear={()=>setRunLog([])} />
                <CoverageMatrix log={runLog} />
              </>
            )}
          </div>

        </div>
      </div>
    </>
  );
}
