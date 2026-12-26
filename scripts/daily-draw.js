const DAILY_DRAW_TABLE = 'daily_draws';
let currentDailyDraw = null;
let dailyDrawLoaded = false;
let dailyDrawLoadedDate = '';

function getLocalDateKey(date = new Date()) {
  const year = date.getFullYear();
  const month = String(date.getMonth() + 1).padStart(2, '0');
  const day = String(date.getDate()).padStart(2, '0');
  return `${year}-${month}-${day}`;
}

function getLocalDayEnd(date = new Date()) {
  const end = new Date(date);
  end.setHours(23, 59, 59, 999);
  return end.toISOString();
}

async function saveDailyDraw(teams, reserve) {
  if (!Array.isArray(teams) || teams.length < 2) {
    throw new Error('Servono almeno due squadre da salvare.');
  }

  const now = new Date();
  const row = {
    draw_date: getLocalDateKey(now),
    teams,
    reserve: reserve || null,
    expires_at: getLocalDayEnd(now),
    updated_at: now.toISOString()
  };

  const { data, error } = await window.supabaseClient
    .from(DAILY_DRAW_TABLE)
    .upsert(row, { onConflict: 'draw_date' })
    .select()
    .single();

  if (error) throw error;
  currentDailyDraw = data;
  dailyDrawLoaded = true;
  dailyDrawLoadedDate = getLocalDateKey(now);
  window.dispatchEvent(new CustomEvent('dailyDrawChanged', {
    detail: { draw: data }
  }));
  return data;
}

async function loadDailyDraw() {
  const now = new Date();
  const dateKey = getLocalDateKey(now);
  if (dailyDrawLoaded && dailyDrawLoadedDate === dateKey) {
    return currentDailyDraw;
  }

  const { data, error } = await window.supabaseClient
    .from(DAILY_DRAW_TABLE)
    .select('*')
    .eq('draw_date', dateKey)
    .gt('expires_at', now.toISOString())
    .maybeSingle();

  if (error) throw error;
  if (data) {
    currentDailyDraw = data;
  } else {
    const { data: latestData, error: latestError } = await window.supabaseClient
      .from(DAILY_DRAW_TABLE)
      .select('*')
      .order('draw_date', { ascending: false })
      .limit(1)
      .maybeSingle();

    if (latestError) throw latestError;
    currentDailyDraw = latestData;
  }
  dailyDrawLoaded = true;
  dailyDrawLoadedDate = dateKey;
  return data;
}

function getDailyDraw() {
  return loadDailyDraw();
}

async function getPreviousDailyDraw() {
  const previousDate = new Date();
  previousDate.setDate(previousDate.getDate() - 1);
  const dateKey = getLocalDateKey(previousDate);

  const { data, error } = await window.supabaseClient
    .from(DAILY_DRAW_TABLE)
    .select('*')
    .eq('draw_date', dateKey)
    .maybeSingle();

  if (error) throw error;
  return data;
}

function renderMatchDailyDraw(draw) {
  const select = document.getElementById('match-daily-team');
  const status = document.getElementById('match-daily-status');
  const button = document.getElementById('apply-daily-team-btn');
  if (!select || !status || !button) return;

  if (!draw || !Array.isArray(draw.teams) || !draw.teams.length) {
    select.innerHTML = '<option value="">Nessuna estrazione salvata</option>';
    select.disabled = true;
    button.disabled = true;
    status.textContent = 'Nessuna estrazione salvata per oggi.';
    return;
  }

  select.disabled = false;
  button.disabled = false;
  select.innerHTML = draw.teams.map(team =>
    `<option value="${escapeDailyDrawHtml(team.id)}">` +
    `${escapeDailyDrawHtml(team.title)}</option>`
  ).join('');

  const reserveText = draw.reserve
    ? ` · Riserva: ${draw.reserve}`
    : '';
  status.textContent =
    `Estrazione disponibile (${formatDailyDrawDate(draw.draw_date)})${reserveText}`;
  renderMatchDailyPreview();
}

function renderMatchDailyPreview() {
  const select = document.getElementById('match-daily-team');
  const preview = document.getElementById('match-daily-preview');
  if (!select || !preview) return;

  const teams = currentDailyDraw ? currentDailyDraw.teams : [];
  const team = teams.find(item => item.id === select.value);
  if (!team) {
    preview.innerHTML = '';
    return;
  }

  preview.innerHTML = `
    <strong>${escapeDailyDrawHtml(team.title)}</strong>
    <span>Attaccante: ${escapeDailyDrawHtml(team.att)}</span>
    <span>Difensore: ${escapeDailyDrawHtml(team.dif)}</span>
  `;
}

function renderTeamsDailyDraw(draw) {
  const status = document.getElementById('teams-daily-status');
  const preview = document.getElementById('teams-daily-preview');
  if (!status || !preview) return;

  if (!draw || !Array.isArray(draw.teams) || !draw.teams.length) {
    status.textContent = 'Nessuna estrazione salvata per oggi.';
    status.className = 'teams-daily-status teams-daily-status-empty';
    preview.innerHTML = '';
    return;
  }

  const isToday = draw.draw_date === getLocalDateKey();
  status.textContent = isToday
    ? `Estrazione salvata per oggi: ${draw.teams.length} squadre disponibili.`
    : `Ultima estrazione salvata (${formatDailyDrawDate(draw.draw_date)}): ` +
      `${draw.teams.length} squadre disponibili.`;
  status.className = 'teams-daily-status teams-daily-status-ready';

  preview.innerHTML = draw.teams.map(team => `
    <article class="teams-daily-team">
      <strong>${escapeDailyDrawHtml(team.title)}</strong>
      <span>Attaccante: ${escapeDailyDrawHtml(team.att)}</span>
      <span>Difensore: ${escapeDailyDrawHtml(team.dif)}</span>
    </article>
  `).join('') + (
    draw.reserve
      ? `<article class="teams-daily-team teams-daily-reserve">
          <strong>Giocatore di riserva</strong>
          <span>${escapeDailyDrawHtml(draw.reserve)}</span>
        </article>`
      : ''
  );
}

function formatDailyDrawDate(dateKey) {
  if (!dateKey) return 'data sconosciuta';
  const date = new Date(`${dateKey}T12:00:00`);
  return date.toLocaleDateString('it-IT', {
    day: '2-digit',
    month: '2-digit',
    year: 'numeric'
  });
}

function escapeDailyDrawHtml(value) {
  return String(value).replace(/[&<>"']/g, character => ({
    '&': '&amp;',
    '<': '&lt;',
    '>': '&gt;',
    '"': '&quot;',
    "'": '&#39;'
  })[character]);
}

function applyDailyDrawTeam() {
  const select = document.getElementById('match-daily-team');
  const color = document.getElementById('match-daily-color').value;
  const teams = currentDailyDraw ? currentDailyDraw.teams : [];
  const team = teams.find(item => item.id === select.value);
  if (!team) {
    alert('Seleziona una squadra estratta.');
    return;
  }

  const prefix = color === 'red' ? 'rosso' : 'blu';
  const att = document.getElementById(`${prefix}_att`);
  const dif = document.getElementById(`${prefix}_dif`);
  if (att) att.value = team.att;
  if (dif) dif.value = team.dif;
}

async function setupMatchDailyDraw() {
  const button = document.getElementById('apply-daily-team-btn');
  if (button) button.addEventListener('click', applyDailyDrawTeam);

  const select = document.getElementById('match-daily-team');
  if (select) select.addEventListener('change', renderMatchDailyPreview);

  try {
    const draw = await loadDailyDraw();
    renderMatchDailyDraw(draw);
    renderTeamsDailyDraw(draw);
  } catch (error) {
    console.error(error);
    const status = document.getElementById('match-daily-status');
    if (status) status.textContent = 'Errore caricamento estrazione del giorno.';
  }

  window.addEventListener('dailyDrawChanged', event => {
    renderMatchDailyDraw(event.detail.draw);
    renderTeamsDailyDraw(event.detail.draw);
  });
}

window.saveDailyDraw = saveDailyDraw;
window.getDailyDraw = getDailyDraw;
window.getPreviousDailyDraw = getPreviousDailyDraw;

document.addEventListener('DOMContentLoaded', setupMatchDailyDraw);
