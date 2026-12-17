-- Somador MLG / Bot WhatsApp integration.
-- Keeps credentials hashed, blocks client access, and posts loan debits/credits atomically.
create table if not exists public.somador_bot_integrations (
  id uuid primary key default pg_catalog.gen_random_uuid(),
  integration_key text not null unique,
  token_hash text not null unique check (token_hash ~ '^[0-9a-f]{64}$'),
  is_active boolean not null default true,
  created_at timestamptz not null default now(),
  last_used_at timestamptz
);

create table if not exists public.somador_bot_market_events (
  id uuid primary key default pg_catalog.gen_random_uuid(),
  source_event_id text not null unique check (source_event_id ~ '^[0-9a-f]{64}$'),
  integration_id uuid not null references public.somador_bot_integrations(id),
  proposal_group text not null,
  proposal_message_id text not null,
  confirmation_message_id text not null,
  proposal_sender_jid text not null,
  confirmer_jid text not null,
  player_name text not null,
  origin_club_key text not null references public.somador_clubs(club_key),
  destination_club_key text not null references public.somador_clubs(club_key),
  amount_eur numeric(20,2) not null check (amount_eur > 0),
  amount_millions numeric(20,2) not null check (amount_millions > 0),
  origin_negotiation_id uuid references public.somador_negotiations(id),
  destination_negotiation_id uuid references public.somador_negotiations(id),
  created_at timestamptz not null default now(),
  metadata jsonb not null default '{}'::jsonb,
  constraint somador_bot_market_distinct_clubs check (origin_club_key <> destination_club_key),
  constraint somador_bot_market_distinct_participants check (proposal_sender_jid <> confirmer_jid)
);

alter table public.somador_bot_integrations enable row level security;
alter table public.somador_bot_market_events enable row level security;
revoke all on public.somador_bot_integrations from public, anon, authenticated;
revoke all on public.somador_bot_market_events from public, anon, authenticated;
grant all on public.somador_bot_integrations to service_role;
grant all on public.somador_bot_market_events to service_role;

create or replace function public.somador_bot_record_loan(
  p_integration_id uuid,
  p_source_event_id text,
  p_proposal_group text,
  p_proposal_message_id text,
  p_confirmation_message_id text,
  p_proposal_sender_jid text,
  p_confirmer_jid text,
  p_player_name text,
  p_origin_club_key text,
  p_destination_club_key text,
  p_amount_eur numeric
) returns jsonb
language plpgsql
security invoker
set search_path = ''
as $function$
declare
  v_event_id uuid;
  v_existing public.somador_bot_market_events%rowtype;
  v_origin_name text;
  v_destination_name text;
  v_origin_limits jsonb;
  v_destination_limits jsonb;
  v_modes jsonb;
  v_origin_limit integer;
  v_destination_limit integer;
  v_origin_count integer;
  v_destination_count integer;
  v_amount_m numeric(20,2);
  v_description text;
  v_origin_negotiation_id uuid;
  v_destination_negotiation_id uuid;
begin
  if not exists (
    select 1 from public.somador_bot_integrations i
    where i.id = p_integration_id and i.is_active = true
  ) then
    raise exception 'Integração do Bot MLG não autorizada.';
  end if;

  if p_source_event_id is null or p_source_event_id !~ '^[0-9a-f]{64}$'
     or nullif(trim(p_proposal_group), '') is null
     or nullif(trim(p_proposal_message_id), '') is null
     or nullif(trim(p_confirmation_message_id), '') is null
     or nullif(trim(p_proposal_sender_jid), '') is null
     or nullif(trim(p_confirmer_jid), '') is null
     or p_proposal_sender_jid = p_confirmer_jid
     or nullif(trim(p_player_name), '') is null
     or length(trim(p_player_name)) > 100
     or p_origin_club_key = p_destination_club_key
     or p_amount_eur is null
     or p_amount_eur <= 0
     or p_amount_eur > 1000000000000 then
    raise exception 'Dados do empréstimo inválidos.';
  end if;

  v_amount_m := round(p_amount_eur / 1000000.0, 2);
  if v_amount_m <= 0 then
    raise exception 'O valor precisa ser maior que zero.';
  end if;

  insert into public.somador_bot_market_events (
    source_event_id, integration_id, proposal_group, proposal_message_id,
    confirmation_message_id, proposal_sender_jid, confirmer_jid, player_name,
    origin_club_key, destination_club_key, amount_eur, amount_millions
  ) values (
    p_source_event_id, p_integration_id, trim(p_proposal_group), trim(p_proposal_message_id),
    trim(p_confirmation_message_id), trim(p_proposal_sender_jid), trim(p_confirmer_jid),
    trim(p_player_name), p_origin_club_key, p_destination_club_key, p_amount_eur, v_amount_m
  )
  on conflict (source_event_id) do nothing
  returning id into v_event_id;

  if v_event_id is null then
    select * into v_existing
    from public.somador_bot_market_events
    where source_event_id = p_source_event_id
    for update;

    if v_existing.player_name is distinct from trim(p_player_name)
       or v_existing.origin_club_key is distinct from p_origin_club_key
       or v_existing.destination_club_key is distinct from p_destination_club_key
       or v_existing.amount_eur is distinct from p_amount_eur
       or v_existing.proposal_message_id is distinct from trim(p_proposal_message_id)
       or v_existing.confirmation_message_id is distinct from trim(p_confirmation_message_id)
       or v_existing.proposal_sender_jid is distinct from trim(p_proposal_sender_jid)
       or v_existing.confirmer_jid is distinct from trim(p_confirmer_jid) then
      raise exception 'Este protocolo já foi utilizado com dados diferentes.';
    end if;

    return jsonb_build_object(
      'success', true,
      'duplicate', true,
      'event_id', v_existing.id,
      'origin_negotiation_id', v_existing.origin_negotiation_id,
      'destination_negotiation_id', v_existing.destination_negotiation_id
    );
  end if;

  perform 1
  from public.somador_clubs c
  where c.club_key in (p_origin_club_key, p_destination_club_key)
  order by c.club_key
  for update;

  select c.name, c.limits into v_origin_name, v_origin_limits
  from public.somador_clubs c
  where c.club_key = p_origin_club_key and c.is_active = true;
  if not found then raise exception 'Clube de origem não encontrado ou inativo.'; end if;

  select c.name, c.limits into v_destination_name, v_destination_limits
  from public.somador_clubs c
  where c.club_key = p_destination_club_key and c.is_active = true;
  if not found then raise exception 'Clube de destino não encontrado ou inativo.'; end if;

  select s.modes into v_modes
  from public.somador_settings s
  where s.id = 1;
  if not coalesce((v_modes ->> 'emprestimo_saida')::boolean, false)
     or not coalesce((v_modes ->> 'emprestimo_entrada')::boolean, false) then
    raise exception 'Empréstimos estão desativados no Somador.';
  end if;

  v_origin_limit := coalesce((v_origin_limits ->> 'emprestimo_saida')::integer, 0);
  v_destination_limit := coalesce((v_destination_limits ->> 'emprestimo_entrada')::integer, 0);

  select count(*)::integer into v_origin_count
  from public.somador_negotiations n
  where n.club_key = p_origin_club_key
    and n.type in ('emprestimo_saida','emprestimo')
    and n.is_active = true;

  select count(*)::integer into v_destination_count
  from public.somador_negotiations n
  where n.club_key = p_destination_club_key
    and n.type = 'emprestimo_entrada'
    and n.is_active = true;

  if v_origin_count >= v_origin_limit then
    raise exception 'Limite de empréstimos de saída atingido para o clube de origem (%/%).', v_origin_count, v_origin_limit;
  end if;
  if v_destination_count >= v_destination_limit then
    raise exception 'Limite de empréstimos de entrada atingido para o clube de destino (%/%).', v_destination_count, v_destination_limit;
  end if;

  v_description := left(
    'Empréstimo — ' || trim(p_player_name)
    || ' | De: ' || v_origin_name
    || ' | Para: ' || v_destination_name
    || ' | Protocolo: ' || left(p_source_event_id, 12)
    || ' | Proposto por: ' || left(trim(p_proposal_sender_jid), 120)
    || ' | Confirmado por: ' || left(trim(p_confirmer_jid), 120),
    500
  );

  insert into public.somador_negotiations (
    id, club_key, type, description, value, created_by, is_active
  ) values (
    pg_catalog.gen_random_uuid(), p_origin_club_key, 'emprestimo_saida',
    v_description, v_amount_m, null, true
  ) returning id into v_origin_negotiation_id;

  insert into public.somador_negotiations (
    id, club_key, type, description, value, created_by, is_active
  ) values (
    pg_catalog.gen_random_uuid(), p_destination_club_key, 'emprestimo_entrada',
    v_description, -v_amount_m, null, true
  ) returning id into v_destination_negotiation_id;

  update public.somador_bot_market_events
  set origin_negotiation_id = v_origin_negotiation_id,
      destination_negotiation_id = v_destination_negotiation_id,
      metadata = jsonb_build_object(
        'proposal_sender_jid', trim(p_proposal_sender_jid),
        'confirmer_jid', trim(p_confirmer_jid),
        'proposal_message_id', trim(p_proposal_message_id),
        'confirmation_message_id', trim(p_confirmation_message_id)
      )
  where id = v_event_id;

  update public.somador_bot_integrations
  set last_used_at = now()
  where id = p_integration_id;

  return jsonb_build_object(
    'success', true,
    'duplicate', false,
    'event_id', v_event_id,
    'origin_negotiation_id', v_origin_negotiation_id,
    'destination_negotiation_id', v_destination_negotiation_id,
    'origin_club', v_origin_name,
    'destination_club', v_destination_name,
    'amount_millions', v_amount_m
  );
end;
$function$;

revoke all on function public.somador_bot_record_loan(uuid,text,text,text,text,text,text,text,text,text,numeric) from public, anon, authenticated;
grant execute on function public.somador_bot_record_loan(uuid,text,text,text,text,text,text,text,text,text,numeric) to service_role;
