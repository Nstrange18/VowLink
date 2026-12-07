import axios from 'axios'
import { toast } from 'react-toastify'
import { eventSessionVersion, notifyEventSessionChange } from './eventSession'
import { authDestination } from './authDestination'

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
    eventSession: eventSessionVersion(),
  }

  const token = localStorage.getItem('token')
  if (token && !config.skipAuth) {
    config.headers.Authorization = `Bearer ${token}`
  } else if (config.headers.Authorization) {
    delete config.headers.Authorization
  }
  return config
})

// -- Auto-refresh on 401, but do NOT interfere with auth-page errors ---------
let isRefreshing = false
let refreshSession = null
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
  const session = eventSessionVersion()
  const intended = authDestination(window.location.pathname + window.location.search + window.location.hash)
  window.setTimeout(() => {
      // The authenticated boundary may already have reached sign-in with its
      // returnTo state. Do not reload that form or replace its intended URL.
      if (session === eventSessionVersion() && window.location.pathname !== path) {
        window.location.href = `${path}?returnTo=${encodeURIComponent(intended)}`
      }
  }, 900)
}

const processQueue = (error, token = null) => {
  failedQueue.forEach((prom) => (error ? prom.reject(error) : prom.resolve(token)))
  failedQueue = []
}

api.interceptors.response.use(
  (response) => {
    if (response.config?.metadata?.eventSession !== undefined && response.config.metadata.eventSession !== eventSessionVersion()) return response
    const startedAt = response.config?.metadata?.startedAt
    if (startedAt && Date.now() - startedAt > SLOW_REQUEST_MS) {
      notifyNetworkIssue('slow-request')
    }
    return response
  },
  async (error) => {
    const original = error.config

    // Obsolete requests must not affect the next account's session or banners.
    if (original?.metadata?.eventSession !== undefined && original.metadata.eventSession !== eventSessionVersion()) {
      return Promise.reject(error)
    }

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
      original?.skipAuth ||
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
        notifyEventSessionChange()
        delete api.defaults.headers.common.Authorization
        showSessionExpired('Your session has expired. Please sign in again.')
        redirectAfterSessionFailure('/admin/login')
        return Promise.reject(error)
      }

      if (isRefreshing) {
        const waitingForSession = refreshSession
        // Queue requests while refresh is in progress
        return new Promise((resolve, reject) => {
          failedQueue.push({ resolve, reject })
        })
          .then((token) => {
            if (original.metadata?.eventSession !== eventSessionVersion()) throw new Error('Session changed during refresh')
            original.headers.Authorization = `Bearer ${token}`
            return api(original)
          })
          .catch((err) => {
            if (original.metadata?.eventSession !== eventSessionVersion()) return Promise.reject(err)
            // A different account's refresh outcome is not this request's
            // authentication result. Retry with its own current credentials.
            if (waitingForSession !== original.metadata.eventSession) return api(original)
            return Promise.reject(err)
          })
      }

      original._retry = true
      isRefreshing = true
      refreshSession = eventSessionVersion()
      showSessionRefreshing()

      try {
        const session = eventSessionVersion()
        const res = await axios.post(
          `${getBaseURL()}/auth/refresh`,
          { refreshToken }
        )

        if (session !== eventSessionVersion()) throw new Error('Session changed during refresh')

        const newToken = res.data.accessToken

        localStorage.setItem('token', newToken)
        api.defaults.headers.common.Authorization = `Bearer ${newToken}`

        processQueue(null, newToken)
        clearSessionRefreshing()

        original.headers.Authorization = `Bearer ${newToken}`
        return api(original)
      } catch (refreshError) {
        processQueue(refreshError, null)

        if (original.metadata?.eventSession !== eventSessionVersion()) {
          clearSessionRefreshing()
          return Promise.reject(refreshError)
        }

        // Refresh token expired -> force logout
        localStorage.removeItem('token')
        localStorage.removeItem('refreshToken')
        localStorage.removeItem('user')
        notifyEventSessionChange()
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

