import { Navigate, useLocation } from 'react-router-dom'
import { hasAdminConsole } from '../utils/adminSession'

const ProtectedRoute = ({ children, adminOnly = false }) => {
  const location = useLocation()
  const token = localStorage.getItem('token')
  if (!token) {
    return <Navigate to="/admin/login" replace state={{ returnTo: location.pathname + location.search + location.hash }} />
  }
  let storedUser
  try { storedUser = JSON.parse(localStorage.getItem('user') || '{}') } catch { storedUser = null }
  if (!storedUser) return <Navigate to="/admin/login" replace />
  // Admin pages are checked again by the server; this only routes the browser.
  if (adminOnly) return hasAdminConsole(storedUser) ? children : <Navigate to={storedUser.accountMode === 'events' ? '/events' : '/admin/dashboard'} replace />
  if (storedUser.accountMode === 'events') return <Navigate to="/events" replace />

  return children
}

export default ProtectedRoute
