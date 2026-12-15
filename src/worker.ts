// The Resenha runtime owns the WhatsApp session, health server and control portal.
// Minicamp database operations are handled by the authenticated Supabase gateway.
if (process.env.MLG_RUNTIME_DISABLED === 'true') {
  console.log('RUNTIME_DISABLED');
} else {
  await import('./resenha-worker.ts');
}
