import { t } from "@/i18n";
import { request, type RemoteSession } from "./remoteStore";

export type TeamRole = "owner" | "developer" | "user";

export type TeamPreview = {
  id: string;
  name: string;
  description: string | null;
  createdAt: string;
  updatedAt: string;
  memberCount: number;
  alreadyMember: boolean;
  role: TeamRole | null;
};

export type TeamInfo = {
  id: string;
  name: string;
  /** 接口返回的团队码，用来邀请别人加入 */
  code: string | null;
  description: string | null;
  role: TeamRole;
  createdAt: string;
  updatedAt: string;
};

export type TeamMember = {
  id: string;
  accountId: string;
  identifier: string;
  role: TeamRole;
  createdAt: string;
};

const CODE_RE = /^[A-Z0-9]{6}$/;
const ACTIVE_KEY = "editor:active-team";

/** 旧数据把团队码写在 description 里；新数据以接口的 code 为准 */
function legacyCode(description: string | null): string | null {
  const text = description?.trim().toUpperCase() ?? "";
  return CODE_RE.test(text) ? text : null;
}

export function canWriteTeam(role: TeamRole | undefined): boolean {
  return role === "owner" || role === "developer";
}

/** 只有拥有者能管理成员角色 */
export function canManageTeam(role: TeamRole | undefined): boolean {
  return role === "owner";
}

export function readActiveTeamId(): string | null {
  try {
    return localStorage.getItem(ACTIVE_KEY);
  } catch {
    return null;
  }
}

export function writeActiveTeamId(id: string | null): void {
  if (id) {
    localStorage.setItem(ACTIVE_KEY, id);
  } else {
    localStorage.removeItem(ACTIVE_KEY);
  }
}

const TEAMS_KEY = "editor:teams";

/** 上次拉到的团队列表。接口失败或离线时，角色和侧栏分区沿用它。 */
export function readCachedTeams(username: string): TeamInfo[] {
  try {
    const parsed = JSON.parse(localStorage.getItem(TEAMS_KEY) ?? "null") as { username?: string; teams?: unknown[] } | null;
    if (parsed?.username !== username || !Array.isArray(parsed.teams)) return [];
    return parsed.teams.map(toTeam).filter((item): item is TeamInfo => item !== null);
  } catch {
    return [];
  }
}

export function writeCachedTeams(username: string, teams: TeamInfo[]): void {
  try {
    localStorage.setItem(TEAMS_KEY, JSON.stringify({ username, teams }));
  } catch {
    // 只是缓存，写不进就等下次接口返回
  }
}

export function clearCachedTeams(): void {
  localStorage.removeItem(TEAMS_KEY);
}

function asRecord(value: unknown): Record<string, unknown> {
  return value && typeof value === "object" ? (value as Record<string, unknown>) : {};
}

function isRole(value: unknown): value is TeamRole {
  return value === "owner" || value === "developer" || value === "user";
}

function toTeam(raw: unknown): TeamInfo | null {
  const row = asRecord(raw);
  const id = typeof row.id === "string" ? row.id : "";
  if (!id || !isRole(row.role)) {
    return null;
  }
  const description = typeof row.description === "string" ? row.description : null;
  const rawCode = row.code ?? row.teamCode ?? row.inviteCode;
  const code = typeof rawCode === "string" && rawCode.trim() ? rawCode.trim() : legacyCode(description);
  return {
    id,
    name: typeof row.name === "string" && row.name.trim() ? row.name : t("team.untitled"),
    code,
    description,
    role: row.role,
    createdAt: typeof row.createdAt === "string" ? row.createdAt : "",
    updatedAt: typeof row.updatedAt === "string" ? row.updatedAt : "",
  };
}

function toMember(raw: unknown): TeamMember | null {
  const row = asRecord(raw);
  const id = typeof row.id === "string" ? row.id : "";
  const accountId = typeof row.accountId === "string" ? row.accountId : "";
  if (!id || !accountId || !isRole(row.role)) {
    return null;
  }
  return {
    id,
    accountId,
    identifier: typeof row.identifier === "string" && row.identifier ? row.identifier : accountId.slice(0, 8),
    role: row.role,
    createdAt: typeof row.createdAt === "string" ? row.createdAt : "",
  };
}

const WIKI_TEAMS = "/wiki/teams";

export async function listTeams(session: RemoteSession): Promise<TeamInfo[]> {
  const data = await request<unknown>(session, "GET", WIKI_TEAMS);
  const rows = Array.isArray(data) ? data : (asRecord(data).teams ?? asRecord(data).items ?? []);
  return (Array.isArray(rows) ? rows : []).map(toTeam).filter((item): item is TeamInfo => item !== null);
}

function readTeam(data: unknown): TeamInfo | null {
  return toTeam(data) ?? toTeam(asRecord(data).team);
}

export async function updateTeam(
  session: RemoteSession,
  id: string,
  input: { name: string; description: string },
): Promise<TeamInfo> {
  const data = await request<unknown>(session, "PATCH", `${WIKI_TEAMS}/${encodeURIComponent(id)}`, {
    name: input.name.trim(),
    description: input.description.trim(),
  });
  const team = readTeam(data);
  if (!team) {
    throw new Error(t("team.saveFailed"));
  }
  return team;
}

export async function createTeam(session: RemoteSession, name: string): Promise<TeamInfo> {
  const data = await request<unknown>(session, "POST", WIKI_TEAMS, {
    name: name.trim(),
  });
  const team = readTeam(data);
  if (!team) {
    throw new Error(t("team.createFailed"));
  }
  return team;
}

/** 用团队码看名称和详情，不加入。 */
export async function previewTeam(session: RemoteSession, raw: string): Promise<TeamPreview> {
  const code = raw.trim();
  if (!code) {
    throw new Error(t("team.badCode"));
  }
  const row = asRecord(await request<unknown>(session, "GET", `${WIKI_TEAMS}/by-code/${encodeURIComponent(code)}`));
  const id = typeof row.id === "string" ? row.id : "";
  if (!id) {
    throw new Error(t("team.loadFailed"));
  }
  return {
    id,
    name: typeof row.name === "string" && row.name.trim() ? row.name : t("team.untitled"),
    description: typeof row.description === "string" ? row.description : null,
    createdAt: typeof row.createdAt === "string" ? row.createdAt : "",
    updatedAt: typeof row.updatedAt === "string" ? row.updatedAt : "",
    memberCount: typeof row.memberCount === "number" ? row.memberCount : 0,
    alreadyMember: row.alreadyMember === true,
    role: isRole(row.role) ? row.role : null,
  };
}

/** 用接口下发的团队码加入，不在本地团队列表里反查 id */
export async function joinTeam(session: RemoteSession, raw: string): Promise<TeamInfo> {
  const code = raw.trim();
  if (!code) {
    throw new Error(t("team.badCode"));
  }
  const data = await request<unknown>(session, "POST", `${WIKI_TEAMS}/join`, { code });
  const team = readTeam(data);
  if (!team) {
    throw new Error(t("team.joinFailed"));
  }
  return team;
}

export async function leaveTeam(session: RemoteSession, id: string): Promise<void> {
  await request(session, "POST", `${WIKI_TEAMS}/${encodeURIComponent(id)}/leave`);
}

/** 拥有者解散团队。成员关系随之失效。 */
export async function dissolveTeam(session: RemoteSession, id: string): Promise<void> {
  await request(session, "POST", `${WIKI_TEAMS}/${encodeURIComponent(id)}/dissolve`);
}

export async function loadTeam(session: RemoteSession, id: string): Promise<{ team: TeamInfo; members: TeamMember[] }> {
  const data = asRecord(await request<unknown>(session, "GET", `${WIKI_TEAMS}/${encodeURIComponent(id)}`));
  const team = toTeam(data.team);
  if (!team) {
    throw new Error(t("team.loadFailed"));
  }
  const members = (Array.isArray(data.members) ? data.members : []).map(toMember).filter((item): item is TeamMember => item !== null);
  return { team, members };
}

export async function setTeamRole(
  session: RemoteSession,
  teamId: string,
  accountId: string,
  role: TeamRole,
): Promise<TeamMember> {
  const member = toMember(
    await request<unknown>(session, "PATCH", `${WIKI_TEAMS}/${encodeURIComponent(teamId)}/members/${encodeURIComponent(accountId)}`, { role }),
  );
  if (!member) {
    throw new Error(t("team.roleFailed"));
  }
  return member;
}

/** 服务端重新签发邀请码，旧码失效。 */
export async function refreshTeamCode(session: RemoteSession, id: string): Promise<TeamInfo> {
  const data = await request<unknown>(session, "POST", `${WIKI_TEAMS}/${encodeURIComponent(id)}/code`);
  const team = readTeam(data);
  if (!team) {
    throw new Error(t("team.refreshFailed"));
  }
  return team;
}
