import { Navigate, useLocation } from 'react-router-dom'

const ProtectedRoute = ({ children, adminOnly = false }) => {
  const location = useLocation()
  const token = localStorage.getItem('token')
  if (!token) {
    return <Navigate to="/admin/login" replace state={{ returnTo: location.pathname + location.search + location.hash }} />
  }
  let storedUser
  try { storedUser = JSON.parse(localStorage.getItem('user') || '{}') } catch { storedUser = null }
  if (!storedUser) return <Navigate to="/admin/login" replace />
  if (storedUser.accountMode === 'events') return <Navigate to="/events" replace />

  if (adminOnly) {
    const user = storedUser
    if (user.role !== 'admin' || user.email?.toLowerCase() !== 'nwubachukwuemelie@gmail.com') {
      return <Navigate to="/admin/dashboard" replace />
    }
  }

  return children
}

export default ProtectedRoute
