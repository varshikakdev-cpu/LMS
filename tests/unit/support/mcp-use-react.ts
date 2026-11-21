export function useHostContext() {
  return { locale: 'en', timeZone: 'UTC' }
}

export function useToolContext() {
  return { toolResult: null, meta: {} }
}
