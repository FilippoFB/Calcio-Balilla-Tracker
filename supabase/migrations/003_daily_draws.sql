create table if not exists public.daily_draws (
  draw_date date primary key,
  teams jsonb not null,
  reserve text,
  expires_at timestamptz not null,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);

alter table public.daily_draws
  alter column teams set not null,
  alter column teams set default '[]'::jsonb;

alter table public.daily_draws enable row level security;

drop policy if exists "Public read daily draws" on public.daily_draws;
drop policy if exists "Public insert daily draws" on public.daily_draws;
drop policy if exists "Public update daily draws" on public.daily_draws;

create policy "Public read daily draws"
on public.daily_draws for select to anon, authenticated using (true);

create policy "Public insert daily draws"
on public.daily_draws for insert to anon, authenticated with check (true);

create policy "Public update daily draws"
on public.daily_draws for update to anon, authenticated
using (true) with check (true);

grant select, insert, update
on public.daily_draws
to anon, authenticated;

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
  ) then
    raise exception 'Mercato non valido.';
  end if;

  if p_market_type <> 'team_result'
    and nullif(trim(p_target_player), '') is null then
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
    nullif(trim(p_target_player), ''),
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
  p_match_id uuid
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
      and (
        target_player in (
          v_match.rosso_att,
          v_match.rosso_dif,
          v_match.blu_att,
          v_match.blu_dif
        )
        or (
          market_type = 'team_result'
          and (
            jsonb_array_length(
              coalesce(market_data->'team_players', '[]'::jsonb)
            ) = 0
            or exists (
              select 1
              from jsonb_array_elements_text(
                coalesce(market_data->'team_players', '[]'::jsonb)
              ) player
              where player.value in (
                v_match.rosso_att,
                v_match.rosso_dif,
                v_match.blu_att,
                v_match.blu_dif
              )
            )
          )
        )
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
        and (
          v_bet.market_data->'red_team_players' is null
          or exists (
            select 1
            from jsonb_array_elements_text(
              v_bet.market_data->'red_team_players'
            ) player
            where player.value in (v_match.rosso_att, v_match.rosso_dif)
          )
        )
        and (
          v_bet.market_data->'blue_team_players' is null
          or exists (
            select 1
            from jsonb_array_elements_text(
              v_bet.market_data->'blue_team_players'
            ) player
            where player.value in (v_match.blu_att, v_match.blu_dif)
          )
        )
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
      if jsonb_array_length(
        coalesce(v_bet.market_data->'team_players', '[]'::jsonb)
      ) > 0 then
        if jsonb_array_length(
          coalesce(v_bet.market_data->'team_players', '[]'::jsonb)
        ) = 2
        and not exists (
          select 1
          from jsonb_array_elements_text(
            coalesce(v_bet.market_data->'team_players', '[]'::jsonb)
          ) player
          where player.value not in (v_match.rosso_att, v_match.rosso_dif)
        ) then
          v_team_won := v_match.gol_rosso > v_match.gol_blu;
        elsif jsonb_array_length(
          coalesce(v_bet.market_data->'team_players', '[]'::jsonb)
        ) = 2
        and not exists (
          select 1
          from jsonb_array_elements_text(
            coalesce(v_bet.market_data->'team_players', '[]'::jsonb)
          ) player
          where player.value not in (v_match.blu_att, v_match.blu_dif)
        ) then
          v_team_won := v_match.gol_blu > v_match.gol_rosso;
        else
          v_team_won := false;
        end if;
      elsif v_bet.market_data->>'team' = 'red' then
        v_team_won := v_match.gol_rosso > v_match.gol_blu;
      else
        v_team_won := v_match.gol_blu > v_match.gol_rosso;
      end if;

      v_prediction_won := (
        (v_bet.prediction = 'win' and v_team_won)
        or
        (v_bet.prediction = 'loss' and not v_team_won)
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

grant execute on function public.owl_place_bet(
  text, text, text, integer, text, jsonb, numeric
)
to anon, authenticated;

grant execute on function public.owl_settle_bets(uuid)
to anon, authenticated;

notify pgrst, 'reload schema';
