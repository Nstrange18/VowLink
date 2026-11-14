import axios from 'axios'
import { toast } from 'react-toastify'

const getBaseURL = () => {
  if (import.meta.env.VITE_API_URL) {
    return import.meta.env.VITE_API_URL.replace(/\/+$/, '')
  }
  const isLocal = window.location.hostname === 'localhost' || window.location.hostname === '127.0.0.1'
  if (isLocal) return 'http://localhost:5000/api'
  console.warn('VITE_API_URL is not set. Production API requests require this environment variable.')
  return '/api'
}

const api = axios.create({
  baseURL: getBaseURL(),
})

const SLOW_REQUEST_MS = 8000

const notifyNetworkIssue = (type) => {
  if (typeof window === 'undefined') return
  window.dispatchEvent(new CustomEvent('vowlink:api-network-issue', { detail: { type } }))
}

// -- Attach access token to every request -----------------------------------
api.interceptors.request.use((config) => {
  config.metadata = {
    ...(config.metadata || {}),
    startedAt: Date.now(),
  }

  const token = localStorage.getItem('token')
  if (token) {
    config.headers.Authorization = `Bearer ${token}`
  } else if (config.headers.Authorization) {
    delete config.headers.Authorization
  }
  return config
})

// -- Auto-refresh on 401, but do NOT interfere with auth-page errors ---------
let isRefreshing = false
let failedQueue = []
let sessionToastId = null

const showSessionRefreshing = () => {
  if (!sessionToastId) {
    sessionToastId = toast.loading('Refreshing your session...', {
      toastId: 'session-refreshing',
    })
  }
}

const clearSessionRefreshing = () => {
  if (sessionToastId) {
    toast.dismiss(sessionToastId)
    sessionToastId = null
  }
}

const showSessionExpired = (message) => {
  if (sessionToastId) {
    toast.update(sessionToastId, {
      render: message,
      type: 'error',
      isLoading: false,
      autoClose: 3500,
      closeOnClick: true,
    })
    sessionToastId = null
    return
  }

  toast.error(message, { toastId: 'session-expired' })
}

const redirectAfterSessionFailure = (path) => {
  window.setTimeout(() => {
    window.location.href = path
  }, 900)
}

const processQueue = (error, token = null) => {
  failedQueue.forEach((prom) => (error ? prom.reject(error) : prom.resolve(token)))
  failedQueue = []
}

api.interceptors.response.use(
  (response) => {
    const startedAt = response.config?.metadata?.startedAt
    if (startedAt && Date.now() - startedAt > SLOW_REQUEST_MS) {
      notifyNetworkIssue('slow-request')
    }
    return response
  },
  async (error) => {
    const original = error.config

    const startedAt = original?.metadata?.startedAt
    if (startedAt && Date.now() - startedAt > SLOW_REQUEST_MS) {
      notifyNetworkIssue('slow-request')
    }

    if (!error.response && error.request) {
      notifyNetworkIssue('network-failure')
    }

    // If there is no request config, just return the error
    if (!original) {
      return Promise.reject(error)
    }

    // These routes should show their own toast errors.
    // Example: login should show "Account does not exist" instead of being intercepted.
    const isAuthPageRequest =
      original?.url?.includes('/auth/login') ||
      original?.url?.includes('/auth/signup') ||
      original?.url?.includes('/accounts/register') ||
      original?.url?.includes('/auth/forgot-password') ||
      original?.url?.includes('/auth/reset-password')

    if (error.response?.status === 401 && !original._retry && !isAuthPageRequest) {
      const refreshToken = localStorage.getItem('refreshToken')

      // No refresh token -> force logout
      if (!refreshToken) {
        localStorage.removeItem('token')
        localStorage.removeItem('refreshToken')

        localStorage.removeItem('user')
        delete api.defaults.headers.common.Authorization
        showSessionExpired('Your session has expired. Please sign in again.')
        redirectAfterSessionFailure('/admin/login')
        return Promise.reject(error)
      }

      if (isRefreshing) {
        // Queue requests while refresh is in progress
        return new Promise((resolve, reject) => {
          failedQueue.push({ resolve, reject })
        })
          .then((token) => {
            original.headers.Authorization = `Bearer ${token}`
            return api(original)
          })
          .catch((err) => Promise.reject(err))
      }

      original._retry = true
      isRefreshing = true
      showSessionRefreshing()

      try {
        const res = await axios.post(
          `${getBaseURL()}/auth/refresh`,
          { refreshToken }
        )

        const newToken = res.data.accessToken

        localStorage.setItem('token', newToken)
        api.defaults.headers.common.Authorization = `Bearer ${newToken}`

        processQueue(null, newToken)
        clearSessionRefreshing()

        original.headers.Authorization = `Bearer ${newToken}`
        return api(original)
      } catch (refreshError) {
        processQueue(refreshError, null)

        // Refresh token expired -> force logout
        localStorage.removeItem('token')
        localStorage.removeItem('refreshToken')
        localStorage.removeItem('user')
        delete api.defaults.headers.common.Authorization
        showSessionExpired('Your session has expired. Please sign in again.')
        redirectAfterSessionFailure('/admin/login')

        return Promise.reject(refreshError)
      } finally {
        isRefreshing = false
      }
    }

    return Promise.reject(error)
  }
)

export default api

