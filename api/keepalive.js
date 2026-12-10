// Vercel calls this once a day (see "crons" in vercel.json). Supabase pauses a free project after
// 7 days without use; this daily read of an empty list keeps it awake through holidays.
// It writes nothing. The address and key are the same as at the top of public/app.js.
const SUPABASE_URL = 'https://acdpymiioxyqmkjwvvmn.supabase.co';
const SUPABASE_KEY = 'sb_publishable_wwMH_kEa7P0R_WENEtdTww_YinfNcNJ'; // public by design: without a list key it reaches nothing

module.exports = async (req, res) => {
  const answer = await fetch(`${SUPABASE_URL}/rest/v1/rpc/list_get`, {
    method: 'POST',
    headers: { apikey: SUPABASE_KEY, 'Content-Type': 'application/json' },
    body: JSON.stringify({ p_key: 'keepalive-comprar-diario' }),
  }).catch(() => null);
  res.status(answer?.ok ? 200 : 502).send(answer?.ok ? 'ok' : `Supabase no responde (${answer?.status || 'sin conexión'})`);
};
