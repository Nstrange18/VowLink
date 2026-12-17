// The approved WhatsApp button opens /invite/<value>. Weddings put a readable
// slug there; events put their 48-character guest token, which lives elsewhere.
export const eventInvitePath = pathname => {
  const token = /^\/invite\/([a-f0-9]{48})\/?$/.exec(pathname)?.[1]
  return token ? `/event-invite/${token}` : null
}
