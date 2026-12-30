const trimTrailingSlash = (value) => String(value || '').replace(/\/+$/, '');

const getPublicSiteUrl = (req) => {
  const configured = trimTrailingSlash(
    process.env.VITE_PUBLIC_SITE_URL || process.env.PUBLIC_SITE_URL || process.env.SITE_URL
  );
  return configured || `https://${req.headers.host}`;
};

const escapeHtml = (value) =>
  String(value || '')
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
    .replace(/'/g, '&#39;');

const eventPreview = (site, token) => `
<!DOCTYPE html>
<html lang="en">
<head>
  <meta charset="UTF-8">
  <title>You are invited | VowLink</title>
  <meta name="robots" content="noindex">
  <meta name="description" content="Tap the link to view your personal invitation and RSVP. Powered by VowLink.">
  <meta property="og:type" content="website">
  <meta property="og:title" content="You are invited">
  <meta property="og:description" content="Tap the link to view your personal invitation and RSVP. Powered by VowLink.">
  <meta property="og:image" content="${site}/vowlink-logo.png">
</head>
<body>
  <p>Opening your invitation...</p>
  <script>
    window.location.replace("/event-invite/${token}");
  </script>
</body>
</html>
`.trim();

module.exports = async (req, res) => {
  if (!req.query.slug) {
    return res.status(400).send('Slug is required');
  }
  // Event links carry the guest's private 48-character token. Their preview is general, so
  // the token is never sent to the wedding API or written to a log.
  if (/^[a-f0-9]{48}$/.test(String(req.query.slug))) {
    res.setHeader('Content-Type', 'text/html');
    res.setHeader('Cache-Control', 'no-store');
    res.setHeader('Referrer-Policy', 'no-referrer');
    return res.status(200).send(eventPreview(getPublicSiteUrl(req), req.query.slug));
  }

  const slug = encodeURIComponent(String(req.query.slug));

  let apiBaseUrl = process.env.VITE_API_URL || process.env.API_URL;
  apiBaseUrl = apiBaseUrl ? trimTrailingSlash(apiBaseUrl) : '';
  const publicSiteUrl = getPublicSiteUrl(req);

  try {
    if (!apiBaseUrl) {
      throw new Error('VITE_API_URL is required for share previews');
    }

    const url = `${apiBaseUrl}/invitations/slug/${slug}`;
    const response = await fetch(url);
    if (!response.ok) {
      throw new Error(`Backend returned status ${response.status}`);
    }
    
    const invitation = await response.json();
    if (!invitation) {
      throw new Error('Empty invitation data');
    }

    const user = invitation.userId || {};
    const partner1 = user.partner1Name || '';
    const partner2 = user.partner2Name || '';
    const coupleNames = partner1 && partner2 ? `${partner1} & ${partner2}` : 'Our';
    const coupleNamesText = partner1 && partner2 ? `${partner1} and ${partner2}` : 'us';

    const title = `${coupleNames}'s Wedding Invitation`;
    
    let descriptionText = user.customShareMessage
      ? user.customShareMessage.trim()
      : `You are specially invited to celebrate the wedding of ${coupleNamesText}. Tap the link to view your invitation and RSVP.`;
    
    // Ensure "Powered by VowLink" is included in description
    const description = descriptionText.toLowerCase().includes('powered by vowlink')
      ? descriptionText
      : `${descriptionText} Powered by VowLink.`;
    
    // Choose image:
    // 1. couplePhotoUrl (uploaded photo)
    // 2. customCardBg (selected template)
    // 3. Fallback default VowLink logo
    let imageUrl = '';
    if (user.couplePhotoUrl) {
      let url = user.couplePhotoUrl;
      if (url.includes('res.cloudinary.com') && url.includes('/upload/')) {
        url = url.replace('/upload/', '/upload/q_auto,w_500/');
      }
      imageUrl = url;
    } else if (user.customCardBg) {
      const bg = user.customCardBg;
      if (bg.startsWith('http://') || bg.startsWith('https://')) {
        let url = bg;
        if (url.includes('res.cloudinary.com') && url.includes('/upload/')) {
          url = url.replace('/upload/', '/upload/q_auto,w_500/');
        }
        imageUrl = url;
      } else {
        const cleanBg = bg.startsWith('/') ? bg : `/${bg}`;
        imageUrl = `${publicSiteUrl}${cleanBg}`;
      }
    } else {
      imageUrl = `${publicSiteUrl}/vowlink-logo.webp`;
    }

    const inviteUrl = `${publicSiteUrl}/invite/${slug}`;

    const html = `
<!DOCTYPE html>
<html lang="en">
<head>
  <meta charset="UTF-8">
  <title>${escapeHtml(title)}</title>
  <meta name="description" content="${escapeHtml(description)}">
  
  <!-- Open Graph / Facebook -->
  <meta property="og:type" content="website">
  <meta property="og:url" content="${inviteUrl}">
  <meta property="og:title" content="${escapeHtml(title)}">
  <meta property="og:description" content="${escapeHtml(description)}">
  <meta property="og:image" content="${escapeHtml(imageUrl)}">
  <meta property="og:image:width" content="1200">
  <meta property="og:image:height" content="630">

  <!-- Twitter -->
  <meta property="twitter:card" content="summary_large_image">
  <meta property="twitter:url" content="${inviteUrl}">
  <meta property="twitter:title" content="${escapeHtml(title)}">
  <meta property="twitter:description" content="${escapeHtml(description)}">
  <meta property="twitter:image" content="${escapeHtml(imageUrl)}">
</head>
<body>
  <p>Redirecting to invitation...</p>
  <script>
    window.location.href = "${inviteUrl}";
  </script>
</body>
</html>
    `.trim();

    res.setHeader('Content-Type', 'text/html');
    return res.status(200).send(html);

  } catch (error) {
    console.error('Error rendering preview:', error.message);
    const fallbackTitle = "Wedding Invitation | VowLink";
    const fallbackDesc = "You are specially invited to celebrate. Tap the link to view your invitation and RSVP. Powered by VowLink.";
    const publicSiteUrl = getPublicSiteUrl(req);
    const fallbackImg = `${publicSiteUrl}/vowlink-logo.webp`;
    const fallbackUrl = `${publicSiteUrl}/invite/${slug}`;

    const html = `
<!DOCTYPE html>
<html lang="en">
<head>
  <meta charset="UTF-8">
  <title>${fallbackTitle}</title>
  <meta name="description" content="${fallbackDesc}">
  <meta property="og:type" content="website">
  <meta property="og:url" content="${fallbackUrl}">
  <meta property="og:title" content="${fallbackTitle}">
  <meta property="og:description" content="${fallbackDesc}">
  <meta property="og:image" content="${fallbackImg}">
  <meta property="og:image:width" content="1200">
  <meta property="og:image:height" content="630">
</head>
<body>
  <p>Redirecting to invitation...</p>
  <script>
    window.location.href = "${fallbackUrl}";
  </script>
</body>
</html>
    `.trim();
    res.setHeader('Content-Type', 'text/html');
    return res.status(200).send(html);
  }
};
