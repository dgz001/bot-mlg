import { createClient } from "https://esm.sh/@supabase/supabase-js@2.49.1";

const SUPABASE_URL = Deno.env.get("SUPABASE_URL")!;
const SERVICE_KEY = Deno.env.get("SUPABASE_SERVICE_ROLE_KEY")!;
const db = createClient(SUPABASE_URL, SERVICE_KEY, { auth: { persistSession: false, autoRefreshToken: false } });
const headers = {
  "Access-Control-Allow-Origin": "*",
  "Access-Control-Allow-Headers": "apikey, content-type, x-somador-bot-token",
  "Access-Control-Allow-Methods": "POST, OPTIONS",
  "Content-Type": "application/json; charset=utf-8",
};
const json = (value: unknown, status = 200) => new Response(JSON.stringify(value), { status, headers });
const clubAliases: Record<string, string> = {
  'atletico-de-madrid': 'atletico-madrid',
  'olympique-marseille': 'olympique-de-marseille',
};
const clubKey = (value: unknown) => {
  const normalized = clean(value, 100).normalize('NFD').replace(/[\\u0300-\\u036f]/g, '').toLowerCase().replace(/[^a-z0-9]+/g, '-').replace(/^-|-$/g, '');
  return clubAliases[normalized] ?? normalized;
};
const clean = (value: unknown, max = 300) => String(value ?? "").trim().slice(0, max);
const sha256 = async (value: string) => {
  const digest = new Uint8Array(await crypto.subtle.digest("SHA-256", new TextEncoder().encode(value)));
  return [...digest].map((byte) => byte.toString(16).padStart(2, "0")).join("");
};

Deno.serve(async (req: Request) => {
  if (req.method === "OPTIONS") return new Response("ok", { headers });
  if (req.method !== "POST") return json({ success: false, error: "Método não permitido." }, 405);

  let body: Record<string, unknown>;
  try { body = await req.json(); } catch { return json({ success: false, error: "JSON inválido." }, 400); }
  if (clean(body.action, 40) !== "record_loan") return json({ success: false, error: "Ação não permitida." }, 400);

  const token = req.headers.get("x-somador-bot-token") ?? "";
  if (token.length < 32 || token.length > 256) return json({ success: false, error: "Integração não autorizada." }, 401);
  const tokenHash = await sha256(token);
  const { data: integration, error: integrationError } = await db
    .from("somador_bot_integrations")
    .select("id")
    .eq("token_hash", tokenHash)
    .eq("is_active", true)
    .maybeSingle();
  if (integrationError || !integration) return json({ success: false, error: "Integração não autorizada." }, 401);

  const sourceEventId = clean(body.source_event_id, 64);
  const proposalGroup = clean(body.proposal_group, 120);
  const proposalMessageId = clean(body.proposal_message_id, 300);
  const confirmationMessageId = clean(body.confirmation_message_id, 300);
  const proposalSender = clean(body.proposal_sender_jid, 140);
  const confirmer = clean(body.confirmer_jid, 140);
  const playerName = clean(body.player_name, 100);
  const originClub = clean(body.origin_club, 100).normalize("NFD").replace(/[\u0300-\u036f]/g, "").toLowerCase().replace(/[^a-z0-9]+/g, "-").replace(/^-|-$/g, "");
  const destinationClub = clean(body.destination_club, 100).normalize("NFD").replace(/[\u0300-\u036f]/g, "").toLowerCase().replace(/[^a-z0-9]+/g, "-").replace(/^-|-$/g, "");
  const amount = String(body.amount_eur ?? "");
  if (!/^[0-9a-f]{64}$/.test(sourceEventId) || !proposalGroup || !proposalMessageId ||
      !confirmationMessageId || !proposalSender || !confirmer || proposalSender === confirmer ||
      !playerName || originClub === destinationClub || !/^[0-9]+(?:\.[0-9]{1,2})?$/.test(amount) ||
      !(Number(amount) > 0)) {
    return json({ success: false, error: "Dados da proposta incompletos ou inválidos." }, 400);
  }

  const { data, error } = await db.rpc("somador_bot_record_loan", {
    p_integration_id: integration.id,
    p_source_event_id: sourceEventId,
    p_proposal_group: proposalGroup,
    p_proposal_message_id: proposalMessageId,
    p_confirmation_message_id: confirmationMessageId,
    p_proposal_sender_jid: proposalSender,
    p_confirmer_jid: confirmer,
    p_player_name: playerName,
    p_origin_club_key: originClub,
    p_destination_club_key: destinationClub,
    p_amount_eur: amount,
  });
  if (error) return json({ success: false, error: error.message || "Somador não confirmou o lançamento." }, 409);
  return json(data);
});
