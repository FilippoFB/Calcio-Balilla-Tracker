create table if not exists public.owl_profiles (
  player_name text primary key,
  balance integer not null default 5000 check (balance >= 0),
  elo_spent integer not null default 0 check (elo_spent >= 0),
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);

create table if not exists public.owl_bets (
  id uuid primary key default gen_random_uuid(),
  bettor_name text not null,
  target_player text,
  prediction text not null,
  stake integer not null check (stake > 0),
  status text not null default 'pending'
    check (status in ('pending', 'won', 'lost')),
  match_id uuid references public.matches(id),
  created_at timestamptz not null default now(),
  settled_at timestamptz
);

create table if not exists public.owl_transactions (
  id uuid primary key default gen_random_uuid(),
  player_name text not null,
  kind text not null check (kind in (
    'initial_grant',
    'bet_stake',
    'bet_payout',
    'elo_exchange'
  )),
  amount integer not null,
  balance_after integer not null,
  reference_id uuid,
  metadata jsonb not null default '{}'::jsonb,
  created_at timestamptz not null default now()
);

create table if not exists public.owl_settings (
  id uuid primary key default gen_random_uuid(),
  key text not null unique,
  value integer not null check (value > 0),
  updated_at timestamptz not null default now()
);

alter table public.owl_bets
  add column if not exists market_type text default 'player_result',
  add column if not exists market_data jsonb default '{}'::jsonb,
  add column if not exists odds numeric default 2;

alter table public.owl_bets
  alter column target_player drop not null,
  alter column market_type set default 'player_result',
  alter column market_data set default '{}'::jsonb,
  alter column odds set default 2;

update public.owl_bets
set
  market_type = coalesce(market_type, 'player_result'),
  market_data = coalesce(market_data, '{}'::jsonb),
  odds = coalesce(odds, 2);

alter table public.owl_bets
  alter column market_type set not null,
  alter column market_data set not null,
  alter column odds set not null;

alter table public.owl_bets
  drop constraint if exists owl_bets_market_type_check,
  drop constraint if exists owl_bets_odds_check;

alter table public.owl_bets
  add constraint owl_bets_market_type_check
    check (market_type in (
      'player_result',
      'exact_score',
      'total_goals',
      'team_result',
      'multiple',
      'elo_change',
      'role'
    )),
  add constraint owl_bets_odds_check
    check (odds >= 1.2 and odds <= 10);

insert into public.owl_settings (key, value)
values ('elo_per_gufo', 25)
on conflict (key) do nothing;

alter table public.owl_profiles enable row level security;
alter table public.owl_bets enable row level security;
alter table public.owl_transactions enable row level security;
alter table public.owl_settings enable row level security;

drop policy if exists "Public read Owl profiles" on public.owl_profiles;
drop policy if exists "Public insert Owl profiles" on public.owl_profiles;
drop policy if exists "Public update Owl profiles" on public.owl_profiles;
drop policy if exists "Public read Owl bets" on public.owl_bets;
drop policy if exists "Public insert Owl bets" on public.owl_bets;
drop policy if exists "Public update Owl bets" on public.owl_bets;
drop policy if exists "Public read Owl transactions" on public.owl_transactions;
drop policy if exists "Public insert Owl transactions" on public.owl_transactions;
drop policy if exists "Public read Owl settings" on public.owl_settings;
drop policy if exists "Public update Owl settings" on public.owl_settings;

create policy "Public read Owl profiles"
on public.owl_profiles for select to anon, authenticated using (true);

create policy "Public insert Owl profiles"
on public.owl_profiles for insert to anon, authenticated with check (true);

create policy "Public update Owl profiles"
on public.owl_profiles for update to anon, authenticated
using (true) with check (true);

create policy "Public read Owl bets"
on public.owl_bets for select to anon, authenticated using (true);

create policy "Public insert Owl bets"
on public.owl_bets for insert to anon, authenticated with check (true);

create policy "Public update Owl bets"
on public.owl_bets for update to anon, authenticated
using (true) with check (true);

create policy "Public read Owl transactions"
on public.owl_transactions for select to anon, authenticated using (true);

create policy "Public insert Owl transactions"
on public.owl_transactions for insert to anon, authenticated with check (true);

create policy "Public read Owl settings"
on public.owl_settings for select to anon, authenticated using (true);

create policy "Public update Owl settings"
on public.owl_settings for update to anon, authenticated
using (true) with check (true);

grant select, insert, update
on public.owl_profiles, public.owl_bets, public.owl_transactions, public.owl_settings
to anon, authenticated;

drop function if exists public.owl_place_bet(text, text, text, integer);
drop function if exists public.owl_settle_bets(uuid);
drop function if exists public.owl_settle_bets(uuid, jsonb);

create or replace function public.owl_get_or_create_profile(
  p_player_name text
)
returns table (balance integer, elo_spent integer)
language plpgsql
security definer
set search_path = public
as $$
declare
  v_inserted integer;
begin
  if nullif(trim(p_player_name), '') is null then
    raise exception 'Il nome giocatore è obbligatorio.';
  end if;

  insert into public.owl_profiles (player_name, balance)
  values (p_player_name, 5000)
  on conflict (player_name) do nothing;

  get diagnostics v_inserted = row_count;

  if v_inserted = 1 then
    insert into public.owl_transactions (
      player_name,
      kind,
      amount,
      balance_after,
      metadata
    )
    values (
      p_player_name,
      'initial_grant',
      5000,
      5000,
      '{}'::jsonb
    );
  end if;

  return query
  select p.balance, p.elo_spent
  from public.owl_profiles p
  where p.player_name = p_player_name;
end;
$$;

create or replace function public.owl_place_bet(
  p_player_name text,
  p_target_player text,
  p_prediction text,
  p_stake integer,
  p_market_type text,
  p_market_data jsonb,
  p_odds numeric
)
returns uuid
language plpgsql
security definer
set search_path = public
as $$
declare
  v_profile public.owl_profiles%rowtype;
  v_bet_id uuid;
begin
  if p_stake is null or p_stake <= 0 then
    raise exception 'La puntata deve essere maggiore di zero.';
  end if;

  if p_odds is null or p_odds < 1.2 or p_odds > 10 then
    raise exception 'Quota non valida.';
  end if;

  if p_market_type not in (
    'player_result',
    'exact_score',
    'total_goals',
    'team_result',
    'multiple',
    'elo_change',
    'role'
  ) then
    raise exception 'Mercato non valido.';
  end if;

  if nullif(trim(p_target_player), '') is null then
    raise exception 'Il giocatore bersaglio è obbligatorio.';
  end if;

  perform public.owl_get_or_create_profile(p_player_name);

  select *
  into v_profile
  from public.owl_profiles
  where player_name = p_player_name
  for update;

  if v_profile.balance < p_stake then
    raise exception 'Gufi insufficienti.';
  end if;

  update public.owl_profiles
  set balance = balance - p_stake,
      updated_at = now()
  where player_name = p_player_name;

  insert into public.owl_bets (
    bettor_name,
    target_player,
    prediction,
    stake,
    market_type,
    market_data,
    odds
  )
  values (
    p_player_name,
    p_target_player,
    p_prediction,
    p_stake,
    p_market_type,
    coalesce(p_market_data, '{}'::jsonb),
    p_odds
  )
  returning id into v_bet_id;

  insert into public.owl_transactions (
    player_name,
    kind,
    amount,
    balance_after,
    reference_id,
    metadata
  )
  values (
    p_player_name,
    'bet_stake',
    -p_stake,
    v_profile.balance - p_stake,
    v_bet_id,
    jsonb_build_object(
      'target_player', p_target_player,
      'prediction', p_prediction,
      'market_type', p_market_type,
      'odds', p_odds
    )
  );

  return v_bet_id;
end;
$$;

create or replace function public.owl_settle_bets(
  p_match_id uuid,
  p_elo_changes jsonb default '{}'::jsonb
)
returns integer
language plpgsql
security definer
set search_path = public
as $$
declare
  v_match public.matches%rowtype;
  v_bet public.owl_bets%rowtype;
  v_target_won boolean;
  v_team_won boolean;
  v_prediction_won boolean;
  v_settled integer := 0;
  v_payout integer;
  v_total_goals integer;
  v_elo_change numeric;
begin
  select *
  into v_match
  from public.matches
  where id = p_match_id;

  if not found then
    raise exception 'Partita non trovata.';
  end if;

  for v_bet in
    select *
    from public.owl_bets
    where status = 'pending'
      and target_player in (
          v_match.rosso_att,
          v_match.rosso_dif,
          v_match.blu_att,
          v_match.blu_dif
        )
    for update
  loop
    v_prediction_won := false;

    if v_bet.market_type = 'player_result' then
      if v_bet.target_player in (v_match.rosso_att, v_match.rosso_dif) then
        v_target_won := v_match.gol_rosso > v_match.gol_blu;
      else
        v_target_won := v_match.gol_blu > v_match.gol_rosso;
      end if;

      v_prediction_won := (
        (v_bet.prediction = 'win' and v_target_won)
        or
        (v_bet.prediction = 'loss' and not v_target_won)
      );

    elsif v_bet.market_type = 'exact_score' then
      v_prediction_won := (
        v_match.gol_rosso = (v_bet.market_data->>'red_score')::integer
        and v_match.gol_blu = (v_bet.market_data->>'blue_score')::integer
      );

    elsif v_bet.market_type = 'total_goals' then
      v_total_goals := v_match.gol_rosso + v_match.gol_blu;
      v_prediction_won := (
        (v_bet.market_data->>'direction' = 'over'
          and v_total_goals > (v_bet.market_data->>'threshold')::integer)
        or
        (v_bet.market_data->>'direction' = 'under'
          and v_total_goals < (v_bet.market_data->>'threshold')::integer)
      );

    elsif v_bet.market_type = 'team_result' then
      if v_bet.market_data->>'team' = 'red' then
        v_team_won := v_match.gol_rosso > v_match.gol_blu;
      else
        v_team_won := v_match.gol_blu > v_match.gol_rosso;
      end if;

      v_prediction_won := (
        (v_bet.prediction = 'win' and v_team_won)
        or
        (v_bet.prediction = 'loss' and not v_team_won)
      );

    elsif v_bet.market_type = 'multiple' then
      if v_bet.target_player in (v_match.rosso_att, v_match.rosso_dif) then
        v_target_won := v_match.gol_rosso > v_match.gol_blu;
      else
        v_target_won := v_match.gol_blu > v_match.gol_rosso;
      end if;

      if v_bet.market_data->>'team' = 'red' then
        v_team_won := v_match.gol_rosso > v_match.gol_blu;
      else
        v_team_won := v_match.gol_blu > v_match.gol_rosso;
      end if;

      v_prediction_won := (
        (
          (v_bet.market_data->>'player_prediction' = 'win' and v_target_won)
          or
          (v_bet.market_data->>'player_prediction' = 'loss'
            and not v_target_won)
        )
        and
        (
          (v_bet.market_data->>'team_prediction' = 'win' and v_team_won)
          or
          (v_bet.market_data->>'team_prediction' = 'loss'
            and not v_team_won)
        )
      );

    elsif v_bet.market_type = 'elo_change' then
      v_elo_change := coalesce(
        (p_elo_changes->>v_bet.target_player)::numeric,
        0
      );
      v_prediction_won := (
        (v_bet.market_data->>'direction' = 'gain'
          and v_elo_change >= (v_bet.market_data->>'threshold')::numeric)
        or
        (v_bet.market_data->>'direction' = 'loss'
          and v_elo_change <= -(v_bet.market_data->>'threshold')::numeric)
      );

    elsif v_bet.market_type = 'role' then
      v_prediction_won := (
        (
          v_bet.prediction = 'ATT'
          and v_bet.target_player in (v_match.rosso_att, v_match.blu_att)
        )
        or
        (
          v_bet.prediction = 'DIF'
          and v_bet.target_player in (v_match.rosso_dif, v_match.blu_dif)
        )
      );
    end if;

    update public.owl_bets
    set status = case when v_prediction_won then 'won' else 'lost' end,
        match_id = p_match_id,
        settled_at = now()
    where id = v_bet.id;

    if v_prediction_won then
      v_payout := round(v_bet.stake * v_bet.odds);

      update public.owl_profiles
      set balance = balance + v_payout,
          updated_at = now()
      where player_name = v_bet.bettor_name;

      insert into public.owl_transactions (
        player_name,
        kind,
        amount,
        balance_after,
        reference_id,
        metadata
      )
      select
        v_bet.bettor_name,
        'bet_payout',
        v_payout,
        p.balance,
        v_bet.id,
        jsonb_build_object(
          'match_id', p_match_id,
          'odds', v_bet.odds
        )
      from public.owl_profiles p
      where p.player_name = v_bet.bettor_name;
    end if;

    v_settled := v_settled + 1;
  end loop;

  return v_settled;
end;
$$;

create or replace function public.owl_exchange_elo(
  p_player_name text,
  p_gufi integer,
  p_current_elo numeric
)
returns integer
language plpgsql
security definer
set search_path = public
as $$
declare
  v_profile public.owl_profiles%rowtype;
  v_price integer;
  v_cost integer;
begin
  if p_gufi is null or p_gufi <= 0 then
    raise exception 'La quantità di gufi deve essere maggiore di zero.';
  end if;

  perform public.owl_get_or_create_profile(p_player_name);

  select *
  into v_profile
  from public.owl_profiles
  where player_name = p_player_name
  for update;

  select value
  into v_price
  from public.owl_settings
  where key = 'elo_per_gufo';

  if v_price is null then
    raise exception 'Prezzo Elo non configurato.';
  end if;

  v_cost := p_gufi * v_price;

  if p_current_elo - v_profile.elo_spent < v_cost then
    raise exception 'Punti Elo insufficienti.';
  end if;

  update public.owl_profiles
  set balance = balance + p_gufi,
      elo_spent = elo_spent + v_cost,
      updated_at = now()
  where player_name = p_player_name;

  insert into public.owl_transactions (
    player_name,
    kind,
    amount,
    balance_after,
    reference_id,
    metadata
  )
  values (
    p_player_name,
    'elo_exchange',
    p_gufi,
    v_profile.balance + p_gufi,
    null,
    jsonb_build_object(
      'elo_cost', v_cost,
      'elo_per_gufo', v_price
    )
  );

  return v_profile.balance + p_gufi;
end;
$$;

grant execute on function public.owl_get_or_create_profile(text)
to anon, authenticated;

grant execute on function public.owl_place_bet(
  text, text, text, integer, text, jsonb, numeric
)
to anon, authenticated;

grant execute on function public.owl_settle_bets(uuid, jsonb)
to anon, authenticated;

grant execute on function public.owl_exchange_elo(text, integer, numeric)
to anon, authenticated;
