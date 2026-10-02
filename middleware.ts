import { next } from '@vercel/edge';

export default function middleware(request: Request) {
  const cookie = request.headers.get('cookie') ?? '';
  const authed = cookie.split(';').some((c) => c.trim() === 'pe_auth=1');
  if (authed) return next();

  const url = new URL(request.url);

  if (url.searchParams.has('password')) {
    const password = url.searchParams.get('password');
    const expected = process.env.ACCESS_PASSWORD;
    if (!expected || password === expected) {
      const dest = new URL(url.pathname, url.origin);
      return new Response(null, {
        status: 302,
        headers: {
          Location: dest.toString(),
          'Set-Cookie': 'pe_auth=1; Path=/; HttpOnly; SameSite=Lax; Max-Age=2592000',
        },
      });
    }
    return loginPage('Wrong password.');
  }

  return loginPage();
}

function loginPage(error?: string) {
  const html = `<!DOCTYPE html>
<html lang="en">
<head>
<meta charset="utf-8"/>
<meta name="viewport" content="width=device-width,initial-scale=1"/>
<title>photo-editor</title>
<style>
  *{box-sizing:border-box;margin:0}
  body{min-height:100vh;display:flex;align-items:center;justify-content:center;
       background:#111;color:#e0e0e0;font-family:system-ui,sans-serif}
  form{display:flex;flex-direction:column;gap:12px;width:min(320px,90vw)}
  h1{font-size:1.25rem;font-weight:600;text-align:center}
  input{padding:10px 12px;border:1px solid #333;border-radius:6px;
        background:#1a1a1a;color:#e0e0e0;font-size:1rem}
  input:focus{outline:none;border-color:#666}
  button{padding:10px;border:none;border-radius:6px;background:#fff;
         color:#111;font-size:1rem;font-weight:600;cursor:pointer}
  button:hover{background:#ddd}
  .error{color:#f87171;font-size:0.875rem;text-align:center}
</style>
</head>
<body>
<form method="get">
  <h1>photo-editor</h1>
  ${error ? `<p class="error">${error}</p>` : ''}
  <input type="password" name="password" placeholder="Password" required autofocus/>
  <button type="submit">Enter</button>
</form>
</body>
</html>`;
  return new Response(html, {
    status: 401,
    headers: { 'Content-Type': 'text/html; charset=utf-8' },
  });
}

export const config = {
  matcher: ['/((?!_vercel|favicon\\.ico).*)'],
};
