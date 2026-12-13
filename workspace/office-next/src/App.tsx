import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import {
  AlertTriangle,
  Box,
  Compass,
  Crosshair,
  Eye,
  LogIn,
  LogOut,
  MapPin,
  Pause,
  RotateCcw,
  Sparkles,
  User,
  Users,
  Video,
  Volume2,
  VolumeX,
  Zap,
} from 'lucide-react';
import { type AgentAppearances, type AvatarConfig, type AgentStatus, type ClientCommand, type StateSnapshot, parseServerEvent, roleLabel } from '@office/shared';
import { IsometricOfficeStage, type CameraMode, type EyeInfo, type StageApi, type StageRoom } from './stage/IsometricOfficeStage';
import { OfficeAudio } from './stage/audio/officeAudio';
import { loadGraphicsQuality, saveGraphicsQuality, type GraphicsQuality } from './stage/graphics';
import { InspectorPanel, type DockTab } from './panels/InspectorPanel';
import { EyePanel } from './panels/EyePanel';
import { AvatarStudio, StudioStageOverlay } from './panels/AvatarStudio';
import { DEFAULT_AVATAR } from './stage/avatar/config';
import type { StudioPose } from './stage/avatar/studioPreview';
import { loadAvatar, loadAgentAppearances } from './state/avatarProfiles';
import {
  DEMO_BUILD,
  LOGIN_ERRORS,
  ROLE_LABEL,
  type OfficeUserRow,
  type SessionInfo,
  type SessionRole,
  applyServerEvent,
  canReadOffice,
  fetchSession,
  fetchUsers,
  login,
  logout,
  updateUser,
} from './state/liveOffice';
import { LocalWorldFeed, NetWorldFeed, worldUrl, type FeedStatus, type WorldFeed } from './state/worldFeed';

const FALLBACK_SNAPSHOT: StateSnapshot = {
  office: {
    name: 'Office Agents 3D',
    version: '1.1.0',
    mode: 'semi',
    language: 'id',
    paused: false,
    timezone: 'Asia/Jakarta',
    gateway: {
      status: 'online',
      baseUrl: 'local',
      checkedAt: new Date().toISOString(),
    },
    serverTime: new Date().toISOString(),
  },
  projects: [],
  agents: [
    { id: 'raka', name: 'Raka', role: 'manager', title: 'Manajer Proyek', color: '#E9A23B', status: 'idle', driver: 'api', model: 'gemini-3.8-flash-high', desk: { x: 6, y: 3 }, quota: { used: 0, cap: 350, resetAt: new Date().toISOString() } },
    { id: 'sari', name: 'Sari', role: 'researcher', title: 'Peneliti & Analis', color: '#63C3D9', status: 'idle', driver: 'api', model: 'gemini-3.8-flash-high', desk: { x: 10, y: 3 }, quota: { used: 0, cap: 300, resetAt: new Date().toISOString() } },
    { id: 'dimas', name: 'Dimas', role: 'writer', title: 'Penulis Dokumen & Copy', color: '#A8C46B', status: 'idle', driver: 'api', model: 'gemini-3.8-flash-high', desk: { x: 10, y: 7 }, quota: { used: 0, cap: 300, resetAt: new Date().toISOString() } },
    { id: 'bima', name: 'Bima', role: 'coder', title: 'Programmer Utama', color: '#D9735F', status: 'idle', driver: 'api', model: 'claude-opus-5-5-high', desk: { x: 6, y: 7 }, quota: { used: 0, cap: 250, resetAt: new Date().toISOString() } },
    { id: 'gita', name: 'Gita', role: 'gamedev', title: 'Game Dev 3D', color: '#5B9BD5', status: 'idle', driver: 'api', model: 'claude-opus-5-5-high', desk: { x: 6, y: 11 }, quota: { used: 0, cap: 250, resetAt: new Date().toISOString() } },
    { id: 'tari', name: 'Tari', role: 'designer', title: 'Desainer UI/UX & Ruang', color: '#9B7EDE', status: 'idle', driver: 'api', model: 'claude-sonnet-5-5-high', desk: { x: 14, y: 5 }, quota: { used: 0, cap: 250, resetAt: new Date().toISOString() } },
    { id: 'wulan', name: 'Wulan', role: 'artist', title: 'Artis Visual & Teknis', color: '#F29F67', status: 'idle', driver: 'api', model: 'gemini-4-argon-high', desk: { x: 14, y: 9 }, quota: { used: 0, cap: 250, resetAt: new Date().toISOString() } },
    { id: 'laras', name: 'Laras', role: 'reviewer', title: 'Reviewer & QA', color: '#C58BB0', status: 'idle', driver: 'api', model: 'gemini-4-argon-high', desk: { x: 3, y: 5 }, quota: { used: 0, cap: 300, resetAt: new Date().toISOString() } },
    { id: 'fajar', name: 'Fajar', role: 'visual_qa', title: 'Penguji Visual (Visual QA)', color: '#4ECDC4', status: 'idle', driver: 'api', model: 'gemini-3.8-flash-high', desk: { x: 3, y: 9 }, quota: { used: 0, cap: 300, resetAt: new Date().toISOString() } },
    { id: 'satria', name: 'Satria', role: 'security', title: 'Auditor Keamanan', color: '#E05A47', status: 'idle', driver: 'api', model: 'claude-sonnet-5-5-high', desk: { x: 3, y: 13 }, quota: { used: 0, cap: 250, resetAt: new Date().toISOString() } },
  ],
  tasks: [],
  approvals: [],
  messages: [],
  usage: [],
  securityFindings: [],
};

/**
 * - demo: build statis / pilihan pengunjung — simulasi lokal tanpa backend.
 * - offline: server tidak terjangkau — simulasi lokal + tombol coba lagi.
 * - public: server aktif; dunia bersama real-time tanpa login (atau akun tamu Google) — F2/K2.
 * - live: sesi CEO / viewer / karyawan; dunia bersama + state kantor lengkap (/ws).
 */
type Connection = 'checking' | 'demo' | 'offline' | 'public' | 'live';

/** Ruangan Lantai 1 di pilihan fokus kamera (urutan Barat → Timur, utara dulu). */
const FOCUS_ROOMS: ReadonlyArray<[StageRoom, string, string]> = [
  ['workspace', 'Ruang Kerja', 'Workspace'],
  ['boardroom', 'Ruang Rapat', 'Boardroom'],
  ['foyer', 'Meeting Foyer', 'Meeting Foyer'],
  ['bus', 'Jalan Utama', 'Main Corridor'],
  ['manager', 'Ruang Manajer', 'Manager Office'],
  ['lobby', 'Lobi & Resepsionis', 'Lobby & Reception'],
  ['pantry', 'Pantry / Café', 'Pantry / Café'],
  ['lounge', 'Lounge', 'Lounge'],
  ['focus', 'Focus Pods', 'Focus Pods'],
  ['server', 'Server / IT', 'Server / IT'],
  ['commons', 'Collaboration Commons', 'Collaboration Commons'],
  ['studio', 'Studio / Content', 'Studio / Content'],
  ['garden', 'Digital Garden', 'Digital Garden'],
  ['workshop', 'Workshop / Training', 'Workshop / Training'],
  ['infowall', 'Information Wall', 'Information Wall'],
  ['collabpods', 'Collaboration Pods', 'Collaboration Pods'],
  ['access', 'Digital Access Hub', 'Digital Access Hub'],
];

/** Pilihan "Goyang kepala" disimpan per peramban. */
const HEAD_BOB_KEY = 'office.headBob';
function loadHeadBob(): boolean {
  try { return window.localStorage.getItem(HEAD_BOB_KEY) !== 'off'; } catch { return true; }
}
function saveHeadBob(on: boolean) {
  try { window.localStorage.setItem(HEAD_BOB_KEY, on ? 'on' : 'off'); } catch { /* mode privat: berlaku sesi ini saja */ }
}
/** `prefers-reduced-motion: reduce` (head-bob mati otomatis). */
function useReducedMotion(): boolean {
  const query = '(prefers-reduced-motion: reduce)';
  const [reduced, setReduced] = useState(() => typeof window !== 'undefined' && typeof window.matchMedia === 'function' && window.matchMedia(query).matches);
  useEffect(() => {
    if (typeof window.matchMedia !== 'function') return;
    const q = window.matchMedia(query);
    const onChange = () => setReduced(q.matches);
    q.addEventListener('change', onChange);
    return () => q.removeEventListener('change', onChange);
  }, []);
  return reduced;
}

/** Info agen untuk simulasi lokal (nama & jabatan di layar rapat / Workshop). */
const LOCAL_AGENTS = FALLBACK_SNAPSHOT.agents.map((a) => ({ id: a.id, name: a.name, title: a.title ?? roleLabel(a.role, 'id') }));

export function App() {
  const [snapshot, setSnapshot] = useState<StateSnapshot>(FALLBACK_SNAPSHOT);
  const [selectedAgentId, setSelectedAgentId] = useState<string>('raka');
  const [spectatorMode, setSpectatorMode] = useState<boolean>(false);
  const [dockTab, setDockTab] = useState<DockTab>('inspector');
  const [connection, setConnection] = useState<Connection>(DEMO_BUILD ? 'demo' : 'checking');
  const [session, setSession] = useState<SessionInfo | null>(null);
  const [wsConnected, setWsConnected] = useState(false);
  const [worldStatus, setWorldStatus] = useState<FeedStatus>('connecting');
  const [worldStatuses, setWorldStatuses] = useState<Record<string, AgentStatus>>({});
  const [notice, setNotice] = useState<string | null>(null);
  const [showLogin, setShowLogin] = useState(false);
  const [showUsers, setShowUsers] = useState(false);
  const [showAvatarStudio, setShowAvatarStudio] = useState(false);
  const [studioAvatar, setStudioAvatar] = useState<{ config: AvatarConfig; agentColor?: string }>({ config: DEFAULT_AVATAR });
  const [studioPose, setStudioPose] = useState<StudioPose>('stand');
  const [studioAngle, setStudioAngle] = useState(0.34);
  const [agentAppearances, setAgentAppearances] = useState<AgentAppearances>();
  const appearanceRequest = useRef(0);
  const avatarButtonRef = useRef<HTMLButtonElement>(null);
  const studioHeadingRef = useRef<HTMLHeadingElement>(null);
  const previewAvatar = useCallback((config: AvatarConfig, agentColor?: string) => setStudioAvatar({ config, agentColor }), []);
  const applyAgentAppearances = useCallback((value: AgentAppearances) => {
    appearanceRequest.current += 1;
    setAgentAppearances(value);
  }, []);
  const closeAvatarStudio = useCallback((message?: string) => {
    setShowAvatarStudio(false);
    if (message) setNotice(message);
    requestAnimationFrame(() => avatarButtonRef.current?.focus());
  }, []);
  const wsRef = useRef<WebSocket | null>(null);
  const stageApiRef = useRef<StageApi | null>(null);
  const [camMode, setCamMode] = useState<CameraMode>('iso');
  // Mode grafis: bawaan Hemat di semua perangkat, pilihan disimpan di localStorage.
  const [graphics, setGraphics] = useState<GraphicsQuality>(() => loadGraphicsQuality());
  const toggleGraphics = useCallback(() => {
    setGraphics((g) => {
      const next: GraphicsQuality = g === 'low' ? 'high' : 'low';
      saveGraphicsQuality(next);
      return next;
    });
  }, []);
  const [loadError, setLoadError] = useState<string | null>(null);
  const role: SessionRole | null = session?.role ?? null;
  // ---- F3: Mata Agen ----
  const [eyeInfo, setEyeInfo] = useState<EyeInfo | null>(null);
  const eyeInfoRef = useRef<EyeInfo | null>(null);
  const [headBob, setHeadBob] = useState<boolean>(() => loadHeadBob());
  const reducedMotion = useReducedMotion();
  const agentName = useCallback((id: string) => snapshot.agents.find((a) => a.id === id)?.name ?? id, [snapshot.agents]);
  const handleEyeInfo = useCallback((info: EyeInfo | null, reason?: 'exit' | 'away') => {
    const prev = eyeInfoRef.current;
    eyeInfoRef.current = info;
    setEyeInfo(info);
    if (!info && reason === 'away' && prev) setNotice(`${agentName(prev.agentId)} sudah pulang.`);
  }, [agentName]);
  const enterEye = useCallback((id: string) => {
    const ok = stageApiRef.current?.enterEye(id) ?? false;
    if (!ok) setNotice(`${agentName(id)} sedang tidak di kantor.`);
  }, [agentName]);
  const toggleHeadBob = useCallback(() => {
    setHeadBob((v) => {
      saveHeadBob(!v);
      return !v;
    });
  }, []);

  const checkSession = useCallback(async () => {
    if (DEMO_BUILD) return;
    setConnection('checking');
    try {
      const info = await fetchSession();
      setSession(info);
      // Semua orang menonton dunia bersama; sesi berhak (CEO / viewer / karyawan) juga membaca kantor.
      setConnection(info.authenticated && canReadOffice(info.role) ? 'live' : 'public');
    } catch {
      setSession(null);
      setConnection('offline');
    }
  }, []);

  useEffect(() => {
    void checkSession();
  }, [checkSession]);

  // Hasil callback login Google (`/?login=google` atau `/?login_error=<kode>`): tampilkan & bersihkan URL.
  useEffect(() => {
    const q = new URLSearchParams(window.location.search);
    const err = q.get('login_error');
    if (q.has('login') || err) {
      if (err) setNotice(LOGIN_ERRORS[err] ?? 'Login Google gagal. Coba lagi.');
      else setNotice('Berhasil masuk dengan Google.');
      window.history.replaceState(null, '', window.location.pathname);
    }
  }, []);

  // ---- Sumber dunia (F2): jaringan = sutradara server (sama untuk semua penonton), lokal = simulasi ----
  const feedKey = connection === 'public' || connection === 'live'
    ? `net:${connection}:${role ?? 'anonymous'}`
    : connection === 'demo' || connection === 'offline' ? 'local' : null;
  const [feed, setFeed] = useState<WorldFeed | null>(null);
  useEffect(() => {
    if (!feedKey) return;
    const f: WorldFeed = feedKey === 'local' ? new LocalWorldFeed(LOCAL_AGENTS) : new NetWorldFeed(worldUrl(), setWorldStatus);
    setFeed(f);
    return () => f.dispose();
  }, [feedKey]);

  // Koneksi live: snapshot kantor + WebSocket /ws dengan reconnect (hanya sesi berhak).
  useEffect(() => {
    if (connection !== 'live') return;
    let unmounted = false;
    let reconnectTimer: ReturnType<typeof setTimeout> | undefined;

    const connect = () => {
      if (unmounted) return;
      const proto = window.location.protocol === 'https:' ? 'wss' : 'ws';
      const ws = new WebSocket(`${proto}://${window.location.host}/ws`);
      wsRef.current = ws;
      ws.onopen = () => setWsConnected(true);
      ws.onmessage = (ev) => {
        let raw: unknown;
        try {
          raw = JSON.parse(String(ev.data));
        } catch {
          return;
        }
        const parsed = parseServerEvent(raw);
        if (!parsed.success) return;
        const event = parsed.data;
        setSnapshot((prev) => applyServerEvent(prev, event));
        if (event.type === 'error') setNotice(event.message);
      };
      ws.onclose = () => {
        setWsConnected(false);
        if (unmounted) return;
        reconnectTimer = setTimeout(() => {
          void fetchSession()
            .then((s) => {
              if (unmounted) return;
              setSession(s);
              if (!s.authenticated || !canReadOffice(s.role)) setConnection('public');
              else connect();
            })
            .catch(() => {
              if (!unmounted) connect();
            });
        }, 2000);
      };
    };

    connect();
    return () => {
      unmounted = true;
      if (reconnectTimer) clearTimeout(reconnectTimer);
      wsRef.current?.close();
      wsRef.current = null;
    };
  }, [connection]);

  useEffect(() => {
    if (!notice) return;
    const t = setTimeout(() => setNotice(null), 4500);
    return () => clearTimeout(t);
  }, [notice]);

  const sendCommand = useCallback(
    (cmd: ClientCommand) => {
      if (role !== 'ceo') {
        setNotice('Mode pengunjung: perintah tidak bisa dikirim.');
        return;
      }
      const ws = wsRef.current;
      if (ws && ws.readyState === WebSocket.OPEN) ws.send(JSON.stringify(cmd));
      else setNotice('Koneksi ke server terputus.');
    },
    [role],
  );

  const checkGateway = useCallback(async () => {
    if (role !== 'ceo') return;
    try {
      const res = await fetch('/api/gateway/check', { method: 'POST', credentials: 'same-origin' });
      if (!res.ok) return;
      const gw = (await res.json()) as StateSnapshot['office']['gateway'];
      setSnapshot((prev) => ({ ...prev, office: { ...prev.office, gateway: gw } }));
    } catch {
      // abaikan error jaringan sementara
    }
  }, [role]);

  // Saat CEO masuk (atau pindah antara Mode CEO ↔ Pengunjung), arahkan tab dock yang paling relevan.
  const ceoActive = connection === 'live' && role === 'ceo' && !spectatorMode;
  useEffect(() => {
    setDockTab(ceoActive ? 'dispatch' : 'inspector');
  }, [ceoActive]);

  const handleLogout = useCallback(() => {
    void logout().then(() => {
      setSnapshot(FALLBACK_SNAPSHOT);
      setSpectatorMode(false);
      void checkSession();
    });
  }, [checkSession]);

  const live = connection === 'live';
  const publicView = connection === 'public';
  const canEditAvatar = !DEMO_BUILD && (live || publicView) && Boolean(session?.authenticated && role);
  const [exploring, setExploring] = useState(false);
  const [player, setPlayer] = useState<AvatarConfig | null>(null);
  const [firstPerson, setFirstPerson] = useState(false);
  const [audio] = useState(() => new OfficeAudio());
  const [audioEnabled, setAudioEnabled] = useState(false);
  const [volume, setVolume] = useState(65);
  useEffect(() => () => audio.dispose(), [audio]);
  const toggleAudio = async () => {
    if (audioEnabled) {
      audio.mute();
      setAudioEnabled(false);
      return;
    }
    try {
      if (await audio.enable()) setAudioEnabled(true);
    } catch {
      setNotice('Audio kantor tidak tersedia.');
    }
  };
  const onCardRead = (access: 'granted' | 'denied') => {
    if (access === 'denied') setNotice('Ruang ini khusus karyawan');
  };

  const explorerOpen = canEditAvatar && exploring;
  useEffect(() => {
    if (!explorerOpen || !role) return;
    let active = true;
    void loadAvatar(role).then((profile) => {
      if (active) setPlayer(profile ?? DEFAULT_AVATAR);
    }, () => {
      if (active) { setExploring(false); setNotice('Profil gagal dimuat. Coba masuk ke Lobi lagi.'); }
    });
    const onKey = (e: KeyboardEvent) => {
      if (e.code === 'KeyV' && !e.repeat && !e.ctrlKey && !e.metaKey && !e.altKey) setFirstPerson((v) => !v);
    };
    window.addEventListener('keydown', onKey);
    return () => { active = false; setPlayer(null); window.removeEventListener('keydown', onKey); };
  }, [explorerOpen, role, session?.user?.id]);
  const avatarStudioOpen = canEditAvatar && showAvatarStudio;
  useEffect(() => {
    if (avatarStudioOpen) studioHeadingRef.current?.focus();
  }, [avatarStudioOpen]);
  useEffect(() => {
    if (!live && !publicView) return;
    let active = true;
    const refresh = () => {
      const request = ++appearanceRequest.current;
      void loadAgentAppearances().then((result) => {
        if (active && request === appearanceRequest.current) setAgentAppearances(result);
      }).catch(() => undefined);
    };
    refresh();
    window.addEventListener('focus', refresh);
    return () => { active = false; window.removeEventListener('focus', refresh); };
  }, [live, publicView]);
  const studioPreview = useMemo(() => ({ ...studioAvatar, pose: studioPose, angle: studioAngle }),
    [studioAvatar, studioPose, studioAngle]);
  const viewOnly = spectatorMode || role !== 'ceo';
  const lang = snapshot.office.language;
  const t = (id: string, en: string) => (lang === 'id' ? id : en);
  const pendingApprovalIds = useMemo(
    () => snapshot.approvals.filter(approval => approval.status === 'pending').map(approval => approval.id),
    [snapshot.approvals],
  );
  const pendingApprovalCount = pendingApprovalIds.length;
  const previousApprovals = useRef<Set<string> | null>(null);
  useEffect(() => {
    const earlier = previousApprovals.current;
    if (live && !viewOnly && earlier && pendingApprovalIds.some(id => !earlier.has(id))) audio.play('notice', 0.36);
    previousApprovals.current = live && !viewOnly ? new Set(pendingApprovalIds) : null;
  }, [audio, live, pendingApprovalIds, viewOnly]);
  const audioControls = (
    <div className="office-audio-controls">
      <button type="button" className="toolbar-icon-btn" aria-pressed={audioEnabled}
        aria-label={t('Audio kantor', 'Office audio')} title={t('Audio kantor', 'Office audio')} onClick={toggleAudio}>
        {audioEnabled ? <Volume2 size={16} /> : <VolumeX size={16} />}
      </button>
      <input type="range" min="0" max="100" value={volume}
        aria-label={t('Volume audio kantor', 'Office audio volume')}
        onChange={(event) => {
          const value = Number(event.currentTarget.value);
          setVolume(value);
          audio.setVolume(value / 100);
        }} />
    </div>
  );
  // Mode publik / tamu: status agen dari dunia bersama (tanpa /api/state).
  const agentsView = useMemo(
    () => (live ? snapshot.agents : snapshot.agents.map((a) => (worldStatuses[a.id] ? { ...a, status: worldStatuses[a.id]! } : a))),
    [live, snapshot.agents, worldStatuses],
  );
  const selectedAgent = agentsView.find((a) => a.id === selectedAgentId);
  const connectionChip = useMemo(() => {
    switch (connection) {
      case 'live':
        return wsConnected && worldStatus === 'open'
          ? { text: 'LIVE', color: 'var(--color-ok)' }
          : { text: t('Menyambung…', 'Reconnecting…'), color: 'var(--color-warn)' };
      case 'public':
        return worldStatus === 'open'
          ? { text: t('LIVE · Publik', 'LIVE · Public'), color: 'var(--color-ok)' }
          : { text: t('Menyambung…', 'Connecting…'), color: 'var(--color-warn)' };
      case 'demo':
        return { text: t('Simulasi', 'Demo'), color: 'var(--color-focus)' };
      case 'offline':
        return { text: t('Offline', 'Offline'), color: 'var(--color-danger)' };
      default:
        return { text: t('Memeriksa…', 'Checking…'), color: 'var(--color-muted)' };
    }
  }, [connection, wsConnected, worldStatus, lang]);
  const who = role
    ? session?.user
      ? `${session.user.name} · ${ROLE_LABEL[role]}`
      : role === 'viewer'
        ? t('Pengunjung', 'Viewer')
        : ROLE_LABEL[role]
    : null;

  return (
    <>
      {avatarStudioOpen && (
        <header className="avatar-studio-header">
          <h1 tabIndex={-1} ref={studioHeadingRef}>Avatar Studio</h1>
          {who && <span>{role === 'viewer' ? ROLE_LABEL.viewer : who}</span>}
        </header>
      )}
      {explorerOpen && <header className="app-header" style={{ flexWrap: 'wrap' }}>
        <strong>{t('Penjelajah · Lantai 1', 'Explorer · Floor 1')}</strong>
        <span>{player ? player.name : t('Memuat profil…', 'Loading profile…')}</span>
        <small className="explorer-desktop-controls">{t('WASD bergerak · Shift berlari · Seret untuk menoleh · E interaksi', 'WASD move · Shift sprint · Drag to look · E interact')}</small>
        <button className="explorer-desktop-controls" onClick={() => setFirstPerson((v) => !v)}>{t('Kamera', 'Camera')} {firstPerson ? 'FPV' : 'TPV'} (V)</button>
        {firstPerson && <button aria-pressed={headBob && !reducedMotion} disabled={reducedMotion}
          onClick={toggleHeadBob}>{t('Goyang kepala', 'Head bob')}</button>}
        {audioControls}
        <button onClick={() => setExploring(false)}>{t('Kembali ke kantor', 'Back to office')}</button>
      </header>}
      {!avatarStudioOpen && !explorerOpen && (
        <header className="app-header">
          {/* Zona Kiri: Identitas & Status Live */}
          <div className="header-zone header-left">
            <strong className="brand-title">
              {snapshot.office.name.replace(/2\.5D/g, '3D')}
            </strong>
            <span className="header-divider" aria-hidden="true" />
            <span className="status-pill mono" style={{ color: connectionChip.color, borderColor: connectionChip.color }}>
              <span className="status-dot" style={{ background: connectionChip.color, width: 6, height: 6 }} />
              {connectionChip.text}
            </span>
            {live && snapshot.office.paused && (
              <span className="status-pill mono" style={{ color: 'var(--color-warn)', borderColor: 'var(--color-warn)' }}>
                <Pause size={11} strokeWidth={2} />
                {t('Dijeda', 'Paused')}
              </span>
            )}
            {live && pendingApprovalCount > 0 && (
              <button
                type="button"
                className="toolbar-alert-btn mono"
                onClick={() => setDockTab('dispatch')}
                title={t('Buka permintaan izin menunggu', 'Open pending approval requests')}
              >
                <AlertTriangle size={12} strokeWidth={2} />
                <span>{pendingApprovalCount} {t('izin', 'pending')}</span>
              </button>
            )}
            {loadError && (
              <span className="status-pill mono" style={{ color: 'var(--color-danger)', borderColor: 'var(--color-danger)' }}>
                GLB Error
              </span>
            )}
          </div>

          {/* Zona Tengah: Kontrol Panggung 3D terkelompok */}
          <div className="header-zone header-center">
            <div className="toolbar-group" role="group" aria-label={t('Navigasi panggung 3D', '3D stage navigation')}>
              <label className="toolbar-select-wrap" title={t('Arahkan kamera ke sebuah ruangan Lantai 1', 'Focus camera on a Floor 1 room')}>
                <MapPin size={13} strokeWidth={1.8} className="toolbar-icon" aria-hidden="true" />
                <select
                  aria-label={t('Fokus kamera ke ruangan', 'Focus the camera on a room')}
                  value=""
                  onChange={(e) => {
                    const room = e.target.value as StageRoom;
                    if (room) stageApiRef.current?.focusRoom(room);
                  }}
                  className="toolbar-select"
                >
                  <option value="">{t('Ruangan…', 'Room…')}</option>
                  {FOCUS_ROOMS.map(([room, id, en]) => (
                    <option key={room} value={room}>{t(id, en)}</option>
                  ))}
                </select>
              </label>

              <label
                className={`toolbar-select-wrap ${eyeInfo ? 'is-active' : ''}`}
                title={t('Mata Agen: kamera orang pertama dari mata agen (←/→ ganti, Esc keluar)', 'Agent Eyes: first-person camera (←/→ switch, Esc exit)')}
              >
                <Eye size={13} strokeWidth={1.8} className="toolbar-icon" aria-hidden="true" />
                <select
                  aria-label={t('Lihat kantor dari mata seorang agen', "See the office through an agent's eyes")}
                  value={eyeInfo?.agentId ?? ''}
                  onChange={(e) => {
                    const id = e.target.value;
                    e.currentTarget.blur();
                    if (id) enterEye(id);
                    else stageApiRef.current?.exitEye();
                  }}
                  className="toolbar-select"
                >
                  <option value="">{eyeInfo ? t('Keluar Mata Agen', 'Exit Agent Eyes') : t('Mata Agen…', 'Agent Eyes…')}</option>
                  {agentsView.map((a) => (
                    <option key={a.id} value={a.id}>{t('Mata ', 'Eyes: ')}{a.name}</option>
                  ))}
                </select>
              </label>

              <span className="toolbar-sep" aria-hidden="true" />

              <button
                type="button"
                className={`toolbar-btn ${camMode !== 'iso' ? 'is-focus' : ''}`}
                onClick={() => stageApiRef.current?.toggleCamera()}
                aria-pressed={camMode !== 'iso'}
                title={camMode === 'eye' ? t('Keluar dari Mata Agen', 'Leave Agent Eyes') : t('Ganti kamera isometrik ↔ Free Cam 3D', 'Toggle isometric ↔ Free Cam 3D')}
              >
                {camMode === 'free' ? <Video size={13} strokeWidth={1.8} /> : <Box size={13} strokeWidth={1.8} />}
                <span>{camMode === 'eye' ? t('Mata Agen', 'Agent Eyes') : camMode === 'free' ? 'Free Cam' : t('Isometrik', 'Isometric')}</span>
              </button>

              <button
                type="button"
                className="toolbar-icon-btn"
                onClick={() => stageApiRef.current?.resetCamera()}
                title={t('Reset sudut kamera', 'Reset camera')}
                aria-label={t('Reset sudut kamera', 'Reset camera')}
              >
                <RotateCcw size={14} strokeWidth={1.8} />
              </button>

              <button
                type="button"
                className="toolbar-icon-btn is-focus"
                onClick={() => stageApiRef.current?.focusAgent(selectedAgentId)}
                title={t('Fokus ke agen terpilih', 'Focus selected agent')}
                aria-label={t('Fokus ke agen terpilih', 'Focus selected agent')}
              >
                <Crosshair size={14} strokeWidth={1.8} />
              </button>

              <span className="toolbar-sep" aria-hidden="true" />

              <button
                type="button"
                className={`toolbar-btn ${graphics === 'high' ? 'is-accent' : ''}`}
                onClick={toggleGraphics}
                aria-pressed={graphics === 'high'}
                title={graphics === 'low'
                  ? t('Hemat: tanpa bayangan real-time, 30 FPS saat diam. Klik untuk Grafis Tinggi.', 'Saver: no real-time shadows, 30 FPS idle. Click for High graphics.')
                  : t('Tinggi: 3 lampu dekat kamera + bayangan matahari, 60 FPS. Klik untuk Grafis Hemat.', 'High: 3 lights + sun shadows, 60 FPS. Click for Saver graphics.')}
              >
                {graphics === 'low' ? <Zap size={13} strokeWidth={1.8} /> : <Sparkles size={13} strokeWidth={1.8} />}
                <span>{graphics === 'low' ? t('Hemat', 'Saver') : t('Tinggi', 'High')}</span>
              </button>
            </div>
          </div>

          {/* Zona Kanan: Aksi Peran & Sesi */}
          <div className="header-zone header-right">
            {audioControls}
            {canEditAvatar && (
              <div className="toolbar-group" role="group" aria-label={t('Eksplorasi & Avatar', 'Explore & Avatar')}>
                <button
                  type="button"
                  className="toolbar-btn"
                  onClick={() => { setFirstPerson(false); setExploring(true); }}
                  title={t('Masuk ke Lobi dan jelajahi Lantai 1 (FPV/TPV)', 'Enter Lobby and explore Floor 1 (FPV/TPV)')}
                >
                  <Compass size={13} strokeWidth={1.8} />
                  <span>{t('Jelajahi', 'Explore')}</span>
                </button>
                <button
                  type="button"
                  ref={avatarButtonRef}
                  className="toolbar-btn"
                  onClick={() => {
                    setStudioAvatar({ config: DEFAULT_AVATAR });
                    setStudioPose('stand');
                    setStudioAngle(0.34);
                    setShowAvatarStudio(true);
                  }}
                >
                  <User size={13} strokeWidth={1.8} />
                  <span>{t('Avatar', 'Avatar')}</span>
                </button>
              </div>
            )}

            {live && role === 'ceo' && (
              <div className="mode-switch" role="group" aria-label={t('Pilih tampilan CEO atau Pengunjung', 'Switch CEO or Visitor view')}>
                <button
                  type="button"
                  className={`mode-switch-btn ${!spectatorMode ? 'active-ceo' : ''}`}
                  aria-pressed={!spectatorMode}
                  onClick={() => setSpectatorMode(false)}
                >
                  CEO
                </button>
                <button
                  type="button"
                  className={`mode-switch-btn ${spectatorMode ? 'active-viewer' : ''}`}
                  aria-pressed={spectatorMode}
                  onClick={() => setSpectatorMode(true)}
                >
                  {t('Pengunjung', 'Visitor')}
                </button>
              </div>
            )}

            {live && role === 'ceo' && !spectatorMode && (
              <button
                type="button"
                className="toolbar-btn-solid"
                onClick={() => setShowUsers(true)}
                title={t('Kelola akun Google: karyawan, tamu, atau blokir', 'Manage Google accounts: employee, guest, or block')}
              >
                <Users size={13} strokeWidth={1.8} />
                <span>{t('Pengguna', 'Users')}</span>
              </button>
            )}

            {role ? (
              <button
                type="button"
                className="toolbar-btn-solid"
                onClick={handleLogout}
                title={who ? `${t('Keluar dari', 'Sign out from')} ${who}` : t('Keluar', 'Sign out')}
              >
                <LogOut size={13} strokeWidth={1.8} />
                <span>{t('Keluar', 'Sign out')}</span>
              </button>
            ) : publicView ? (
              <button type="button" className="btn-primary toolbar-btn-solid" onClick={() => setShowLogin(true)}>
                <LogIn size={13} strokeWidth={2} />
                <span>{t('Masuk', 'Sign in')}</span>
              </button>
            ) : (connection === 'demo' || connection === 'offline') && !DEMO_BUILD ? (
              <button type="button" className="toolbar-btn-solid" onClick={() => void checkSession()}>
                {connection === 'offline' ? t('Sambung lagi', 'Reconnect') : t('Kantor live', 'Live office')}
              </button>
            ) : null}
          </div>
        </header>
      )}

      <main style={explorerOpen ? { gridTemplateColumns: '1fr', gridTemplateRows: '1fr' } : undefined} className={`workbench-shell${avatarStudioOpen ? ' avatar-studio-shell' : ''}`}>
        <IsometricOfficeStage
          agents={snapshot.agents}
          selectedAgentId={selectedAgentId}
          language={lang}
          onSelectAgent={setSelectedAgentId}
          feed={feed}
          onAgentStatuses={setWorldStatuses}
          stageApiRef={stageApiRef}
          onCamModeChange={setCamMode}
          onLoadErrorChange={setLoadError}
          quality={graphics}
          onEyeInfo={handleEyeInfo}
          headBob={headBob}
          explorer={explorerOpen ? player : null}
          employeeAccess={role === 'ceo' || role === 'employee'}
          onCardRead={onCardRead}
          audio={audio}
          firstPerson={firstPerson}
          onToggleExplorerCamera={() => setFirstPerson(v => !v)}
          studio={avatarStudioOpen}
          studioPreview={studioPreview}
          agentAppearances={connection === 'demo' ? undefined : agentAppearances}
          overlay={avatarStudioOpen ? (
            <StudioStageOverlay config={studioAvatar.config} pose={studioPose}
              setPose={setStudioPose} rotate={(direction) => setStudioAngle((angle) => angle + direction * Math.PI / 6)} />
          ) : eyeInfo ? (
            <EyePanel
              info={eyeInfo}
              agent={agentsView.find((a) => a.id === eyeInfo.agentId)}
              tasks={snapshot.tasks}
              showTask={!publicView}
              language={lang}
              headBob={headBob}
              reducedMotion={reducedMotion}
              onToggleBob={toggleHeadBob}
              onCycle={(dir) => stageApiRef.current?.cycleEye(dir)}
              onExit={() => stageApiRef.current?.exitEye()}
            />
          ) : null}
        />

        {avatarStudioOpen && role ? (
          <AvatarStudio key={session?.user?.id ?? role} role={role} agents={snapshot.agents}
            onPreview={previewAvatar} onClose={closeAvatarStudio} onAgentSave={applyAgentAppearances} />
        ) : explorerOpen ? null : (
          <InspectorPanel
            agents={agentsView}
            tasks={snapshot.tasks}
            messages={snapshot.messages}
            approvals={snapshot.approvals}
            selectedAgent={selectedAgent}
            git={snapshot.git}
            securityFindings={snapshot.securityFindings ?? []}
            gateway={snapshot.office.gateway}
            officeMode={snapshot.office.mode}
            officePaused={snapshot.office.paused}
            language={lang}
            live={live}
            publicView={publicView}
            role={role}
            viewOnly={viewOnly}
            activeTab={dockTab}
            onTabChange={setDockTab}
            onSelectAgent={setSelectedAgentId}
            onRespondApproval={(id, approved) => sendCommand({ type: 'approval.respond', id, approved })}
            onSendCommand={sendCommand}
            onCheckGateway={() => void checkGateway()}
            onEye={enterEye}
          />
        )}
      </main>

      {showLogin && (
        <LoginOverlay
          tokenSource={session?.tokenSource ?? 'file'}
          googleEnabled={Boolean(session?.googleEnabled)}
          onLoggedIn={() => {
            setShowLogin(false);
            void checkSession();
          }}
          onDemo={() => {
            setShowLogin(false);
            setConnection('demo');
          }}
          onClose={() => setShowLogin(false)}
        />
      )}

      {showUsers && <UsersPanel onClose={() => setShowUsers(false)} onNotice={setNotice} />}

      {notice && (
        <div className="toast" role="status">
          {notice}
        </div>
      )}
    </>
  );
}

function LoginOverlay({
  tokenSource,
  googleEnabled,
  onLoggedIn,
  onDemo,
  onClose,
}: {
  tokenSource: 'env' | 'file';
  googleEnabled: boolean;
  onLoggedIn: (role: SessionRole) => void;
  onDemo: () => void;
  onClose: () => void;
}) {
  const [token, setToken] = useState('');
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);

  const submit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!token.trim()) return;
    setBusy(true);
    setError(null);
    try {
      const res = await login(token.trim());
      if (res.ok) onLoggedIn(res.role);
      else setError(res.error);
    } catch {
      setError('Server tidak merespons.');
    } finally {
      setBusy(false);
    }
  };

  return (
    <div className="login-backdrop" onKeyDown={(e) => { if (e.key === 'Escape') onClose(); }}>
      <form className="login-card" onSubmit={(e) => void submit(e)} aria-labelledby="login-title">
        <h2 id="login-title">Masuk ke kantor</h2>
        <p>
          Tanpa login Anda tetap menonton kantor secara real-time (dunia bersama). Masuk untuk fitur
          tamu; karyawan yang dinaikkan CEO juga bisa melihat ucapan &amp; tugas asli agen.
        </p>
        {googleEnabled ? (
          <a className="btn-primary" href="/api/auth/google" style={{ textAlign: 'center', padding: '8px 12px', borderRadius: 6, textDecoration: 'none' }}>
            Masuk dengan Google
          </a>
        ) : (
          <p className="muted small">
            Login Google belum diaktifkan di server (isi <code>GOOGLE_CLIENT_ID</code> &amp; <code>GOOGLE_CLIENT_SECRET</code> di <code>.env</code>).
          </p>
        )}
        <label htmlFor="office-token">
          {tokenSource === 'file' ? (
            <>Atau token CEO dari <code>data/.office-token</code> / token pengunjung</>
          ) : (
            <>Atau token CEO (<code>OFFICE_TOKEN</code>) / token pengunjung</>
          )}
        </label>
        <input
          id="office-token"
          className="mono"
          type="password"
          autoComplete="current-password"
          value={token}
          onChange={(e) => setToken(e.target.value)}
          autoFocus
        />
        {error && (
          <p className="login-error" role="alert">
            {error}
          </p>
        )}
        <div style={{ display: 'flex', gap: 8, flexWrap: 'wrap' }}>
          <button type="submit" disabled={busy || !token.trim()}>
            {busy ? 'Memeriksa…' : 'Masuk dengan token'}
          </button>
          <button type="button" onClick={onDemo}>
            Simulasi lokal
          </button>
          <button type="button" onClick={onClose}>
            Tutup
          </button>
        </div>
      </form>
    </div>
  );
}

/** Panel CEO (F4): akun Google — naikkan ke karyawan / turunkan ke tamu, blokir / buka blokir. */
function UsersPanel({ onClose, onNotice }: { onClose: () => void; onNotice: (msg: string) => void }) {
  const [users, setUsers] = useState<OfficeUserRow[] | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [busyId, setBusyId] = useState<string | null>(null);

  useEffect(() => {
    let alive = true;
    fetchUsers()
      .then((u) => { if (alive) setUsers(u); })
      .catch((e: unknown) => { if (alive) setError(e instanceof Error ? e.message : String(e)); });
    return () => { alive = false; };
  }, []);

  const apply = async (u: OfficeUserRow, patch: { role?: 'guest' | 'employee'; blocked?: boolean }) => {
    setBusyId(u.id);
    try {
      const next = await updateUser(u.id, patch);
      setUsers((list) => list?.map((x) => (x.id === next.id ? next : x)) ?? null);
      onNotice(`${next.name}: ${next.blocked ? 'diblokir' : next.role === 'employee' ? 'karyawan' : 'tamu'}.`);
    } catch (e) {
      onNotice(e instanceof Error ? e.message : String(e));
    } finally {
      setBusyId(null);
    }
  };

  return (
    <div className="login-backdrop" onKeyDown={(e) => { if (e.key === 'Escape') onClose(); }}>
      <section className="login-card" style={{ maxWidth: 640 }} aria-labelledby="users-title">
        <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', gap: 8 }}>
          <h2 id="users-title">Pengguna (akun Google)</h2>
          <button type="button" onClick={onClose}>Tutup</button>
        </div>
        <p>
          Akun baru masuk sebagai <strong>tamu</strong> (hanya menonton dunia bersama). Karyawan juga melihat
          ucapan &amp; tugas asli. Akun Google tidak pernah mendapat hak CEO.
        </p>
        {error && <p className="login-error" role="alert">{error}</p>}
        {!users && !error && <p className="muted small">Memuat…</p>}
        {users && users.length === 0 && <p className="muted small">Belum ada yang masuk dengan Google.</p>}
        {users && users.length > 0 && (
          <div style={{ display: 'flex', flexDirection: 'column', gap: 6, maxHeight: '55vh', overflowY: 'auto' }}>
            {users.map((u) => (
              <div key={u.id} style={{ display: 'flex', gap: 8, alignItems: 'center', flexWrap: 'wrap', padding: '8px 10px', border: '1px solid var(--color-rule)', borderRadius: 6 }}>
                <div style={{ flex: '1 1 200px', minWidth: 0 }}>
                  <div style={{ fontWeight: 600 }}>{u.name}</div>
                  <div className="mono muted small" style={{ overflowWrap: 'anywhere' }}>{u.email}</div>
                  <div className="muted small">
                    {u.blocked ? 'Diblokir' : u.role === 'employee' ? 'Karyawan' : 'Tamu'} · terakhir {new Date(u.lastLoginAt).toLocaleString('id-ID')}
                  </div>
                </div>
                <button type="button" disabled={busyId === u.id || u.blocked} onClick={() => void apply(u, { role: u.role === 'employee' ? 'guest' : 'employee' })}>
                  {u.role === 'employee' ? 'Jadikan tamu' : 'Jadikan karyawan'}
                </button>
                <button type="button" disabled={busyId === u.id} onClick={() => void apply(u, { blocked: !u.blocked })}>
                  {u.blocked ? 'Buka blokir' : 'Blokir'}
                </button>
              </div>
            ))}
          </div>
        )}
      </section>
    </div>
  );
}
