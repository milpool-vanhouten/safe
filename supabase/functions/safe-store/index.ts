// Write endpoint for the "safe" personal data check site.
//
// This project's automatic data API is switched off, so the site's server calls
// this function instead. All writes require a separate server secret.
// No read endpoint exposes contacts or signups.

import postgres from 'https://deno.land/x/postgresjs@v3.4.5/mod.js'

// SUPABASE_DB_URL is a built-in environment variable.
const sql = postgres(Deno.env.get('SUPABASE_DB_URL')!, { max: 2, idle_timeout: 20, connect_timeout: 8, prepare: false })

const json = (body: unknown, status = 200) =>
  new Response(JSON.stringify(body), { status, headers: { 'content-type': 'application/json' } })

const text = (v: unknown, n: number) => (v == null ? null : String(v).slice(0, n))

// Only the web server holds the random bearer value. The shared Supabase
// project stores a verifier so its other functions never receive that value.
async function authorized(req: Request) {
  const secret = req.headers.get('x-safe-store-secret')
  const expected = Deno.env.get('SAFE_STORE_SECRET_SHA256')
  if (!secret || !expected || secret.length > 256) return false
  const hash = await crypto.subtle.digest('SHA-256', new TextEncoder().encode(secret))
  return Array.from(new Uint8Array(hash), b => b.toString(16).padStart(2, '0')).join('') === expected
}

Deno.serve(async (req) => {
  if (req.method !== 'POST') return json({ error: 'Use POST.' }, 405)

  if (!await authorized(req)) {
    return json({ error: 'Unauthorized.' }, 401)
  }

  let body: Record<string, unknown>
  try {
    body = await req.json()
  } catch {
    return json({ error: 'Expected JSON.' }, 400)
  }

  try {
    if (body.kind === 'waitlist' && body.entry && typeof body.entry === 'object') {
      const entry = body.entry as Record<string, unknown>
      if (typeof entry.email !== 'string' || entry.email.length > 254 ||
          (entry.feedback != null && (typeof entry.feedback !== 'string' || entry.feedback.length > 300 || entry.feedback.includes('\0'))) ||
          !/^[^\s@]+@[^\s@]+\.[^\s@]{2,}$/.test(entry.email) || !entry.consent_text) {
        return json({ error: 'Invalid signup.' }, 400)
      }
      await sql`select public.safe_join_waitlist(${JSON.stringify(entry)}::text::jsonb)`
    } else if (body.kind === 'report') {
      await sql`select public.safe_save_report(${JSON.stringify(body)}::text::jsonb)`
    } else if (body.kind === 'event') {
      await sql`select public.safe_track(${JSON.stringify(body)}::text::jsonb)`
    } else if (body.kind === 'forget') {
      await sql`select public.safe_forget_lead(${text(body.email, 254) ?? ''}::text)`
    } else {
      return json({ error: 'Unknown kind.' }, 400)
    }
    return json({ ok: true })
  } catch {
    console.error('safe-store write failed')
    return json({ error: 'Could not save.' }, 500)
  }
})
