import { useEffect, useState } from 'react'
import './ThemeToggle.css'

function ThemeToggle() {
  const [theme, setTheme] = useState(
    () => localStorage.getItem('bocado-theme') || 'light',
  )

  useEffect(() => {
    document.documentElement.dataset.theme = theme
    localStorage.setItem('bocado-theme', theme)
  }, [theme])

  const isDark = theme === 'dark'

  return (
    <button
      aria-label={`Cambiar a tema ${isDark ? 'claro' : 'oscuro'}`}
      aria-pressed={isDark}
      className="theme-toggle"
      onClick={() => setTheme(isDark ? 'light' : 'dark')}
      type="button"
    >
      <span aria-hidden="true">{isDark ? '☀' : '☾'}</span>
      <span className="theme-toggle-label">{isDark ? 'Claro' : 'Oscuro'}</span>
    </button>
  )
}

export default ThemeToggle
