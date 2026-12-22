// Whether to show admin links for the signed-in account (Milestone 5).
// This only shapes the interface: every admin page and API call is checked
// again by the server, so changing stored browser data grants nothing.
export const adminPermissions = (user) => (Array.isArray(user?.adminPermissions) ? user.adminPermissions : [])
export const hasAdminConsole = (user) => adminPermissions(user).length > 0
export const readStoredUser = () => { try { return JSON.parse(localStorage.getItem('user') || 'null') } catch { return null } }
