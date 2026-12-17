export type SkillGrants = {
  files: boolean;
  open: boolean;
  shell: boolean;
};

const GRANT_KEY = "editor:ai-skill-grants";

export const EMPTY_GRANTS: SkillGrants = { files: false, open: false, shell: false };

export function loadSkillGrants(): SkillGrants {
  try {
    const raw = localStorage.getItem(GRANT_KEY);
    if (!raw) {
      return { ...EMPTY_GRANTS };
    }
    const parsed = JSON.parse(raw) as Partial<SkillGrants>;
    return {
      files: Boolean(parsed.files),
      open: Boolean(parsed.open),
      shell: Boolean(parsed.shell),
    };
  } catch {
    return { ...EMPTY_GRANTS };
  }
}

export function saveSkillGrants(grants: SkillGrants) {
  localStorage.setItem(GRANT_KEY, JSON.stringify(grants));
}
