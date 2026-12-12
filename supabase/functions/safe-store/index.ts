// Write endpoint for the "safe" personal data check site.
//
// This project's automatic data API is switched off, so the site's server calls
// this function instead. It can do exactly three things, each through a narrow
// database function: save a lead, count a funnel event, delete a lead. It never
// returns any data.

import postgres from 'https://deno.land/x/postgresjs@v3.4.5/mod.js'

// SUPABASE_DB_URL is a built-in environment variable.
const sql = postgres(Deno.env.get('SUPABASE_DB_URL')!, { max: 2, idle_timeout: 20, connect_timeout: 8, prepare: false })

const json = (body: unknown, status = 200) =>
  new Response(JSON.stringify(body), { status, headers: { 'content-type': 'application/json' } })

const text = (v: unknown, n: number) => (v == null ? null : String(v).slice(0, n))

Deno.serve(async (req) => {
  if (req.method !== 'POST') return json({ error: 'Use POST.' }, 405)

  let body: Record<string, unknown>
  try {
    body = await req.json()
  } catch {
    return json({ error: 'Expected JSON.' }, 400)
  }

  try {
    if (body.kind === 'lead' && body.lead && typeof body.lead === 'object') {
      // Sent as text and cast in SQL, so the driver does not encode it a second time.
      await sql`select public.safe_capture_lead(${JSON.stringify(body.lead)}::text::jsonb)`
    } else if (body.kind === 'event') {
      await sql`select public.safe_log_event(${text(body.type, 30)}::text, ${text(body.source, 60)}::text, ${text(body.detail, 40)}::text)`
    } else if (body.kind === 'forget') {
      await sql`select public.safe_forget_lead(${text(body.email, 254) ?? ''}::text)`
    } else {
      return json({ error: 'Unknown kind.' }, 400)
    }
    return json({ ok: true })
  } catch (err) {
    console.error('safe-store failed:', err instanceof Error ? err.message : String(err))
    return json({ error: 'Could not save.' }, 500)
  }
})
