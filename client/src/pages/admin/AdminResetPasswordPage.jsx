import { useState } from 'react'
import { useNavigate, useParams, Link } from 'react-router-dom'
import { useForm } from 'react-hook-form'
import { zodResolver } from '@hookform/resolvers/zod'
import { toast } from 'react-toastify'
import api from '../../utils/api'
import { resetPasswordSchema } from '../../utils/schemas'
import AuthLayout from '../../components/auth/AuthLayout'
import PasswordInput from '../../components/auth/PasswordInput'

const AdminResetPasswordPage = () => {
  const { token } = useParams()
  const navigate = useNavigate()
  const [loading, setLoading] = useState(false)
  const [error, setError] = useState('')
  const { register, handleSubmit, formState: { errors } } = useForm({ resolver: zodResolver(resetPasswordSchema) })

  const onSubmit = async (data) => {
    setLoading(true); setError('')
    try {
      await api.post(`/auth/reset-password/${token}`, { password: data.password })
      toast.success('Password reset. Please sign in with your new password.')
      navigate('/admin/login')
    } catch (err) {
      setError(err.response?.data?.message || 'Reset failed. The link may have expired.')
      setLoading(false)
    }
  }

  return (
    <AuthLayout eyebrow="Account recovery" title="Choose a new password" description="Pick something memorable that you don’t use elsewhere."
      footer={<>Link expired? <Link to="/admin/forgot-password">Request a new one</Link></>}>
      <form className="auth-form" onSubmit={handleSubmit(onSubmit)} aria-busy={loading} noValidate>
        {error && <p className="auth-error" role="alert">{error}</p>}
        <div className="auth-field"><label htmlFor="reset-password">New password</label><PasswordInput id="reset-password" autoComplete="new-password" {...register('password')} aria-invalid={Boolean(errors.password)} aria-describedby={errors.password ? 'reset-password-error' : undefined} />
          {errors.password && <p id="reset-password-error" className="auth-field-error">{errors.password.message}</p>}</div>
        <div className="auth-field"><label htmlFor="reset-confirm">Confirm new password</label><PasswordInput id="reset-confirm" label="confirm password" autoComplete="new-password" {...register('confirm')} aria-invalid={Boolean(errors.confirm)} aria-describedby={errors.confirm ? 'reset-confirm-error' : undefined} />
          {errors.confirm && <p id="reset-confirm-error" className="auth-field-error">{errors.confirm.message}</p>}</div>
        <button type="submit" disabled={loading} className="auth-primary">{loading ? 'Saving…' : 'Reset password'}</button>
      </form>
    </AuthLayout>
  )
}

export default AdminResetPasswordPage
