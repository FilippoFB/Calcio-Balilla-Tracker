const OWL_PLAYER_KEY = 'owlPlayer';
const OWL_INITIAL_BALANCE = 5000;

let owlCurrentPlayer = '';
let owlProfile = null;
let owlEloPerGufo = 25;
let owlRawElo = 1000;
let owlEloRatings = {};
let owlDailyDraw = null;

function escapeOwlHtml(value) {
  return String(value).replace(/[&<>"']/g, character => ({
    '&': '&amp;',
    '<': '&lt;',
    '>': '&gt;',
    '"': '&quot;',
    "'": '&#39;'
  })[character]);
}

function getOwlPlayers() {
  if (typeof window.getPlayers === 'function') return window.getPlayers();
  try {
    const stored = JSON.parse(localStorage.getItem('players') || '[]');
    return Array.isArray(stored) ? stored : [];
  } catch (error) {
    console.error('Errore lettura giocatori Owl club', error);
    return [];
  }
}

function renderOwlPlayerOptions() {
  const players = getOwlPlayers().slice().sort();
  const identitySelect = document.getElementById('owl-player-select');
  const storedPlayer = localStorage.getItem(OWL_PLAYER_KEY) || '';

  if (identitySelect) {
    const current = identitySelect.value || storedPlayer;
    identitySelect.innerHTML = '<option value="">Seleziona...</option>' +
      players.map(player =>
        `<option value="${escapeOwlHtml(player)}" ${current === player ? 'selected' : ''}>` +
        `${escapeOwlHtml(player)}</option>`
      ).join('');
  }

  const targetSelect = document.getElementById('owl-target-player');
  if (targetSelect) {
    const current = targetSelect.value;
    targetSelect.innerHTML = players.map(player =>
      `<option value="${escapeOwlHtml(player)}" ${current === player ? 'selected' : ''}>` +
      `${escapeOwlHtml(player)}</option>`
    ).join('');
  }
}

window.refreshOwlPlayers = renderOwlPlayerOptions;

function scoreOptions() {
  return Array.from({ length: 11 }, (_, score) =>
    `<option value="${score}">${score}</option>`
  ).join('');
}

function targetPlayerField() {
  const players = getOwlPlayers().slice().sort();
  return `
    <label>Giocatore della prossima partita
      <select id="owl-target-player" required>
        ${players.map(player =>
          `<option value="${escapeOwlHtml(player)}">${escapeOwlHtml(player)}</option>`
        ).join('')}
      </select>
    </label>
  `;
}

function manualTeamFields(prefix) {
  const players = getOwlPlayers().slice().sort();
  const options = players.map(player =>
    `<option value="${escapeOwlHtml(player)}">${escapeOwlHtml(player)}</option>`
  ).join('');

  return `
    <div id="${prefix}-manual-fields" class="owl-manual-team" hidden>
      <label>Attaccante
        <select id="${prefix}-manual-att" required>${options}</select>
      </label>
      <label>Difensore
        <select id="${prefix}-manual-dif" required>${options}</select>
      </label>
    </div>
  `;
}

function teamSelectionField(prefix, label) {
  const drawTeams = owlDailyDraw && Array.isArray(owlDailyDraw.teams)
    ? owlDailyDraw.teams
    : [];
  const manualPrefix = prefix === 'owl' ? 'owl-team' : prefix;

  return `
    <label>${label}
      <select id="${prefix}-team">
        <option value="manual:custom">Componi squadra manualmente</option>
        ${drawTeams.map((team, index) =>
          `<option value="draw:${index}">Estratta: ${escapeOwlHtml(team.title)}</option>`
        ).join('')}
      </select>
    </label>
    ${manualTeamFields(manualPrefix)}
    <div id="${prefix}-team-preview" class="daily-team-preview"
      aria-live="polite"></div>
  `;
}

async function getSelectedTeam(prefix) {
  const select = document.getElementById(`${prefix}-team`);
  if (!select) throw new Error('Selezione squadra non disponibile.');

  const draw = await window.getDailyDraw();
  const drawTeams = draw && Array.isArray(draw.teams) ? draw.teams : [];

  if (select.value.startsWith('draw:')) {
    const teamIndex = parseInt(select.value.split(':')[1], 10);
    const team = drawTeams[teamIndex];
    if (!team) throw new Error('Squadra estratta non disponibile.');
    return {
      title: team.title,
      att: team.att,
      dif: team.dif,
      players: [team.att, team.dif]
    };
  }

  const manualPrefix = prefix === 'owl' ? 'owl-team' : prefix;
  const att = document.getElementById(`${manualPrefix}-manual-att`).value;
  const dif = document.getElementById(`${manualPrefix}-manual-dif`).value;
  if (!att || !dif || att === dif) {
    throw new Error('Seleziona due giocatori diversi.');
  }

  return {
    title: 'Squadra composta manualmente',
    att,
    dif,
    players: [att, dif]
  };
}

function getTeamFromCurrentSelection(prefix) {
  const select = document.getElementById(`${prefix}-team`);
  if (!select) return null;

  if (select.value.startsWith('draw:') && owlDailyDraw) {
    const teamIndex = parseInt(select.value.split(':')[1], 10);
    const team = owlDailyDraw.teams[teamIndex];
    if (team) return team;
  }

  if (select.value === 'manual:custom') {
    const manualPrefix = prefix === 'owl' ? 'owl-team' : prefix;
    const att = document.getElementById(`${manualPrefix}-manual-att`);
    const dif = document.getElementById(`${manualPrefix}-manual-dif`);
    if (att && dif && att.value && dif.value) {
      return { att: att.value, dif: dif.value };
    }
  }

  return null;
}

function updateManualTeamFields() {
  const pairs = [
    ['owl-team', 'owl-team-manual-fields'],
    ['owl-exact-red-team', 'owl-exact-red-manual-fields'],
    ['owl-exact-blue-team', 'owl-exact-blue-manual-fields'],
    ['owl-goals-team', 'owl-goals-manual-fields'],
  ];

  pairs.forEach(([selectId, fieldsId]) => {
    const select = document.getElementById(selectId);
    const fields = document.getElementById(fieldsId);
    if (select && fields) {
      const isCustom = select.value === 'manual:custom';
      fields.hidden = !isCustom;
      Array.from(fields.querySelectorAll('select')).forEach(input => {
        input.disabled = !isCustom;
      });
    }
  });
}

async function renderOwlMarketFields() {
  const container = document.getElementById('owl-market-fields');
  const marketType = document.getElementById('owl-market-type').value;
  if (!container) return;

  let fields = '';
  const draw = await window.getDailyDraw();
  owlDailyDraw = draw;

  if (marketType === 'player_result') {
    fields += targetPlayerField();
    fields += `
      <label>Previsione
        <select id="owl-player-prediction">
          <option value="win">Vincerà</option>
          <option value="loss">Perderà</option>
        </select>
      </label>
    `;
  } else if (marketType === 'exact_score') {
    fields += teamSelectionField('owl-exact-red', 'Squadra Rossa');
    fields += teamSelectionField('owl-exact-blue', 'Squadra Blu');
    fields += `
      <div class="owl-score-fields">
        <label>Gol Rosso
          <select id="owl-red-score">${scoreOptions()}</select>
        </label>
        <label>Gol Blu
          <select id="owl-blue-score">${scoreOptions()}</select>
        </label>
      </div>
    `;
  } else if (marketType === 'total_goals') {
    fields += teamSelectionField('owl-goals', 'Squadra della partita');
    fields += `
      <label>Numero gol
        <input type="number" id="owl-goal-threshold" min="0" max="20" value="7">
      </label>
      <label>Condizione
        <select id="owl-goal-direction">
          <option value="over">Più di</option>
          <option value="under">Meno di</option>
        </select>
      </label>
    `;
  } else if (marketType === 'team_result') {
    fields += teamSelectionField('owl', 'Squadra');
    fields += `
      <label>Previsione
        <select id="owl-team-prediction">
          <option value="win">Vincerà</option>
          <option value="loss">Perderà</option>
        </select>
      </label>
    `;
  }

  container.innerHTML = fields;
  updateManualTeamFields();
  renderOwlMarketExplanation(marketType);
  updateOwlOdds();
}

function renderOwlMarketExplanation(marketType) {
  const explanation = document.getElementById('owl-market-explanation');
  if (!explanation) return;

  const explanations = {
    player_result: {
      title: 'Vittoria o sconfitta del giocatore',
      text: 'Prevedi se il giocatore vincerà o perderà la prima partita successiva in cui partecipa.',
      example: 'Esempio: Marco “Vincerà”. La scommessa è vinta se la squadra di Marco vince.'
    },
    exact_score: {
      title: 'Risultato esatto',
      text: 'Seleziona una squadra estratta o composta manualmente e prevedi il punteggio della sua prossima partita.',
      example: 'Esempio: 5-3. La scommessa è vinta solo se il risultato finale è esattamente 5-3.'
    },
    total_goals: {
      title: 'Numero totale di gol',
      text: 'Seleziona una squadra e prevedi se il totale dei gol della sua prossima partita sarà maggiore o minore della soglia.',
      example: 'Esempio: “Più di 7” viene vinto con 8 gol complessivi o più.'
    },
    team_result: {
      title: 'Vittoria o sconfitta della squadra',
      text: 'Seleziona una squadra estratta o composta manualmente e prevedi se vincerà o perderà.',
      example: 'Esempio: “Squadra A vincerà”. La scommessa è vinta se la squadra A supera l’avversaria.'
    },
  };

  const detail = explanations[marketType];
  if (!detail) {
    explanation.innerHTML = '';
    return;
  }

  explanation.innerHTML = `
    <strong>${escapeOwlHtml(detail.title)}</strong>
    <span>${escapeOwlHtml(detail.text)}</span>
    <small>${escapeOwlHtml(detail.example)}</small>
  `;
}

async function getOwlSetting() {
  const snapshot = await window.db.collection('owl_settings').get();
  const setting = snapshot.docs
    .map(doc => doc.data())
    .find(item => item.key === 'elo_per_gufo');
  return setting ? setting.value : 25;
}

async function getOwlProfile(playerName) {
  const response = await window.db.rpc('owl_get_or_create_profile', {
    p_player_name: playerName
  });
  if (response.error) throw response.error;

  const profile = Array.isArray(response.data) ? response.data[0] : response.data;
  return profile || { balance: OWL_INITIAL_BALANCE, elo_spent: 0 };
}

async function getOwlEloRatings() {
  const snapshot = await window.db.collection('matches').get();
  const matches = snapshot.docs.map(doc => doc.data());
  if (typeof window.calculateEloRatings !== 'function') return {};
  return window.calculateEloRatings(matches).ratings;
}

function getAvailableElo() {
  return Math.max(0, owlRawElo - (owlProfile ? owlProfile.elo_spent : 0));
}

function clampOdds(value) {
  return Math.min(10, Math.max(1.2, value));
}

function eloPredictionOdds(elo, prediction) {
  const probability = 1 / (1 + 10 ** ((1000 - elo) / 400));
  const outcomeProbability = prediction === 'win'
    ? probability
    : 1 - probability;
  return clampOdds(1 / outcomeProbability);
}

function calculateOwlOdds() {
  const marketType = document.getElementById('owl-market-type').value;
  const target = document.getElementById('owl-target-player');
  const elo = target ? owlEloRatings[target.value] || 1000 : 1000;
  let odds = 2;

  if (marketType === 'player_result') {
    const prediction = document.getElementById('owl-player-prediction').value;
    odds = eloPredictionOdds(elo, prediction);
  } else if (marketType === 'exact_score') {
    const redTeam = getTeamFromCurrentSelection('owl-exact-red');
    const blueTeam = getTeamFromCurrentSelection('owl-exact-blue');
    const teamElo = redTeam && blueTeam
      ? (
        (owlEloRatings[redTeam.att] || 1000)
        + (owlEloRatings[redTeam.dif] || 1000)
        + (owlEloRatings[blueTeam.att] || 1000)
        + (owlEloRatings[blueTeam.dif] || 1000)
      ) / 4
      : 1000;
    odds = clampOdds(6.5 - (teamElo - 1000) / 400);
  } else if (marketType === 'total_goals') {
    const team = getTeamFromCurrentSelection('owl-goals');
    const teamElo = team
      ? ((owlEloRatings[team.att] || 1000)
        + (owlEloRatings[team.dif] || 1000)) / 2
      : 1000;
    odds = clampOdds(2.4 + Math.abs(teamElo - 1000) / 500);
  } else if (marketType === 'team_result') {
    const prediction = document.getElementById('owl-team-prediction').value;
    const teamSelection = document.getElementById('owl-team').value;
    let teamElo = 1000;
    if (teamSelection.startsWith('draw:') && owlDailyDraw) {
      const teamIndex = parseInt(teamSelection.split(':')[1], 10);
      const team = owlDailyDraw.teams[teamIndex];
      if (team) {
        teamElo = (
          (owlEloRatings[team.att] || 1000)
          + (owlEloRatings[team.dif] || 1000)
        ) / 2;
      }
    } else if (teamSelection === 'manual:custom') {
      const att = document.getElementById('owl-team-manual-att').value;
      const dif = document.getElementById('owl-team-manual-dif').value;
      teamElo = (
        (owlEloRatings[att] || 1000)
        + (owlEloRatings[dif] || 1000)
      ) / 2;
    }
    odds = clampOdds(eloPredictionOdds(teamElo, prediction) + 0.15);
  }

  return odds;
}

function updateOwlOdds() {
  const oddsElement = document.getElementById('owl-current-odds');
  if (!oddsElement) return;
  oddsElement.textContent = `${calculateOwlOdds().toFixed(2)}×`;
  renderOwlDailyTeamPreview();
}

function renderOwlDailyTeamPreview() {
  const teamSelects = [
    ['owl-team', 'owl-team-preview'],
    ['owl-exact-red-team', 'owl-exact-red-team-preview'],
    ['owl-exact-blue-team', 'owl-exact-blue-team-preview'],
    ['owl-goals-team', 'owl-goals-team-preview'],
  ];

  const renderPreview = (select, previewId) => {
    const preview = document.getElementById(previewId);
    if (!select || !preview) return;

    if (!select.value.startsWith('draw:') || !owlDailyDraw) {
      const customPrefix = select.id === 'owl-team'
        ? 'owl-team'
        : select.id.replace(/-team$/, '');
      if (select.value === 'manual:custom') {
        const att = document.getElementById(`${customPrefix}-manual-att`).value;
        const dif = document.getElementById(`${customPrefix}-manual-dif`).value;
        preview.innerHTML = `
          <strong>Squadra composta manualmente</strong>
          <span>Attaccante: ${escapeOwlHtml(att)}</span>
          <span>Difensore: ${escapeOwlHtml(dif)}</span>
        `;
      } else {
        preview.innerHTML = '';
      }
      return;
    }

    const teamIndex = parseInt(select.value.split(':')[1], 10);
    const team = owlDailyDraw.teams[teamIndex];
    if (!team) {
      preview.innerHTML = '';
      return;
    }

    preview.innerHTML = `
      <strong>${escapeOwlHtml(team.title)}</strong>
      <span>Attaccante: ${escapeOwlHtml(team.att)}</span>
      <span>Difensore: ${escapeOwlHtml(team.dif)}</span>
    `;
  };

  teamSelects.forEach(([selectId, previewId]) =>
    renderPreview(document.getElementById(selectId), previewId)
  );
}

function updateBuyCost() {
  const input = document.getElementById('owl-buy-gufi');
  const cost = document.getElementById('owl-buy-cost');
  if (!input || !cost) return;
  const gufi = parseInt(input.value, 10) || 0;
  cost.textContent = `Costo: ${gufi * owlEloPerGufo} Elo`;
}

async function loadOwlDashboard() {
  const selected = document.getElementById('owl-selected-player');
  const balance = document.getElementById('owl-balance');
  const availableElo = document.getElementById('owl-available-elo');
  const price = document.getElementById('owl-elo-price');

  owlProfile = await getOwlProfile(owlCurrentPlayer);
  owlEloPerGufo = await getOwlSetting();
  owlEloRatings = await getOwlEloRatings();
  owlRawElo = owlEloRatings[owlCurrentPlayer] || 1000;

  if (selected) selected.textContent = owlCurrentPlayer;
  if (balance) balance.textContent = owlProfile.balance;
  if (availableElo) availableElo.textContent = Math.round(getAvailableElo());
  if (price) price.textContent = owlEloPerGufo;

  const buyButton = document.querySelector('#owl-buy-form button[type="submit"]');
  if (buyButton) buyButton.disabled = owlProfile.balance > 0;

  updateBuyCost();
  updateOwlOdds();
  await loadOwlBets();
  await loadPublicOwlBets();
  await loadOwlLeaderboards();
}

function statusLabel(status) {
  if (status === 'won') return 'Vinta';
  if (status === 'lost') return 'Persa';
  return 'In attesa';
}

function marketLabel(bet) {
  const data = bet.market_data || {};
  if (bet.market_type === 'player_result') {
    return bet.prediction === 'win' ? 'Vincerà' : 'Perderà';
  }
  if (bet.market_type === 'exact_score') {
    return `${data.red_team_title || 'Rosso'} / ` +
      `${data.blue_team_title || 'Blu'} · Risultato ` +
      `${data.red_score}-${data.blue_score}`;
  }
  if (bet.market_type === 'total_goals') {
    return `${data.team_title || 'Squadra'} · ` +
      `${data.direction === 'over' ? 'Più di' : 'Meno di'} ${data.threshold} gol`;
  }
  if (bet.market_type === 'team_result') {
    if (data.team === 'draw') {
      return `${data.team_title || 'Squadra estratta'} ${bet.prediction === 'win' ? 'vince' : 'perde'}`;
    }
    return `${data.team === 'red' ? 'Rosso' : 'Blu'} ${bet.prediction === 'win' ? 'vince' : 'perde'}`;
  }
  return bet.prediction;
}

function marketTypeLabel(type) {
  const labels = {
    player_result: 'Giocatore',
    exact_score: 'Risultato',
    total_goals: 'Gol',
    team_result: 'Squadra',
  };
  return labels[type] || type;
}

async function loadOwlBets() {
  const list = document.getElementById('owl-bets-list');
  if (!list) return;

  const snapshot = await window.db.collection('owl_bets')
    .orderBy('created_at', 'desc')
    .get();
  const bets = snapshot.docs
    .map(doc => ({ id: doc.id, ...doc.data() }))
    .filter(bet => bet.bettor_name === owlCurrentPlayer);

  list.innerHTML = bets.length
    ? bets.map(bet => `
      <tr>
        <td>${escapeOwlHtml(new Date(bet.created_at).toLocaleString('it-IT'))}</td>
        <td>${escapeOwlHtml(bet.target_player || '-')}</td>
        <td>${escapeOwlHtml(marketLabel(bet))}</td>
        <td>${escapeOwlHtml(bet.stake)}</td>
        <td>${escapeOwlHtml(statusLabel(bet.status))}</td>
      </tr>
    `).join('')
    : '<tr><td colspan="5">Nessuna scommessa registrata.</td></tr>';
}

async function loadPublicOwlBets() {
  const list = document.getElementById('owl-public-bets-list');
  if (!list) return;

  const snapshot = await window.db.collection('owl_bets')
    .orderBy('created_at', 'desc')
    .get();
  const bets = snapshot.docs.map(doc => ({ id: doc.id, ...doc.data() }));

  list.innerHTML = bets.length
    ? bets.slice(0, 100).map(bet => `
      <tr>
        <td>${escapeOwlHtml(new Date(bet.created_at).toLocaleString('it-IT'))}</td>
        <td>${escapeOwlHtml(bet.bettor_name)}</td>
        <td>${escapeOwlHtml(marketTypeLabel(bet.market_type))}</td>
        <td>${escapeOwlHtml(marketLabel(bet))}</td>
        <td>${escapeOwlHtml(bet.stake)}</td>
        <td>${escapeOwlHtml(Number(bet.odds).toFixed(2))}×</td>
        <td>${escapeOwlHtml(statusLabel(bet.status))}</td>
      </tr>
    `).join('')
    : '<tr><td colspan="7">Nessuna scommessa registrata.</td></tr>';
}

function leaderboardRows(items, valueFormatter) {
  return items.length
    ? items.map((item, index) => `
      <div class="owl-leaderboard-row">
        <span>${index + 1}</span>
        <strong>${escapeOwlHtml(item.name)}</strong>
        <em>${valueFormatter(item)}</em>
      </div>
    `).join('')
    : '<p>Nessun dato disponibile.</p>';
}

async function loadOwlLeaderboards() {
  const profileSnapshot = await window.db.collection('owl_profiles').get();
  const betSnapshot = await window.db.collection('owl_bets').get();
  const profiles = profileSnapshot.docs.map(doc => doc.data());
  const bets = betSnapshot.docs.map(doc => doc.data());

  const balanceRanking = profiles
    .slice()
    .sort((a, b) => b.balance - a.balance)
    .slice(0, 10)
    .map(profile => ({ name: profile.player_name, balance: profile.balance }));

  const accuracy = {};
  bets.forEach(bet => {
    if (bet.status !== 'won' && bet.status !== 'lost') return;
    if (!accuracy[bet.bettor_name]) {
      accuracy[bet.bettor_name] = { won: 0, lost: 0 };
    }
    accuracy[bet.bettor_name][bet.status === 'won' ? 'won' : 'lost']++;
  });

  const accuracyRanking = Object.entries(accuracy)
    .map(([name, result]) => {
      const total = result.won + result.lost;
      return {
        name,
        won: result.won,
        total,
        accuracy: total ? result.won / total : 0
      };
    })
    .filter(item => item.total >= 3)
    .sort((a, b) => b.accuracy - a.accuracy || b.total - a.total)
    .slice(0, 10);

  document.getElementById('owl-balance-leaderboard').innerHTML =
    leaderboardRows(balanceRanking, item => `${item.balance} gufi`);
  document.getElementById('owl-accuracy-leaderboard').innerHTML =
    leaderboardRows(accuracyRanking, item =>
      `${Math.round(item.accuracy * 100)}% · ${item.won}/${item.total}`
    );
}

async function enterOwlClub(playerName) {
  if (!playerName) {
    alert('Seleziona il tuo nome.');
    return;
  }

  owlCurrentPlayer = playerName;
  localStorage.setItem(OWL_PLAYER_KEY, playerName);
  document.getElementById('owl-identity').hidden = true;
  document.getElementById('owl-dashboard').hidden = false;

  try {
    await loadOwlDashboard();
  } catch (error) {
    console.error(error);
    alert(`Errore caricamento Owl club: ${error.message || error}`);
  }
}

async function readOwlBet() {
  const marketType = document.getElementById('owl-market-type').value;
  const targetSelect = document.getElementById('owl-target-player');
  let targetPlayer = targetSelect ? targetSelect.value : '';
  let prediction = '';
  let marketData = {};

  if (marketType === 'player_result') {
    prediction = document.getElementById('owl-player-prediction').value;
  } else if (marketType === 'exact_score') {
    const redTeam = await getSelectedTeam('owl-exact-red');
    const blueTeam = await getSelectedTeam('owl-exact-blue');
    if (redTeam.players.some(player => blueTeam.players.includes(player))) {
      throw new Error('Le due squadre devono avere giocatori diversi.');
    }
    targetPlayer = redTeam.att;
    prediction = 'exact_score';
    marketData = {
      red_score: parseInt(document.getElementById('owl-red-score').value, 10),
      blue_score: parseInt(document.getElementById('owl-blue-score').value, 10),
      red_team_title: redTeam.title,
      red_team_players: redTeam.players,
      blue_team_title: blueTeam.title,
      blue_team_players: blueTeam.players
    };
  } else if (marketType === 'total_goals') {
    const team = await getSelectedTeam('owl-goals');
    targetPlayer = team.att;
    prediction = 'total_goals';
    marketData = {
      threshold: parseInt(document.getElementById('owl-goal-threshold').value, 10),
      direction: document.getElementById('owl-goal-direction').value,
      team_title: team.title,
      team_players: team.players
    };
  } else if (marketType === 'team_result') {
    prediction = document.getElementById('owl-team-prediction').value;
    const teamSelection = document.getElementById('owl-team').value;
    const draw = await window.getDailyDraw();
    const drawTeams = draw && Array.isArray(draw.teams) ? draw.teams : [];

    if (teamSelection.startsWith('draw:')) {
      const teamIndex = parseInt(teamSelection.split(':')[1], 10);
      const team = drawTeams[teamIndex];
      if (!team) throw new Error('Squadra estratta non disponibile.');
      targetPlayer = team.att;
      marketData = {
        team: 'draw',
        team_title: team.title,
        team_players: [team.att, team.dif]
      };
    } else if (teamSelection === 'manual:custom') {
      const att = document.getElementById('owl-team-manual-att').value;
      const dif = document.getElementById('owl-team-manual-dif').value;
      if (!att || !dif || att === dif) {
        throw new Error('Seleziona due giocatori diversi.');
      }
      targetPlayer = '';
      marketData = {
        team: 'custom',
        team_players: [att, dif]
      };
    } else {
      const team = teamSelection.split(':')[1];
      targetPlayer = '';
      marketData = {
        team,
        team_players: []
      };
    }
  }

  return { marketType, targetPlayer, prediction, marketData };
}

async function placeOwlBet(event) {
  event.preventDefault();
  const bet = await readOwlBet();
  const stake = parseInt(document.getElementById('owl-stake').value, 10);

  if ((!bet.targetPlayer &&
      bet.marketType !== 'team_result' &&
      bet.marketType !== 'exact_score') ||
      !stake || stake <= 0) {
    alert('Compila tutti i campi della scommessa.');
    return;
  }

  if (stake > owlProfile.balance) {
    alert('Gufi insufficienti.');
    return;
  }

  try {
    const response = await window.db.rpc('owl_place_bet', {
      p_player_name: owlCurrentPlayer,
      p_target_player: bet.targetPlayer,
      p_prediction: bet.prediction,
      p_stake: stake,
      p_market_type: bet.marketType,
      p_market_data: bet.marketData,
      p_odds: calculateOwlOdds()
    });
    if (response.error) throw response.error;
    alert('Scommessa piazzata!');
    await loadOwlDashboard();
  } catch (error) {
    console.error(error);
    alert(`Errore scommessa: ${error.message || error}`);
  }
}

async function buyOwlGufi(event) {
  event.preventDefault();
  const gufi = parseInt(document.getElementById('owl-buy-gufi').value, 10);
  if (!gufi || gufi <= 0) {
    alert('Inserisci una quantità valida.');
    return;
  }

  if (owlProfile.balance > 0) {
    alert('Puoi acquistare gufi solo quando il saldo è zero.');
    return;
  }

  try {
    const response = await window.db.rpc('owl_exchange_elo', {
      p_player_name: owlCurrentPlayer,
      p_gufi: gufi,
      p_current_elo: owlRawElo
    });
    if (response.error) throw response.error;
    alert('Gufi acquistati!');
    await loadOwlDashboard();
  } catch (error) {
    console.error(error);
    alert(`Errore acquisto gufi: ${error.message || error}`);
  }
}

async function settleOwlBets(matchId) {
  const response = await window.db.rpc('owl_settle_bets', {
    p_match_id: matchId
  });
  if (response.error) throw response.error;
  if (owlCurrentPlayer) await loadOwlDashboard();
  return response.data;
}

window.settleOwlBets = settleOwlBets;

async function loadOwlAdminSettings() {
  const input = document.getElementById('owl-elo-per-gufo');
  if (!input) return;
  input.value = await getOwlSetting();
}

async function saveOwlAdminSettings() {
  const input = document.getElementById('owl-elo-per-gufo');
  const value = parseInt(input ? input.value : '', 10);
  if (!value || value <= 0) {
    alert('Il prezzo Elo deve essere maggiore di zero.');
    return;
  }

  const snapshot = await window.db.collection('owl_settings').get();
  const setting = snapshot.docs
    .map(doc => ({ id: doc.id, ...doc.data() }))
    .find(item => item.key === 'elo_per_gufo');

  if (!setting) throw new Error('Impostazione Elo non trovata.');
  await window.db.collection('owl_settings').doc(setting.id).update({
    value,
    updated_at: new Date().toISOString()
  });
  owlEloPerGufo = value;
}

window.loadOwlAdminSettings = loadOwlAdminSettings;
window.saveOwlAdminSettings = saveOwlAdminSettings;

document.addEventListener('DOMContentLoaded', () => {
  renderOwlPlayerOptions();
  renderOwlMarketFields();

  const marketSelect = document.getElementById('owl-market-type');
  if (marketSelect) {
    marketSelect.addEventListener('change', renderOwlMarketFields);
  }

  const marketFields = document.getElementById('owl-market-fields');
  if (marketFields) {
    marketFields.addEventListener('input', updateOwlOdds);
    marketFields.addEventListener('change', updateOwlOdds);
    marketFields.addEventListener('change', updateManualTeamFields);
  }

  const confirmButton = document.getElementById('owl-player-confirm');
  if (confirmButton) {
    confirmButton.addEventListener('click', () => {
      enterOwlClub(document.getElementById('owl-player-select').value);
    });
  }

  const changeButton = document.getElementById('owl-change-player');
  if (changeButton) {
    changeButton.addEventListener('click', () => {
      localStorage.removeItem(OWL_PLAYER_KEY);
      owlCurrentPlayer = '';
      document.getElementById('owl-identity').hidden = false;
      document.getElementById('owl-dashboard').hidden = true;
    });
  }

  const betForm = document.getElementById('owl-bet-form');
  if (betForm) betForm.addEventListener('submit', placeOwlBet);

  const buyForm = document.getElementById('owl-buy-form');
  if (buyForm) buyForm.addEventListener('submit', buyOwlGufi);

  const buyInput = document.getElementById('owl-buy-gufi');
  if (buyInput) buyInput.addEventListener('input', updateBuyCost);

  const storedPlayer = localStorage.getItem(OWL_PLAYER_KEY) || '';
  if (storedPlayer && getOwlPlayers().includes(storedPlayer)) {
    enterOwlClub(storedPlayer);
  }

  window.addEventListener('dailyDrawChanged', () => {
    renderOwlMarketFields();
  });
});
