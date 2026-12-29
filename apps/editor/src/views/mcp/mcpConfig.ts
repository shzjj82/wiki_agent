export type StdioLaunch = { command: string; args: string[] };

export const PUBLIC_MCP_ORIGIN = ((import.meta.env.VITE_EDITOR_PUBLIC_ORIGIN as string | undefined) || "https://wiki.championsea.online").replace(/\/$/, "");

export function tomlString(value: string): string {
  return `"${value.replace(/\\/g, "\\\\").replace(/"/g, '\\"')}"`;
}

export function yamlString(value: string): string {
  return `'${value.replace(/'/g, "''")}'`;
}

export function cursorStdioJson(launch: StdioLaunch): string {
  return JSON.stringify({ mcpServers: { "wiki-agent": { command: launch.command, args: launch.args } } }, null, 2);
}

export function cursorHttpJson(url: string, token: string): string {
  return JSON.stringify(
    {
      mcpServers: {
        "wiki-agent": {
          url,
          headers: { Authorization: `Bearer ${token}` },
        },
      },
    },
    null,
    2,
  );
}

export function workbuddyStdioJson(launch: StdioLaunch): string {
  return cursorStdioJson(launch);
}

export function workbuddyHttpJson(url: string, token: string): string {
  return JSON.stringify(
    {
      mcpServers: {
        "wiki-agent": {
          type: "streamableHttp",
          url,
          headers: { Authorization: `Bearer ${token}` },
        },
      },
    },
    null,
    2,
  );
}

export function codexStdioToml(launch: StdioLaunch): string {
  const args = launch.args.map(tomlString).join(", ");
  return `[mcp_servers.wiki-agent]\ncommand = ${tomlString(launch.command)}\nargs = [${args}]`;
}

export function codexHttpToml(url: string, token: string): string {
  return `[mcp_servers.wiki-agent]\nurl = ${tomlString(url)}\nhttp_headers = { Authorization = ${tomlString(`Bearer ${token}`)} }`;
}

export function deepseekStdioYaml(launch: StdioLaunch): string {
  const args = launch.args.map((item) => yamlString(item)).join(", ");
  return [
    "- insert:",
    "    - id: mcp-server-wiki-agent",
    "      name: '@deepseek-ai/dsh-mcp-manager/server'",
    "      config:",
    "        serverName: wiki-agent",
    "        transport: stdio",
    `        command: ${yamlString(launch.command)}`,
    `        args: [${args}]`,
  ].join("\n");
}

export function deepseekHttpYaml(url: string, token: string): string {
  return [
    "- insert:",
    "    - id: mcp-server-wiki-agent",
    "      name: '@deepseek-ai/dsh-mcp-manager/server'",
    "      config:",
    "        serverName: wiki-agent",
    "        transport: streamable-http",
    `        url: ${yamlString(url)}`,
    "        headers:",
    `          Authorization: ${yamlString(`Bearer ${token}`)}`,
  ].join("\n");
}

export function stdioArgsText(launch: StdioLaunch): string {
  return launch.args.join(" ");
}

export function stdioArgsLines(launch: StdioLaunch): string {
  return launch.args.join("\n");
}
