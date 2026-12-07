import { useState } from 'react'
import { Icon } from '@iconify/react'

export default function PasswordInput({ id, label = 'password', ...props }) {
  const [visible, setVisible] = useState(false)
  return <div className="auth-password">
    <input {...props} id={id} type={visible ? 'text' : 'password'} />
    <button type="button" aria-label={`${visible ? 'Hide' : 'Show'} ${label}`} aria-controls={id} aria-pressed={visible} onClick={() => setVisible(value => !value)}>
      <Icon icon={visible ? 'lucide:eye-off' : 'lucide:eye'} aria-hidden="true" />
    </button>
  </div>
}
