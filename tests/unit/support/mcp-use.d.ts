declare module 'mcp-use/react' {
  export function useHostContext(): { locale?: string; timeZone?: string }
  export function useToolContext(): { toolResult?: unknown; meta?: Record<string, unknown> }
}
