import React, { useEffect, useMemo, useRef, useState } from 'react';
import {
  AlertTriangle,
  Check,
  ClipboardList,
  Eye,
  GitBranch,
  MessageSquare,
  Pause,
  Play,
  RefreshCw,
  Send,
  ShieldAlert,
  ShieldCheck,
  Square,
  UserCheck,
  X,
} from 'lucide-react';
import {
  type AgentStatus,
  type AgentView,
  type Approval,
  type ClientCommand,
  type GatewayHealth,
  type GitStatusSnapshot,
  type Lang,
  type Message,
  type Mode,
  type SecurityFinding,
  type Task,
  type TaskStatus,
  formatPublicModelName,
  roleLabel,
} from '@office/shared';
import type { SessionRole } from '../state/liveOffice';

export type DockTab = 'dispatch' | 'inspector' | 'tasks';

interface RunStepView {
  seq: number;
  kind: string;
  name?: string;
  output?: string;
}

interface RunView {
  id: string;
  status: string;
  model: string;
  startedAt: string;
  endedAt?: string;
  error?: string;
  steps: RunStepView[];
}

interface InspectorPanelProps {
  agents: AgentView[];
  tasks: Task[];
  messages: Message[];
  approvals: Approval[];
  selectedAgent?: AgentView;
  git?: GitStatusSnapshot;
  securityFindings: SecurityFinding[];
  gateway?: GatewayHealth;
  officeMode?: Mode;
  officePaused?: boolean;
  language: Lang;
  live: boolean;
  /** F2: penonton publik / tamu — status asli dari dunia bersama, tanpa tugas & kuota. */
  publicView?: boolean;
  role: SessionRole | null;
  viewOnly: boolean;
  activeTab: DockTab;
  onTabChange: (tab: DockTab) => void;
  onSelectAgent: (agentId: string) => void;
  onRespondApproval: (approvalId: string, approved: boolean) => void;
  onSendCommand?: (cmd: ClientCommand) => void;
  onCheckGateway?: () => void;
  /** F3: masuk Mata Agen untuk agen terpilih. */
  onEye?: (agentId: string) => void;
}

export const STATUS_LABELS: Record<Lang, Record<AgentStatus, string>> = {
  id: {
    idle: 'Santai',
    thinking: 'Berpikir',
    working: 'Bekerja',
    messaging: 'Berkoordinasi',
    meeting: 'Rapat',
    waiting_approval: 'Menunggu izin CEO',
    error: 'Error',
    offline: 'Pulang (offline)',
  },
  en: {
    idle: 'Idle',
    thinking: 'Thinking',
    working: 'Working',
    messaging: 'Coordinating',
    meeting: 'In meeting',
    waiting_approval: 'Waiting for CEO',
    error: 'Error',
    offline: 'Off duty',
  },
};

const TASK_STATUS_LABELS: Record<Lang, Record<TaskStatus, string>> = {
  id: {
    todo: 'Antre',
    in_progress: 'Dikerjakan',
    review: 'Periksa',
    done: 'Selesai',
    blocked: 'Tertahan',
  },
  en: {
    todo: 'To do',
    in_progress: 'In progress',
    review: 'Review',
    done: 'Done',
    blocked: 'Blocked',
  },
};

const TASK_STATUS_ORDER: readonly TaskStatus[] = ['todo', 'in_progress', 'review', 'done', 'blocked'];

const STATUS_COLORS: Record<AgentStatus, string> = {
  idle: 'var(--color-muted)',
  thinking: 'var(--color-focus)',
  working: 'var(--color-ok)',
  messaging: 'var(--color-accent)',
  meeting: 'var(--color-focus)',
  waiting_approval: 'var(--color-warn)',
  error: 'var(--color-danger)',
  offline: 'var(--color-rule-strong)',
};

const TASK_COLORS: Record<TaskStatus, string> = {
  todo: 'var(--color-muted)',
  in_progress: 'var(--color-focus)',
  review: 'var(--color-warn)',
  done: 'var(--color-ok)',
  blocked: 'var(--color-danger)',
};

function timeShort(iso: string): string {
  const d = new Date(iso);
  if (Number.isNaN(d.getTime())) return '--:--';
  return d.toLocaleTimeString('id-ID', { hour: '2-digit', minute: '2-digit', hour12: false });
}

function QuotaTick({ used, cap, language }: { used: number; cap: number; language: Lang }) {
  const segments = 20;
  const ratio = cap > 0 ? Math.min(1, Math.max(0, used / cap)) : 0;
  const filled = cap > 0 ? Math.round(ratio * segments) : 0;
  const remaining = cap > 0 ? 1 - ratio : 1;
  const fillColor =
    cap > 0 && remaining <= 0
      ? 'var(--color-danger)'
      : remaining <= 0.2
        ? 'var(--color-warn)'
        : 'var(--color-focus)';

  return (
    <div className="tick-bar" aria-label={`${language === 'id' ? 'Kuota' : 'Quota'} ${used}/${cap}`}>
      <div className="tick-segments" aria-hidden="true">
        {Array.from({ length: segments }, (_, i) => (
          <span
            key={i}
            className="tick-seg"
            style={i < filled ? { backgroundColor: fillColor } : undefined}
          />
        ))}
      </div>
      <span className="mono small" style={{ color: remaining <= 0 ? 'var(--color-danger)' : 'var(--color-ink-2)' }}>
        {used}/{cap}
      </span>
    </div>
  );
}

export function InspectorPanel({
  agents,
  tasks,
  messages,
  approvals,
  selectedAgent,
  git,
  securityFindings,
  gateway,
  officeMode = 'semi',
  officePaused = false,
  language,
  live,
  publicView = false,
  role,
  viewOnly,
  activeTab,
  onTabChange,
  onSelectAgent,
  onRespondApproval,
  onSendCommand,
  onCheckGateway,
  onEye,
}: InspectorPanelProps) {
  const t = (id: string, en: string) => (language === 'id' ? id : en);
  const isCeoControl = live && role === 'ceo' && !viewOnly;
  const showLiveTabs = live && !publicView;
  const effectiveTab: DockTab = showLiveTabs ? activeTab : 'inspector';

  const [runs, setRuns] = useState<RunView[] | null>(null);
  const [runsError, setRunsError] = useState<string | null>(null);
  const [target, setTarget] = useState<string>('manager');
  const [draft, setDraft] = useState<string>('');
  const [filterSender, setFilterSender] = useState<string | null>(null);
  const [taskFilter, setTaskFilter] = useState<'all' | TaskStatus>('all');
  const feedRef = useRef<HTMLDivElement>(null);
  const composerRef = useRef<HTMLTextAreaElement>(null);

  const selectedId = selectedAgent?.id;
  const selectedStatus = selectedAgent?.status;

  const agentMap = useMemo(() => new Map(agents.map((a) => [a.id, a])), [agents]);

  // Riwayat kerja khusus Mode CEO aktif (disembunyikan saat Tampilan: Pengunjung).
  const fetchedFor = useRef<string | null>(null);
  const requestSeq = useRef(0);
  useEffect(() => {
    if (!isCeoControl || !selectedId) {
      fetchedFor.current = null;
      setRuns(null);
      return;
    }
    const agentChanged = fetchedFor.current !== selectedId;
    const turnSettled = selectedStatus === 'idle' || selectedStatus === 'error';
    if (!agentChanged && !turnSettled) return;
    if (agentChanged) setRuns(null);
    fetchedFor.current = selectedId;
    const requestId = ++requestSeq.current;
    fetch(`/api/runs?agent=${encodeURIComponent(selectedId)}&limit=5`, { credentials: 'same-origin' })
      .then(async (r) => {
        if (!r.ok) throw new Error(`HTTP ${r.status}`);
        const data = (await r.json()) as { runs: RunView[] };
        if (requestId !== requestSeq.current) return;
        setRuns(data.runs);
        setRunsError(null);
      })
      .catch(() => {
        if (requestId === requestSeq.current) setRunsError(t('Riwayat gagal dimuat.', 'Failed to load history.'));
      });
  }, [isCeoControl, selectedId, selectedStatus]);

  const pendingApprovals = useMemo(
    () => approvals.filter((a) => a.status === 'pending'),
    [approvals],
  );
  const pendingForAgent = useMemo(
    () => pendingApprovals.filter((a) => a.agentId === selectedId),
    [pendingApprovals, selectedId],
  );
  const currentTask = selectedAgent?.currentTaskId
    ? tasks.find((tk) => tk.id === selectedAgent.currentTaskId)
    : undefined;
  const activeTasksCount = tasks.filter((tk) => tk.status !== 'done').length;

  const filteredMessages = useMemo(() => {
    const base = filterSender
      ? messages.filter((m) => m.sender === filterSender || m.recipient === filterSender)
      : messages;
    return base.slice(-80);
  }, [messages, filterSender]);

  const filteredTasks = useMemo(
    () => (taskFilter === 'all' ? tasks : tasks.filter((tk) => tk.status === taskFilter)),
    [tasks, taskFilter],
  );

  // Auto-scroll aliran pesan saat pengguna berada dekat bagian bawah.
  useEffect(() => {
    const el = feedRef.current;
    if (!el || effectiveTab !== 'dispatch') return;
    const nearBottom = el.scrollHeight - el.scrollTop - el.clientHeight < 120;
    if (nearBottom) el.scrollTop = el.scrollHeight;
  }, [filteredMessages.length, effectiveTab]);

  const sendDraft = () => {
    const trimmed = draft.trim();
    if (!trimmed || !isCeoControl || !onSendCommand) return;
    if (trimmed.startsWith('/rapat')) {
      const topic = trimmed.replace(/^\/rapat\s*/i, '').trim() || t('Rapat koordinasi seluruh tim.', 'All-hands team meeting.');
      onSendCommand({ type: 'ceo.send', to: 'all', text: `/rapat ${topic}` });
    } else {
      onSendCommand({ type: 'ceo.send', to: target, text: trimmed });
    }
    setDraft('');
  };

  const quickPrompts = language === 'id'
    ? [
        { label: 'Cek tim', to: 'manager', text: 'Raka, cek kondisi tim sekarang dan beri laporan singkat.' },
        { label: 'Rapat tim', to: 'all', text: '/rapat Evaluasi progres kantor hari ini dan langkah berikutnya.' },
        { label: 'Audit keamanan', to: 'satria', text: 'Satria, jalankan security_scan dan laporkan ringkasannya ke saya.' },
      ]
    : [
        { label: 'Team check', to: 'manager', text: 'Raka, check team status and report briefly.' },
        { label: 'All-hands', to: 'all', text: '/rapat Review today progress and next priorities.' },
        { label: 'Security scan', to: 'satria', text: 'Satria, run security_scan and summarize findings.' },
      ];

  const actorInfo = (id: string) => {
    if (id === 'ceo') return { name: 'CEO', color: 'var(--color-accent)' };
    if (id === 'all') return { name: t('Semua', 'All'), color: 'var(--color-focus)' };
    if (id === 'system') return { name: t('Sistem', 'System'), color: 'var(--color-muted)' };
    const ag = agentMap.get(id);
    if (ag) return { name: ag.name, color: ag.color };
    return { name: id, color: 'var(--color-ink-2)' };
  };

  const isSelectedBusy = Boolean(
    selectedAgent &&
      (selectedAgent.status === 'thinking' ||
        selectedAgent.status === 'working' ||
        selectedAgent.status === 'messaging' ||
        selectedAgent.status === 'waiting_approval'),
  );

  const gwStatus = gateway?.status ?? 'online';
  const gwColor =
    gwStatus === 'offline' ? 'var(--color-danger)' : gwStatus === 'degraded' ? 'var(--color-warn)' : 'var(--color-ok)';

  const dockModeClass = isCeoControl ? 'dock-mode-ceo' : 'dock-mode-viewer';

  return (
    <aside
      className={`inspector ${dockModeClass}`}
      aria-label={t('Panel Perintah & Inspeksi Kantor', 'Office Command & Inspector Panel')}
    >
      {/* Header Dock + Badge Mode */}
      <div className="inspector-head">
        <div style={{ display: 'flex', flexDirection: 'column', gap: 2, minWidth: 0 }}>
          <strong style={{ fontSize: 14, lineHeight: 1.25 }}>
            {isCeoControl
              ? t('Pusat Komando CEO', 'CEO Command Dock')
              : publicView
                ? t('Inspektur Kantor 3D', '3D Office Inspector')
                : t('Inspektur & Telemetri', 'Inspector & Telemetry')}
          </strong>
          {live && gateway && (
            <div style={{ display: 'flex', alignItems: 'center', gap: 6, fontSize: 11, color: 'var(--color-ink-2)' }}>
              <span className="status-dot" style={{ background: gwColor, width: 6, height: 6 }} />
              <span style={{ overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap' }}>
                {gateway.detail || (gwStatus === 'online' ? 'AI Ready' : gwStatus)}
              </span>
              {isCeoControl && onCheckGateway && (
                <button
                  type="button"
                  className="icon-btn-xs"
                  onClick={onCheckGateway}
                  title={t('Periksa ulang kesehatan driver AI', 'Recheck AI driver health')}
                  aria-label={t('Periksa ulang kesehatan driver AI', 'Recheck AI driver health')}
                >
                  <RefreshCw size={11} strokeWidth={1.8} />
                </button>
              )}
            </div>
          )}
        </div>

        <span
          className={`mode-badge mono ${isCeoControl ? 'mode-badge-ceo' : 'mode-badge-viewer'}`}
        >
          {publicView
            ? t('Publik', 'Public')
            : !live
              ? t('Simulasi', 'Simulation')
              : isCeoControl
                ? t('Mode CEO', 'CEO Mode')
                : t('Mode Pengunjung', 'Visitor Mode')}
        </span>
      </div>

      {/* Bar Kontrol Cepat CEO — HANYA tampil di Mode CEO, hilang total saat Tampilan: Pengunjung */}
      {isCeoControl && onSendCommand && (
        <div className="ceo-control-strip" role="region" aria-label={t('Kontrol cepat kantor', 'Quick office controls')}>
          <div className="seg-group" role="group" aria-label={t('Mode otonomi', 'Autonomy mode')}>
            <button
              type="button"
              className={`seg-btn ${officeMode === 'semi' ? 'active' : ''}`}
              onClick={() => onSendCommand({ type: 'office.setMode', mode: 'semi' })}
              title={t('Perintah terminal wajib izin CEO', 'Terminal commands require CEO approval')}
            >
              Semi
            </button>
            <button
              type="button"
              className={`seg-btn ${officeMode === 'full' ? 'active' : ''}`}
              onClick={() => onSendCommand({ type: 'office.setMode', mode: 'full' })}
              title={t('Perintah allowlist langsung berjalan', 'Allowlisted commands run automatically')}
            >
              {t('Penuh', 'Full')}
            </button>
          </div>

          <button
            type="button"
            className={`dock-mini-btn ${officePaused ? 'is-warn' : ''}`}
            onClick={() => onSendCommand({ type: 'office.pauseAll', paused: !officePaused })}
            aria-pressed={officePaused}
          >
            {officePaused ? <Play size={12} strokeWidth={2} /> : <Pause size={12} strokeWidth={2} />}
            <span>{officePaused ? t('Lanjut', 'Resume') : t('Jeda', 'Pause')}</span>
          </button>

          <div className="seg-group" role="group" aria-label={t('Bahasa antarmuka', 'Interface language')} style={{ marginLeft: 'auto' }}>
            <button
              type="button"
              className={`seg-btn ${language === 'id' ? 'active' : ''}`}
              onClick={() => onSendCommand({ type: 'office.setLanguage', language: 'id' })}
            >
              ID
            </button>
            <button
              type="button"
              className={`seg-btn ${language === 'en' ? 'active' : ''}`}
              onClick={() => onSendCommand({ type: 'office.setLanguage', language: 'en' })}
            >
              EN
            </button>
          </div>
        </div>
      )}

      {/* Banner pembeda saat CEO preview Tampilan: Pengunjung */}
      {live && viewOnly && (
        <div className="viewer-notice-strip" role="status">
          <Eye size={13} strokeWidth={1.8} style={{ flexShrink: 0 }} />
          <span>
            {role === 'ceo'
              ? t('Pratinjau Pengunjung — kontrol & perintah CEO disembunyikan.', 'Visitor preview — CEO controls & commands hidden.')
              : t('Mode lihat saja — hanya CEO yang dapat mengirim perintah.', 'View-only mode — only CEO can send commands.')}
          </span>
        </div>
      )}

      {/* Navigasi Tab (Live mode: Perintah · Inspektor · Tugas) */}
      {showLiveTabs && (
        <div className="dock-tabs" role="tablist" aria-label={t('Bagian panel', 'Panel sections')}>
          <button
            type="button"
            role="tab"
            id="tab-dispatch"
            aria-selected={effectiveTab === 'dispatch'}
            aria-controls="panel-dispatch"
            className={`dock-tab ${effectiveTab === 'dispatch' ? 'active' : ''}`}
            onClick={() => onTabChange('dispatch')}
          >
            <MessageSquare size={14} strokeWidth={1.8} />
            <span>{isCeoControl ? t('Perintah', 'Dispatch') : t('Aktivitas', 'Feed')}</span>
            {pendingApprovals.length > 0 && (
              <span className="tab-badge tab-badge-warn mono">{pendingApprovals.length}</span>
            )}
          </button>
          <button
            type="button"
            role="tab"
            id="tab-inspector"
            aria-selected={effectiveTab === 'inspector'}
            aria-controls="panel-inspector"
            className={`dock-tab ${effectiveTab === 'inspector' ? 'active' : ''}`}
            onClick={() => onTabChange('inspector')}
          >
            <UserCheck size={14} strokeWidth={1.8} />
            <span>{t('Inspektor', 'Inspector')}</span>
          </button>
          <button
            type="button"
            role="tab"
            id="tab-tasks"
            aria-selected={effectiveTab === 'tasks'}
            aria-controls="panel-tasks"
            className={`dock-tab ${effectiveTab === 'tasks' ? 'active' : ''}`}
            onClick={() => onTabChange('tasks')}
          >
            <ClipboardList size={14} strokeWidth={1.8} />
            <span>{t('Tugas', 'Tasks')}</span>
            {activeTasksCount > 0 && (
              <span className="tab-badge mono">{activeTasksCount}</span>
            )}
          </button>
        </div>
      )}

      {/* ==================== TAB 1: PERINTAH & ALIRAN PESAN ==================== */}
      {effectiveTab === 'dispatch' && showLiveTabs && (
        <div id="panel-dispatch" role="tabpanel" aria-labelledby="tab-dispatch" className="dock-dispatch">
          {/* Kartu Approval Menunggu (pinned bila ada) */}
          {pendingApprovals.length > 0 && (
            <div className="dock-approvals-pinned">
              <div className="section-title" style={{ display: 'flex', alignItems: 'center', gap: 6, color: 'var(--color-warn)' }}>
                <AlertTriangle size={14} strokeWidth={1.9} />
                <span>
                  {t('Menunggu izin CEO', 'Pending CEO approval')} ({pendingApprovals.length})
                </span>
              </div>
              {pendingApprovals.map((apr) => {
                const ag = agentMap.get(apr.agentId);
                const cmdText = apr.payload.command
                  ? `${apr.payload.command} ${(apr.payload.args ?? []).join(' ')}`.trim()
                  : apr.kind;
                return (
                  <div key={apr.id} className="approval-card">
                    <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', gap: 6 }}>
                      <strong style={{ fontSize: 12, color: ag?.color ?? 'var(--color-ink)' }}>
                        {ag?.name ?? apr.agentId}
                      </strong>
                      <span className="mono small muted">{timeShort(apr.createdAt)}</span>
                    </div>
                    <div className="mono approval-cmd">{cmdText}</div>
                    {apr.payload.reason && <div className="muted small">{apr.payload.reason}</div>}
                    {apr.payload.risk && (
                      <div className="small" style={{ color: 'var(--color-warn)' }}>{apr.payload.risk}</div>
                    )}
                    {isCeoControl ? (
                      <div style={{ display: 'flex', gap: 8, marginTop: 2 }}>
                        <button
                          type="button"
                          className="btn-primary dock-action-btn"
                          onClick={() => onRespondApproval(apr.id, true)}
                        >
                          <Check size={13} strokeWidth={2} />
                          <span>{t('Setujui', 'Approve')}</span>
                        </button>
                        <button
                          type="button"
                          className="btn-danger-outline dock-action-btn"
                          onClick={() => onRespondApproval(apr.id, false)}
                        >
                          <X size={13} strokeWidth={2} />
                          <span>{t('Tolak', 'Deny')}</span>
                        </button>
                      </div>
                    ) : (
                      <div className="muted small">{t('Hanya CEO yang bisa memutuskan.', 'Only CEO can decide.')}</div>
                    )}
                  </div>
                );
              })}
            </div>
          )}

          {/* Filter Aliran Pesan */}
          <div className="feed-toolbar">
            <span className="small" style={{ color: 'var(--color-ink-2)', fontWeight: 600 }}>
              {t('Aliran Pesan', 'Message Feed')}
            </span>
            <div style={{ display: 'flex', alignItems: 'center', gap: 6 }}>
              {filterSender ? (
                <button
                  type="button"
                  className="filter-pill active"
                  onClick={() => setFilterSender(null)}
                >
                  @{actorInfo(filterSender).name} ×
                </button>
              ) : selectedAgent ? (
                <button
                  type="button"
                  className="filter-pill"
                  onClick={() => setFilterSender(selectedAgent.id)}
                  title={t(`Saring pesan ${selectedAgent.name}`, `Filter ${selectedAgent.name} messages`)}
                >
                  {t(`Filter ${selectedAgent.name}`, `Filter ${selectedAgent.name}`)}
                </button>
              ) : null}
              <span className="mono small muted">{filteredMessages.length}</span>
            </div>
          </div>

          {/* Daftar Pesan */}
          <div className="dock-feed-list" ref={feedRef} aria-live="polite">
            {filteredMessages.length === 0 ? (
              <div className="dock-empty">
                <p style={{ margin: 0, color: 'var(--color-ink)', fontWeight: 600, fontSize: 13 }}>
                  {isCeoControl
                    ? t('Kantor siap menerima perintah CEO.', 'Office is ready for CEO instructions.')
                    : t('Belum ada pesan tercatat.', 'No messages recorded yet.')}
                </p>
                <p style={{ margin: '4px 0 10px', fontSize: 12, color: 'var(--color-ink-2)' }}>
                  {isCeoControl
                    ? t('Ketik instruksi di bawah atau pilih contoh cepat:', 'Type an instruction below or pick a quick starter:')
                    : t('Aktivitas komunikasi agen akan tampil di sini secara real-time.', 'Live agent communications will appear here.')}
                </p>
                {isCeoControl && (
                  <div style={{ display: 'flex', flexDirection: 'column', gap: 6 }}>
                    {quickPrompts.map((qp) => (
                      <button
                        key={qp.label}
                        type="button"
                        className="quick-prompt-btn"
                        onClick={() => {
                          setTarget(qp.to);
                          setDraft(qp.text);
                          composerRef.current?.focus();
                        }}
                      >
                        <span className="quick-prompt-tag">{qp.label}</span>
                        <span>{qp.text}</span>
                      </button>
                    ))}
                  </div>
                )}
              </div>
            ) : (
              filteredMessages.map((msg) => {
                const from = actorInfo(msg.sender);
                const to = actorInfo(msg.recipient);
                const isSystem = msg.kind === 'system' || msg.sender === 'system';
                return (
                  <article
                    key={msg.id}
                    className={`dock-msg ${isSystem ? 'dock-msg-system' : ''} ${msg.sender === 'ceo' ? 'dock-msg-ceo' : ''}`}
                  >
                    <div className="dock-msg-meta">
                      <span className="dock-msg-actors">
                        <strong style={{ color: from.color }}>{from.name}</strong>
                        <span className="muted"> → </span>
                        <span style={{ color: to.color }}>{to.name}</span>
                      </span>
                      <span className="mono muted" style={{ fontSize: 11 }}>{timeShort(msg.createdAt)}</span>
                    </div>
                    <div className="dock-msg-body">{msg.body}</div>
                  </article>
                );
              })
            )}
          </div>

          {/* Kotak Perintah CEO (pinned di bawah — HANYA Mode CEO) */}
          {isCeoControl ? (
            <form
              className="dock-composer"
              onSubmit={(e) => {
                e.preventDefault();
                sendDraft();
              }}
            >
              <div className="dock-composer-top">
                <label htmlFor="next-composer-target" className="small muted">
                  {t('Tujuan', 'Target')}
                </label>
                <select
                  id="next-composer-target"
                  className="dock-select"
                  value={target}
                  onChange={(e) => setTarget(e.target.value)}
                >
                  <option value="manager">Raka ({t('Manajer', 'Manager')})</option>
                  <option value="all">{t('Semua (/rapat · siaran)', 'All (/rapat · broadcast)')}</option>
                  {agents
                    .filter((a) => a.id !== 'raka')
                    .map((a) => (
                      <option key={a.id} value={a.id}>
                        {a.name} ({roleLabel(a.role, language)})
                      </option>
                    ))}
                </select>
              </div>
              <div className="dock-composer-row">
                <label htmlFor="next-composer-input" className="sr-only">
                  {t('Tulis perintah CEO', 'Write CEO command')}
                </label>
                <textarea
                  ref={composerRef}
                  id="next-composer-input"
                  rows={2}
                  className="dock-textarea"
                  value={draft}
                  onChange={(e) => setDraft(e.target.value)}
                  onKeyDown={(e) => {
                    if (e.key === 'Enter' && !e.shiftKey) {
                      e.preventDefault();
                      sendDraft();
                    }
                  }}
                  placeholder={t('Tulis instruksi CEO… (Enter kirim, /rapat untuk rapat)', 'Write CEO instruction… (Enter to send, /rapat for meeting)')}
                />
                <button
                  type="submit"
                  className="btn-primary dock-send-btn"
                  disabled={!draft.trim()}
                  title={t('Kirim perintah', 'Send command')}
                  aria-label={t('Kirim perintah', 'Send command')}
                >
                  <Send size={15} strokeWidth={2} />
                </button>
              </div>
            </form>
          ) : (
            <div className="dock-composer-readonly small muted">
              {t('Komposer perintah hanya tersedia di Mode CEO.', 'Command composer is only available in CEO Mode.')}
            </div>
          )}
        </div>
      )}

      {/* ==================== TAB 2: INSPEKTOR AGEN & ROSTER ==================== */}
      {effectiveTab === 'inspector' && (
        <div id="panel-inspector" role="tabpanel" aria-labelledby={showLiveTabs ? 'tab-inspector' : undefined} className="dock-scroll">
          {selectedAgent && (
            <section className="inspector-section">
              <div className="agent-hero-card" style={{ borderLeftColor: selectedAgent.color }}>
                <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'baseline', gap: 8 }}>
                  <span style={{ fontSize: 18, fontWeight: 600, color: selectedAgent.color }}>
                    {selectedAgent.name}
                  </span>
                  <span style={{ fontSize: 12, color: 'var(--color-ink-2)' }}>
                    {selectedAgent.title ?? roleLabel(selectedAgent.role, language)}
                  </span>
                </div>

                <div className="status-line">
                  <span className="status-dot" style={{ background: STATUS_COLORS[selectedAgent.status] }} />
                  <strong>{STATUS_LABELS[language][selectedAgent.status]}</strong>
                  {!live && !publicView && <span className="muted small">({t('simulasi', 'simulation')})</span>}
                </div>

                {selectedAgent.offlineReason && (
                  <div className="muted small">{selectedAgent.offlineReason}</div>
                )}

                {currentTask && (
                  <div className="small" style={{ color: 'var(--color-ink-2)' }}>
                    {t('Tugas: ', 'Task: ')}
                    <strong style={{ color: 'var(--color-ink)' }}>{currentTask.title}</strong>{' '}
                    <span className="mono muted">[{TASK_STATUS_LABELS[language][currentTask.status]}]</span>
                  </div>
                )}

                <div style={{ display: 'flex', flexWrap: 'wrap', gap: 6, marginTop: 4 }}>
                  {onEye && (
                    <button
                      type="button"
                      className="dock-pill-btn focus"
                      onClick={() => onEye(selectedAgent.id)}
                      title={t('Lihat kantor dari mata agen ini (klik ganda agen juga bisa)', 'See the office through the eyes of this agent (or double-click)')}
                    >
                      <Eye size={13} strokeWidth={1.8} />
                      <span>{t('Lihat dari mata', 'See through eyes')}</span>
                    </button>
                  )}
                  {isCeoControl && (
                    <button
                      type="button"
                      className="dock-pill-btn accent"
                      onClick={() => {
                        setTarget(selectedAgent.id === 'raka' ? 'manager' : selectedAgent.id);
                        onTabChange('dispatch');
                        requestAnimationFrame(() => composerRef.current?.focus());
                      }}
                    >
                      <MessageSquare size={13} strokeWidth={1.8} />
                      <span>{t(`Perintah ${selectedAgent.name}`, `Message ${selectedAgent.name}`)}</span>
                    </button>
                  )}
                  {isCeoControl && isSelectedBusy && onSendCommand && (
                    <button
                      type="button"
                      className="dock-pill-btn danger"
                      onClick={() => onSendCommand({ type: 'office.stopAgent', agentId: selectedAgent.id })}
                    >
                      <Square size={11} strokeWidth={2} />
                      <span>{t('Hentikan', 'Stop')}</span>
                    </button>
                  )}
                </div>

                {!publicView && (
                  <div style={{ display: 'flex', flexDirection: 'column', gap: 5, marginTop: 4, paddingTop: 8, borderTop: '1px solid var(--color-rule)' }}>
                    <div className="mono muted small" style={{ display: 'flex', justifyContent: 'space-between', gap: 8 }}>
                      <span>{formatPublicModelName(selectedAgent.model)}</span>
                      {live && <span>reset {timeShort(selectedAgent.quota.resetAt)}</span>}
                    </div>
                    <QuotaTick used={selectedAgent.quota.used} cap={selectedAgent.quota.cap} language={language} />
                  </div>
                )}
              </div>
            </section>
          )}

          {live && pendingForAgent.length > 0 && (
            <section className="inspector-section">
              <div className="section-title" style={{ color: 'var(--color-warn)' }}>
                {t('Izin menunggu untuk agen ini', 'Pending approvals for this agent')} ({pendingForAgent.length})
              </div>
              {pendingForAgent.map((apr) => (
                <div key={apr.id} className="approval-card">
                  <div className="mono approval-cmd">
                    {apr.payload.command ? `${apr.payload.command} ${(apr.payload.args ?? []).join(' ')}` : apr.kind}
                  </div>
                  {apr.payload.reason && <div className="muted small">{apr.payload.reason}</div>}
                  {isCeoControl ? (
                    <div style={{ display: 'flex', gap: 8 }}>
                      <button type="button" className="btn-primary dock-action-btn" onClick={() => onRespondApproval(apr.id, true)}>
                        <Check size={13} strokeWidth={2} />
                        <span>{t('Setujui', 'Approve')}</span>
                      </button>
                      <button type="button" className="btn-danger-outline dock-action-btn" onClick={() => onRespondApproval(apr.id, false)}>
                        <X size={13} strokeWidth={2} />
                        <span>{t('Tolak', 'Deny')}</span>
                      </button>
                    </div>
                  ) : (
                    <div className="muted small">{t('Hanya CEO yang bisa memutuskan.', 'Only CEO can decide.')}</div>
                  )}
                </div>
              ))}
            </section>
          )}

          {isCeoControl && selectedAgent && (
            <section className="inspector-section">
              <div className="section-title">{t('Riwayat kerja', 'Work history')}</div>
              {runsError && <div className="small" style={{ color: 'var(--color-danger)' }}>{runsError}</div>}
              {runs && runs.length === 0 && (
                <div className="muted small">{t('Belum ada giliran tercatat.', 'No runs recorded yet.')}</div>
              )}
              {runs?.map((run) => (
                <details key={run.id} className="run-item">
                  <summary>
                    <span className="mono">{timeShort(run.startedAt)}</span>{' '}
                    <span style={{ color: run.status === 'ok' ? 'var(--color-ok)' : 'var(--color-danger)', fontWeight: 600 }}>
                      {run.status}
                    </span>{' '}
                    <span className="muted small">
                      {run.steps.length > 0
                        ? run.steps.map((s) => s.name ?? s.kind).join(' → ')
                        : (run.error ?? t('tanpa langkah', 'no steps'))}
                    </span>
                  </summary>
                  {run.error && <div className="small" style={{ color: 'var(--color-danger)', marginTop: 4 }}>{run.error}</div>}
                  <ol className="run-steps">
                    {run.steps.map((s) => (
                      <li key={s.seq}>
                        <span className="mono">{s.name ?? s.kind}</span>
                        {s.output && <div className="muted small run-output">{s.output}</div>}
                      </li>
                    ))}
                  </ol>
                </details>
              ))}
            </section>
          )}

          <section className="inspector-section">
            <div className="section-title">
              {t(`Daftar Kursi (${agents.length})`, `Seat Roster (${agents.length})`)}
            </div>
            <div className="roster-grid">
              {agents.map((ag) => {
                const isSelected = ag.id === selectedAgent?.id;
                return (
                  <button
                    key={ag.id}
                    type="button"
                    onClick={() => onSelectAgent(ag.id)}
                    className={`roster-btn ${isSelected ? 'selected' : ''}`}
                    style={{
                      borderLeftColor: ag.color,
                      borderColor: isSelected ? ag.color : undefined,
                    }}
                  >
                    <div style={{ display: 'flex', alignItems: 'center', gap: 6 }}>
                      <span
                        className="status-dot"
                        style={{ background: live || publicView ? STATUS_COLORS[ag.status] : ag.color }}
                      />
                      <span style={{ fontWeight: 600, color: isSelected ? ag.color : 'var(--color-ink)', fontSize: 13 }}>
                        {ag.name}
                      </span>
                    </div>
                    <div className="roster-sub">
                      {live || publicView ? STATUS_LABELS[language][ag.status] : roleLabel(ag.role, language)}
                    </div>
                  </button>
                );
              })}
            </div>
          </section>

          <section className="inspector-section" style={{ borderBottom: 'none' }}>
            <div className="section-title">{t('Ringkasan Git & Keamanan', 'Git & Security Summary')}</div>
            <div className="meta-stat-row mono small">
              <GitBranch size={13} strokeWidth={1.8} style={{ color: 'var(--color-focus)', flexShrink: 0 }} />
              <span>{git?.branch ?? 'main'}</span>
              {git?.lastCommitSha && <span className="muted">· {git.lastCommitSha.slice(0, 7)}</span>}
            </div>
            {git?.pushBlocked && (
              <div className="small" style={{ color: 'var(--color-danger)' }}>
                {t('Push tertahan:', 'Push blocked:')} {git.blockedReason ?? t('temuan keamanan', 'security finding')}
              </div>
            )}
            <div
              className="meta-stat-row mono small"
              style={{ color: securityFindings.some((f) => f.severity === 'hard') ? 'var(--color-danger)' : 'var(--color-ok)' }}
            >
              {securityFindings.some((f) => f.severity === 'hard') ? (
                <ShieldAlert size={13} strokeWidth={1.8} style={{ flexShrink: 0 }} />
              ) : (
                <ShieldCheck size={13} strokeWidth={1.8} style={{ flexShrink: 0 }} />
              )}
              <span>
                {t(
                  `Temuan: ${securityFindings.length} · Tugas aktif: ${activeTasksCount}`,
                  `Findings: ${securityFindings.length} · Active tasks: ${activeTasksCount}`,
                )}
              </span>
            </div>
          </section>
        </div>
      )}

      {/* ==================== TAB 3: DAFTAR TUGAS (WORK ORDERS) ==================== */}
      {effectiveTab === 'tasks' && showLiveTabs && (
        <div id="panel-tasks" role="tabpanel" aria-labelledby="tab-tasks" className="dock-scroll">
          <div className="task-filter-bar" role="group" aria-label={t('Saring status tugas', 'Filter task status')}>
            <button
              type="button"
              className={`filter-pill ${taskFilter === 'all' ? 'active' : ''}`}
              onClick={() => setTaskFilter('all')}
            >
              {t('Semua', 'All')} ({tasks.length})
            </button>
            {TASK_STATUS_ORDER.map((st) => {
              const count = tasks.filter((tk) => tk.status === st).length;
              return (
                <button
                  key={st}
                  type="button"
                  className={`filter-pill ${taskFilter === st ? 'active' : ''}`}
                  onClick={() => setTaskFilter(st)}
                >
                  {TASK_STATUS_LABELS[language][st]} ({count})
                </button>
              );
            })}
          </div>

          <div className="dock-task-list">
            {filteredTasks.length === 0 ? (
              <div className="dock-empty small muted">
                {t('Belum ada tugas pada status ini.', 'No tasks in this status.')}
              </div>
            ) : (
              filteredTasks.map((task) => {
                const assignee = agentMap.get(task.assignee);
                return (
                  <div
                    key={task.id}
                    className="dock-task-card"
                    style={{ borderLeftColor: assignee?.color ?? 'var(--color-rule-strong)' }}
                  >
                    <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', gap: 6 }}>
                      <span className="mono muted" style={{ fontSize: 11 }}>#{task.id.slice(0, 12)}</span>
                      {isCeoControl && onSendCommand ? (
                        <select
                          aria-label={`${t('Ubah status', 'Change status')} ${task.title}`}
                          className="task-status-select mono"
                          value={task.status}
                          style={{ color: TASK_COLORS[task.status] }}
                          onChange={(e) =>
                            onSendCommand({
                              type: 'task.move',
                              taskId: task.id,
                              status: e.target.value as TaskStatus,
                            })
                          }
                        >
                          {TASK_STATUS_ORDER.map((st) => (
                            <option key={st} value={st}>
                              {TASK_STATUS_LABELS[language][st]}
                            </option>
                          ))}
                        </select>
                      ) : (
                        <span className="chip mono" style={{ color: TASK_COLORS[task.status], borderColor: TASK_COLORS[task.status] }}>
                          {TASK_STATUS_LABELS[language][task.status]}
                        </span>
                      )}
                    </div>
                    <div style={{ fontWeight: 600, fontSize: 13, lineHeight: 1.35 }}>{task.title}</div>
                    {task.details && (
                      <div className="small muted" style={{ overflowWrap: 'anywhere' }}>
                        {task.details.slice(0, 140)}{task.details.length > 140 ? '…' : ''}
                      </div>
                    )}
                    <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', gap: 6, fontSize: 11 }}>
                      <button
                        type="button"
                        className="inline-agent-link"
                        style={{ color: assignee?.color ?? 'var(--color-ink-2)' }}
                        onClick={() => {
                          onSelectAgent(task.assignee);
                          onTabChange('inspector');
                        }}
                      >
                        @{assignee?.name ?? task.assignee}
                      </button>
                      {task.files.length > 0 && (
                        <span className="mono muted">{task.files.length} file</span>
                      )}
                    </div>
                    {task.blockedReason && (
                      <div className="small" style={{ color: 'var(--color-danger)' }}>
                        {task.blockedReason}
                      </div>
                    )}
                  </div>
                );
              })
            )}
          </div>
        </div>
      )}
    </aside>
  );
}
