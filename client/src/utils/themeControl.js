import { createContext, useContext } from 'react'

// Lets app headers render the theme switch inside their own layout instead of
// the floating global button. Falls back gracefully when no provider exists.
export const ThemeControlContext = createContext(null)
export const useThemeControl = () => useContext(ThemeControlContext)
