const apiBaseUrl = (import.meta.env.VITE_API_URL || '').replace(/\/+$/, '')

export async function apiRequest(path, options = {}) {
  const sessionId = window.sessionStorage.getItem('bocado-session-id')
  const response = await fetch(`${apiBaseUrl}${path}`, {
    ...options,
    credentials: 'include',
    headers: {
      ...(options.body ? { 'Content-Type': 'application/json' } : {}),
      ...options.headers,
      ...(sessionId ? { 'X-Session-Id': sessionId } : {}),
    },
  })

  const responseText = await response.text()
  let data = null
  if (responseText) {
    try {
      data = JSON.parse(responseText)
    } catch {
      throw new Error('El servidor devolvió una respuesta inválida.')
    }
  }

  if (!response.ok) {
    const error = new Error(data?.error || 'No se pudo completar la solicitud.')
    error.status = response.status
    throw error
  }

  if (data?.sessionId) {
    window.sessionStorage.setItem('bocado-session-id', data.sessionId)
  }

  return data
}

export function clearSessionId() {
  window.sessionStorage.removeItem('bocado-session-id')
}
