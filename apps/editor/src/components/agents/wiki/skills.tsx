import { useTranslation } from "react-i18next";
import { Button } from "@/components/ui/button";
import { Switch } from "@/components/ui/switch";
import { skillPreview, skillScope, type SkillCall, type SkillGrants, type SkillScope } from "@/lib/ai/skills";

export const skillLabel: Record<SkillScope, "wikiAsk.skillFiles" | "wikiAsk.skillOpen" | "wikiAsk.skillShell"> = {
  files: "wikiAsk.skillFiles",
  open: "wikiAsk.skillOpen",
  shell: "wikiAsk.skillShell",
};

const skillHint: Record<SkillScope, "wikiAsk.skillHintFiles" | "wikiAsk.skillHintOpen" | "wikiAsk.skillHintShell"> = {
  files: "wikiAsk.skillHintFiles",
  open: "wikiAsk.skillHintOpen",
  shell: "wikiAsk.skillHintShell",
};

export function SkillPermissions({ grants, onChange }: { grants: SkillGrants; onChange: (next: SkillGrants) => void }) {
  const { t: tr } = useTranslation();
  return (
    <div className="shrink-0 space-y-3 border-b border-border/40 px-4 py-3 text-sm">
      <p className="text-muted-foreground text-xs">{tr("wikiAsk.permHint")}</p>
      {(["files", "open", "shell"] as SkillScope[]).map((scope) => (
        <label key={scope} className="flex items-start justify-between gap-3">
          <span>
            <span className="block font-medium">{tr(skillLabel[scope])}</span>
            <span className="text-muted-foreground mt-0.5 block text-xs">{tr(skillHint[scope])}</span>
          </span>
          <Switch checked={grants[scope]} onCheckedChange={(checked) => onChange({ ...grants, [scope]: checked })} />
        </label>
      ))}
    </div>
  );
}

export function PendingSkills({
  calls,
  onDeny,
  onAllow,
}: {
  calls: SkillCall[];
  onDeny: (call: SkillCall) => void;
  onAllow: (call: SkillCall, remember: boolean) => void;
}) {
  const { t: tr } = useTranslation();
  return (
    <div className="shrink-0 space-y-2 border-t border-border/40 px-4 py-3">
      {calls.map((call, index) => (
        <div key={`${call.name}-${index}`} className="rounded-xl border border-border bg-muted/40 p-3 text-sm">
          <p className="font-medium">{tr("wikiAsk.skillAsk", { skill: tr(skillLabel[skillScope(call.name)]) })}</p>
          <p className="text-muted-foreground mt-1 font-mono text-xs break-all">{skillPreview(call)}</p>
          <div className="mt-2 flex flex-wrap justify-end gap-2">
            <Button type="button" variant="ghost" size="sm" onClick={() => onDeny(call)}>
              {tr("wikiAsk.skillDeny")}
            </Button>
            <Button type="button" variant="outline" size="sm" onClick={() => onAllow(call, false)}>
              {tr("wikiAsk.skillOnce")}
            </Button>
            <Button type="button" size="sm" onClick={() => onAllow(call, true)}>
              {tr("wikiAsk.skillAllow")}
            </Button>
          </div>
        </div>
      ))}
    </div>
  );
}
