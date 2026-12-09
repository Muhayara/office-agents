import { useEffect, useId, useRef, useState, type KeyboardEvent, type ReactNode } from 'react';
import {
  AgentAppearancesSchema, AVATAR_BODIES, AVATAR_BOTTOMS, AVATAR_HAIRS, AVATAR_HEIGHT_MAX, AVATAR_HEIGHT_MIN,
  AVATAR_SHOES, AVATAR_TOPS, AvatarConfigSchema, type AgentAppearances, type AvatarConfig, type AgentView,
} from '@office/shared';
import { agentAvatarConfig } from '../stage/avatar/agentLooks';
import { BODY, CLOTH_PALETTE, DEFAULT_AVATAR, HAIR_PALETTE, SHOE_PALETTE, SKIN_PALETTE } from '../stage/avatar/config';
import type { StudioPose } from '../stage/avatar/studioPreview';
import { loadAgentAppearances, loadAvatar, saveAgentAppearances, saveAvatar } from '../state/avatarProfiles';
import type { SessionRole } from '../state/liveOffice';
import './avatarStudio.css';

const tabs = ['Tubuh', 'Rambut', 'Atasan', 'Bawahan', 'Sepatu', 'Aksesori', 'Nama'] as const;
type Tab = typeof tabs[number];

const presets: readonly [string, Partial<AvatarConfig>][] = [
  ['Navy Tech', {}],
  ['Kantor Santai', { top: 'kemeja', topColor: 7, bottom: 'chino', bottomColor: 8, shoes: 'loafer', shoesColor: 2 }],
  ['Studio Kreatif', { top: 'hoodie', topColor: 10, bottom: 'jeans', bottomColor: 2, shoes: 'sneaker', shoesColor: 3 }],
  ['Hari Presentasi', { top: 'blazer', topColor: 5, innerColor: 7, bottom: 'rok', bottomColor: 0 }],
  ['Teknisi', { top: 'kaos', topColor: 9, bottom: 'jeans', bottomColor: 5, shoes: 'sneaker', shoesColor: 0 }],
  ['Klasik', { top: 'blazer', topColor: 0, innerColor: 7, bottomColor: 0, shoes: 'loafer', shoesColor: 1 }],
];

const clothNames = ['Hitam arang', 'Hitam pekat', 'Navy', 'Biru royal', 'Biru elektrik', 'Abu tua',
  'Abu muda', 'Putih', 'Khaki', 'Zaitun', 'Marun', 'Terakota'];
const hairNames = ['Hitam', 'Cokelat tua', 'Cokelat', 'Merah bata', 'Pirang', 'Perak', 'Navy', 'Pastel'];
const shoeNames = ['Hitam', 'Cokelat tua', 'Cokelat', 'Putih', 'Abu-abu', 'Navy', 'Merah', 'Krem'];
const skinNames = ['Terang 1', 'Terang 2', 'Sedang 1', 'Sedang 2', 'Sawo matang 1', 'Sawo matang 2', 'Gelap 1', 'Gelap 2'];
const accessories = { glasses: 'Kacamata', headphones: 'Headphone', lanyard: 'Tali kartu ID', tie: 'Dasi' };
const poses: readonly [StudioPose, string][] = [['stand', 'Berdiri'], ['walk', 'Berjalan'], ['type', 'Duduk mengetik']];

function OptionSelect<T extends string>({ label, value, options, onChange }: {
  label: string; value: T; options: readonly T[]; onChange: (value: T) => void;
}) {
  return (
    <label className="avatar-field">
      {label}
      <select value={value} onChange={(event) => onChange(event.target.value as T)}>
        {options.map((option) => <option key={option} value={option}>{option.replaceAll('_', ' ').replace(/^./, (char) => char.toUpperCase())}</option>)}
      </select>
    </label>
  );
}

function Palette({ label, colors, names, value, onChange }: {
  label: string; colors: readonly number[]; names: readonly string[]; value: number; onChange: (value: number) => void;
}) {
  return (
    <fieldset className="avatar-palette">
      <legend>{label}</legend>
      <div>
        {colors.map((color, index) => (
          <button key={index} type="button" aria-label={`${label} · ${names[index]}`} title={names[index]}
            aria-pressed={value === index}
            style={{ backgroundColor: `#${color.toString(16).padStart(6, '0')}` }}
            onClick={() => onChange(index)} />
        ))}
      </div>
    </fieldset>
  );
}

function HairFields({ config, onChange }: { config: AvatarConfig; onChange: (patch: Partial<AvatarConfig>) => void }) {
  const hijab = config.hair === 'hijab';
  return (
    <>
      <OptionSelect label="Gaya rambut" options={AVATAR_HAIRS} value={config.hair} onChange={(hair) => onChange({ hair })} />
      {config.hair !== 'botak' && (
        <Palette label={hijab ? 'Warna hijab' : 'Warna rambut'} colors={hijab ? CLOTH_PALETTE.slice(0, 8) : HAIR_PALETTE}
          names={hijab ? clothNames : hairNames} value={config.hairColor} onChange={(hairColor) => onChange({ hairColor })} />
      )}
    </>
  );
}

function AvatarFields({ tab, config, onChange }: { tab: Tab; config: AvatarConfig; onChange: (patch: Partial<AvatarConfig>) => void }) {
  switch (tab) {
    case 'Tubuh':
      return (
        <>
          <OptionSelect label="Bentuk tubuh" options={AVATAR_BODIES} value={config.body} onChange={(body) => onChange({ body })} />
          <label className="avatar-field">
            <span>Tinggi <output>{Math.round(config.height * BODY.top * 100)} cm</output></span>
            <input type="range" min={AVATAR_HEIGHT_MIN} max={AVATAR_HEIGHT_MAX} step="0.005" value={config.height}
              onChange={(event) => onChange({ height: event.currentTarget.valueAsNumber })} />
          </label>
          <Palette label="Warna kulit" colors={SKIN_PALETTE} names={skinNames} value={config.skin} onChange={(skin) => onChange({ skin })} />
        </>
      );
    case 'Rambut': return <HairFields config={config} onChange={onChange} />;
    case 'Atasan':
      return (
        <>
          <OptionSelect label="Jenis atasan" options={AVATAR_TOPS} value={config.top} onChange={(top) => onChange({ top })} />
          <Palette label="Warna atasan" colors={CLOTH_PALETTE} names={clothNames} value={config.topColor}
            onChange={(topColor) => onChange({ topColor })} />
          {config.top === 'blazer' && (
            <Palette label="Warna kemeja dalam" colors={CLOTH_PALETTE} names={clothNames} value={config.innerColor}
              onChange={(innerColor) => onChange({ innerColor })} />
          )}
        </>
      );
    case 'Bawahan':
      return (
        <>
          <OptionSelect label="Jenis bawahan" options={AVATAR_BOTTOMS} value={config.bottom} onChange={(bottom) => onChange({ bottom })} />
          <Palette label="Warna bawahan" colors={CLOTH_PALETTE} names={clothNames} value={config.bottomColor}
            onChange={(bottomColor) => onChange({ bottomColor })} />
        </>
      );
    case 'Sepatu':
      return (
        <>
          <OptionSelect label="Jenis sepatu" options={AVATAR_SHOES} value={config.shoes} onChange={(shoes) => onChange({ shoes })} />
          <Palette label="Warna sepatu" colors={SHOE_PALETTE} names={shoeNames} value={config.shoesColor}
            onChange={(shoesColor) => onChange({ shoesColor })} />
        </>
      );
    case 'Aksesori':
      return Object.entries(accessories).map(([key, label]) => {
        const accessory = key as keyof AvatarConfig['acc'];
        const disabled = accessory === 'tie' && config.top !== 'blazer' && config.top !== 'kemeja';
        return <label key={key} className="avatar-check">
          <input type="checkbox" checked={config.acc[accessory]} disabled={disabled}
            onChange={(event) => onChange({ acc: { ...config.acc, [key]: event.target.checked } })} />
          {label}{disabled && <small>Untuk blazer atau kemeja</small>}
        </label>;
      });
    case 'Nama':
      return (
        <>
          <label className="avatar-field">Nama tampilan
            <input type="text" maxLength={24} value={config.name} onChange={(event) => onChange({ name: event.target.value })} />
          </label>
          <label className="avatar-field">Gelar (opsional)
            <input type="text" maxLength={28} value={config.title ?? ''} onChange={(event) => onChange({ title: event.target.value })} />
          </label>
        </>
      );
  }
}

function randomAvatar(current: AvatarConfig): AvatarConfig {
  const integer = (length: number) => Math.floor(Math.random() * length);
  const pick = <T,>(options: readonly T[]) => options[integer(options.length)]!;
  return {
    ...current,
    body: pick(AVATAR_BODIES), height: AVATAR_HEIGHT_MIN + integer(25) * 0.005, skin: integer(SKIN_PALETTE.length),
    hair: pick(AVATAR_HAIRS), hairColor: integer(HAIR_PALETTE.length), top: pick(AVATAR_TOPS),
    topColor: integer(CLOTH_PALETTE.length), innerColor: integer(CLOTH_PALETTE.length), bottom: pick(AVATAR_BOTTOMS),
    bottomColor: integer(CLOTH_PALETTE.length), shoes: pick(AVATAR_SHOES), shoesColor: integer(SHOE_PALETTE.length),
    acc: { glasses: Boolean(integer(2)), headphones: Boolean(integer(2)), lanyard: Boolean(integer(2)), tie: Boolean(integer(2)) },
  };
}

export function StudioStageOverlay({ config, pose, setPose, rotate }: {
  config: AvatarConfig; pose: StudioPose; setPose: (pose: StudioPose) => void; rotate: (direction: number) => void;
}) {
  return (
    <div className="avatar-preview-overlay">
      <div className="avatar-pose-controls" role="group" aria-label="Pose pratinjau">
        {poses.map(([id, label]) => <button type="button" key={id} aria-pressed={id === pose} onClick={() => setPose(id)}>{label}</button>)}
      </div>
      <div className="avatar-preview-bottom">
        <div className="avatar-nameplate">
          <strong>{config.name.trim() || 'Avatar saya'}</strong>
          {config.title && <span>{config.title}</span>}
        </div>
        <div className="avatar-turn-controls" role="group" aria-label="Putar avatar">
          <button type="button" aria-label="Putar ke kiri" onClick={() => rotate(-1)}>↶</button>
          <button type="button" aria-label="Putar ke kanan" onClick={() => rotate(1)}>↷</button>
        </div>
      </div>
    </div>
  );
}

type PreviewChange = (config: AvatarConfig, agentColor?: string) => void;
type LoadState = 'loading' | 'ready' | 'failed';

export function AvatarStudio({ role, agents, onPreview, onClose, onAgentSave }: {
  role: SessionRole; agents: AgentView[]; onPreview: PreviewChange;
  onClose: (message?: string) => void; onAgentSave: (value: AgentAppearances) => void;
}) {
  const [section, setSection] = useState<'profile' | 'agents'>('profile');
  const [config, setConfig] = useState(DEFAULT_AVATAR);
  const [tab, setTab] = useState<Tab>('Tubuh');
  const [load, setLoad] = useState<LoadState>('loading');
  const [attempt, setAttempt] = useState(0);
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState<string>();
  const id = useId();

  useEffect(() => {
    let active = true;
    void loadAvatar(role).then((profile) => {
      if (!active) return;
      setConfig(profile ?? DEFAULT_AVATAR);
      setLoad('ready');
    }, () => {
      if (active) setLoad('failed');
    });
    return () => { active = false; };
  }, [role, attempt]);

  useEffect(() => {
    if (section === 'profile') onPreview(config);
  }, [config, onPreview, section]);

  const chooseTab = (event: KeyboardEvent<HTMLDivElement>) => {
    const current = tabs.indexOf(tab);
    const next = { ArrowLeft: (current + tabs.length - 1) % tabs.length, ArrowRight: (current + 1) % tabs.length, Home: 0, End: tabs.length - 1 };
    if (!(event.key in next)) return;
    event.preventDefault();
    const at = next[event.key as keyof typeof next];
    setTab(tabs[at]!);
    event.currentTarget.querySelectorAll('button')[at]?.focus();
  };

  const save = async () => {
    const parsed = AvatarConfigSchema.safeParse(config);
    if (!parsed.success) {
      setTab('Nama');
      const nameInvalid = parsed.error.issues.some((issue) => issue.path[0] === 'name');
      setError(nameInvalid
        ? 'Isi nama dengan huruf atau angka. Spasi, titik, apostrof, dan tanda hubung boleh dipakai.'
        : 'Gunakan huruf, angka, spasi, titik, apostrof, atau tanda hubung untuk gelar.');
      return;
    }
    setSaving(true);
    setError(undefined);
    try {
      await saveAvatar(role, parsed.data);
      onClose('Avatar tersimpan.');
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Avatar gagal disimpan.');
      setSaving(false);
    }
  };

  return (
    <section className="avatar-editor" aria-label="Editor Avatar Studio">
      <div className="avatar-editor-content">
        {role === 'ceo' && (
          <div className="avatar-editor-switch" role="group" aria-label="Avatar yang diedit">
            <button type="button" aria-pressed={section === 'profile'} onClick={() => setSection('profile')} disabled={saving}>Avatar saya</button>
            <button type="button" aria-pressed={section === 'agents'} onClick={() => setSection('agents')} disabled={saving}>Tampilan agen</button>
          </div>
        )}
        {section === 'agents' ? (
          <AgentEditor agents={agents} onPreview={onPreview} onSave={onAgentSave} onClose={() => onClose()} />
        ) : (
          <>
            <h2>Rancang avatar</h2>
            {load === 'loading' && <p role="status">Memuat profil…</p>}
            {load === 'failed' && <>
              <p role="alert">Profil gagal dimuat.</p>
              <button type="button" onClick={() => { setLoad('loading'); setAttempt((value) => value + 1); }}>Coba lagi</button>
            </>}
            {load === 'ready' && (
              <>
                <div className="avatar-preset-row">
                  <label className="avatar-field">Preset
                    <select value="" disabled={saving} onChange={(event) => {
                      const preset = presets.find(([name]) => name === event.target.value);
                      if (preset) setConfig((current) => ({ ...DEFAULT_AVATAR, name: current.name, title: current.title, ...preset[1] }));
                    }}>
                      <option value="">Pilih preset…</option>
                      {presets.map(([name]) => <option key={name}>{name}</option>)}
                    </select>
                  </label>
                  <button type="button" disabled={saving} onClick={() => setConfig(randomAvatar)}>Acak</button>
                </div>
                <div className="avatar-tabs" role="tablist" aria-label="Bagian avatar" onKeyDown={chooseTab}>
                  {tabs.map((name) => <button key={name} type="button" role="tab" id={`${id}-${name}`}
                    aria-selected={tab === name} aria-controls={`${id}-fields`} tabIndex={tab === name ? 0 : -1}
                    onClick={() => setTab(name)}>{name}</button>)}
                </div>
                <fieldset className="avatar-fields" disabled={saving} id={`${id}-fields`} role="tabpanel" aria-labelledby={`${id}-${tab}`}>
                  <AvatarFields tab={tab} config={config} onChange={(patch) => { setError(undefined); setConfig((current) => ({ ...current, ...patch })); }} />
                </fieldset>
              </>
            )}
            <StudioActions error={error}>
              <button type="button" disabled={saving} onClick={() => onClose()}>Batal</button>
              <button className="btn-primary" type="button" disabled={saving || load !== 'ready'} onClick={() => void save()}>
                {saving ? 'Menyimpan…' : 'Simpan avatar'}
              </button>
            </StudioActions>
          </>
        )}
      </div>
    </section>
  );
}

function StudioActions({ error, children }: { error?: string; children: ReactNode }) {
  return (
    <div className="avatar-actions">
      {error && <p role="alert">{error}</p>}
      <div>{children}</div>
    </div>
  );
}

function AgentEditor({ agents, onPreview, onSave, onClose }: {
  agents: AgentView[]; onPreview: PreviewChange; onSave: (value: AgentAppearances) => void; onClose: () => void;
}) {
  const [draft, setDraft] = useState<AgentAppearances>();
  const [selected, setSelected] = useState(agents[0]?.id ?? '');
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string>();
  const [message, setMessage] = useState<string>();
  const [attempt, setAttempt] = useState(0);
  const fileRef = useRef<HTMLInputElement>(null);
  const agent = agents.find((entry) => entry.id === selected);
  const config = agent ? { ...agentAvatarConfig(agent.id, agent.name), ...draft?.[agent.id] } : null;
  const { id: agentId, name: agentName, color: agentColor } = agent ?? {};

  useEffect(() => {
    let active = true;
    void loadAgentAppearances().then((value) => {
      if (active) setDraft(value);
    }, () => {
      if (active) setError('Tampilan agen gagal dimuat.');
    });
    return () => { active = false; };
  }, [attempt]);

  useEffect(() => {
    if (agentId && agentName && draft) onPreview({ ...agentAvatarConfig(agentId, agentName), ...draft[agentId] }, agentColor);
  }, [agentId, agentName, agentColor, draft, onPreview]);

  const edit = (patch: Partial<AvatarConfig>) => {
    if (!agent || !config) return;
    const { skin, hair, hairColor } = { ...config, ...patch };
    setDraft((current) => ({ ...current, [agent.id]: { skin, hair, hairColor } }));
    setMessage(undefined);
    setError(undefined);
  };

  const importJson = async (file: File) => {
    setBusy(true);
    setError(undefined);
    setMessage(undefined);
    try {
      if (file.size > 2048) throw new Error();
      const parsed = AgentAppearancesSchema.parse(JSON.parse(await file.text()));
      const ids = new Set(agents.map((entry) => entry.id));
      if (Object.keys(parsed).some((id) => !ids.has(id))) throw new Error();
      setDraft(parsed);
      setMessage('JSON dimuat ke pratinjau. Simpan untuk menerapkannya di kantor.');
    } catch {
      setError('JSON tidak valid. Gunakan format hasil ekspor dengan ukuran maksimal 2 KB.');
    } finally {
      setBusy(false);
    }
  };

  const exportJson = () => {
    const appearance: AgentAppearances = {};
    for (const entry of agents) {
      const { skin, hair, hairColor } = draft?.[entry.id] ?? agentAvatarConfig(entry.id, entry.name);
      appearance[entry.id] = { skin, hair, hairColor };
    }
    const url = URL.createObjectURL(new Blob([JSON.stringify(appearance, null, 2) + '\n'], { type: 'application/json' }));
    const link = document.createElement('a');
    link.href = url;
    link.download = 'tampilan-agen.json';
    link.click();
    setTimeout(() => URL.revokeObjectURL(url), 1000);
  };

  const save = async () => {
    if (!draft) return;
    setBusy(true);
    setMessage(undefined);
    setError(undefined);
    try {
      onSave(await saveAgentAppearances(draft));
      setMessage('Tampilan agen tersimpan.');
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Tampilan agen gagal disimpan.');
    } finally {
      setBusy(false);
    }
  };

  return (
    <>
      <h2>Tampilan agen</h2>
      {!draft && (error ? <button type="button" onClick={() => { setError(undefined); setAttempt((value) => value + 1); }}>Coba lagi</button>
        : <p role="status">Memuat tampilan agen…</p>)}
      {draft && config && (
        <fieldset className="avatar-fields" disabled={busy}>
          <label className="avatar-field">Agen
            <select value={selected} onChange={(event) => setSelected(event.target.value)}>
              {agents.map((entry) => <option key={entry.id} value={entry.id}>{entry.name}</option>)}
            </select>
          </label>
          <HairFields config={config} onChange={edit} />
          <Palette label="Warna kulit" colors={SKIN_PALETTE} names={skinNames} value={config.skin} onChange={(skin) => edit({ skin })} />
          <div className="avatar-json">
            <button type="button" onClick={() => fileRef.current?.click()}>Impor JSON</button>
            <button type="button" onClick={exportJson}>Ekspor JSON</button>
            <input type="file" hidden ref={fileRef} accept=".json,application/json" onChange={(event) => {
              const file = event.currentTarget.files?.[0];
              if (file) void importJson(file);
              event.currentTarget.value = '';
            }} />
          </div>
        </fieldset>
      )}
      {message && <p role="status">{message}</p>}
      <StudioActions error={error}>
        <button type="button" disabled={busy} onClick={onClose}>Batal</button>
        <button className="btn-primary" type="button" disabled={!draft || busy} onClick={() => void save()}>
          {busy ? 'Memproses…' : 'Simpan tampilan'}
        </button>
      </StudioActions>
    </>
  );
}
