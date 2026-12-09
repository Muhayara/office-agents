import { AgentAppearancesSchema, AvatarConfigSchema, type AgentAppearances, type AvatarConfig } from '@office/shared';
import type { SessionRole } from './liveOffice';

const VIEWER_KEY = 'office.avatar.viewer.v1';

async function request(path: string, value?: AvatarConfig | AgentAppearances): Promise<unknown> {
  const response = await fetch(path, value === undefined ? undefined : {
    method: 'PUT',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify(value),
  });
  const data = await response.json().catch(() => null);
  if (!response.ok || !data) throw new Error(data?.error ?? 'Server tidak dapat memproses perubahan avatar.');
  return data;
}

export async function loadAvatar(role: SessionRole): Promise<AvatarConfig | null> {
  if (role === 'viewer') {
    const raw = localStorage.getItem(VIEWER_KEY);
    if (!raw) return null;
    try {
      const profile = AvatarConfigSchema.safeParse(JSON.parse(raw));
      return profile.success ? profile.data : null;
    } catch {
      return null;
    }
  }
  const data = await request('/api/me/avatar') as { avatar: unknown };
  return AvatarConfigSchema.nullable().parse(data.avatar);
}

export async function saveAvatar(role: SessionRole, profile: AvatarConfig): Promise<void> {
  if (role === 'viewer') {
    localStorage.setItem(VIEWER_KEY, JSON.stringify(profile));
  } else {
    await request('/api/me/avatar', profile);
  }
}

export async function loadAgentAppearances(): Promise<AgentAppearances> {
  const data = await request('/api/avatar/agents') as { agents: unknown };
  return AgentAppearancesSchema.parse(data.agents);
}

export async function saveAgentAppearances(agents: AgentAppearances): Promise<AgentAppearances> {
  const data = await request('/api/avatar/agents', agents) as { agents: unknown };
  return AgentAppearancesSchema.parse(data.agents);
}
