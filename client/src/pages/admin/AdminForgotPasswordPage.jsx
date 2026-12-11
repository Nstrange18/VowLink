import { useState } from 'react'
import { Link } from 'react-router-dom'
import { useForm } from 'react-hook-form'
import { zodResolver } from '@hookform/resolvers/zod'
import api from '../../utils/api'
import { forgotPasswordSchema } from '../../utils/schemas'
import AuthLayout from '../../components/auth/AuthLayout'

const AdminForgotPasswordPage = () => {
  const [loading, setLoading] = useState(false)
  const [sent, setSent] = useState('')
  const [error, setError] = useState('')
  const { register, handleSubmit, formState: { errors } } = useForm({ resolver: zodResolver(forgotPasswordSchema) })

  const onSubmit = async (data) => {
    setLoading(true); setError('')
    try {
      await api.post('/auth/forgot-password', { email: data.email })
      setSent(data.email)
    } catch (err) {
      setError(err.response?.data?.error || err.response?.data?.message || 'Something went wrong. Please try again.')
    } finally {
      setLoading(false)
    }
  }

  return (
    <AuthLayout eyebrow="Account recovery" title="Reset your password" description="Enter the email on your account and we’ll send you a secure reset link."
      footer={<>Remembered it? <Link to="/admin/login">Back to sign in</Link></>}>
      {sent ? (
        <div className="auth-success" role="status">
          <strong>Check your inbox</strong>
          <p>If an account exists for {sent}, a reset link is on its way. It expires in 1 hour. Check your spam folder if it doesn’t arrive.</p>
        </div>
      ) : (
        <form className="auth-form" onSubmit={handleSubmit(onSubmit)} aria-busy={loading} noValidate>
          {error && <p className="auth-error" role="alert">{error}</p>}
          <div className="auth-field"><label htmlFor="forgot-email">Email</label><input id="forgot-email" type="email" autoComplete="email" placeholder="you@example.com" {...register('email')} aria-invalid={Boolean(errors.email)} aria-describedby={errors.email ? 'forgot-email-error' : undefined} />
            {errors.email && <p id="forgot-email-error" className="auth-field-error">{errors.email.message}</p>}</div>
          <button type="submit" disabled={loading} className="auth-primary">{loading ? 'Sending link…' : 'Send reset link'}</button>
        </form>
      )}
    </AuthLayout>
  )
}

export default AdminForgotPasswordPage
