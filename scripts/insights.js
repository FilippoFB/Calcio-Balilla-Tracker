function escapeInsightsHtml(value) {
  return String(value).replace(/[&<>"']/g, char => ({
    '&': '&amp;',
    '<': '&lt;',
    '>': '&gt;',
    '"': '&quot;',
    "'": '&#39;'
  })[char]);
}

function getInsightsPlayers() {
  if (typeof window.getPlayers === 'function') {
    return window.getPlayers().slice().sort();
  }

  try {
    return JSON.parse(localStorage.getItem('players') || '[]').slice().sort();
  } catch (error) {
    return [];
  }
}

function insightsOutcome(match, player) {
  const red = player === match.rosso_att || player === match.rosso_dif;
  const blue = player === match.blu_att || player === match.blu_dif;

  if (!red && !blue) return null;
  if (match.gol_rosso === match.gol_blu) return 'draw';
  if (red && match.gol_rosso > match.gol_blu) return 'win';
  if (blue && match.gol_blu > match.gol_rosso) return 'win';
  return 'loss';
}

function insightsRole(match, player) {
  if (match.rosso_att === player || match.blu_att === player) return 'att';
  if (match.rosso_dif === player || match.blu_dif === player) return 'dif';
  return null;
}

function insightsTeammate(match, player) {
  if (match.rosso_att === player) return match.rosso_dif;
  if (match.rosso_dif === player) return match.rosso_att;
  if (match.blu_att === player) return match.blu_dif;
  if (match.blu_dif === player) return match.blu_att;
  return null;
}

function insightsOpponents(match, player) {
  if (match.rosso_att === player || match.rosso_dif === player) {
    return [match.blu_att, match.blu_dif];
  }
  if (match.blu_att === player || match.blu_dif === player) {
    return [match.rosso_att, match.rosso_dif];
  }
  return [];
}

function buildInsights(matches) {
  const sortedMatches = matches.slice().sort(
    (a, b) => new Date(a.data_partita) - new Date(b.data_partita)
  );
  const eloResult = typeof window.calculateEloRatings === 'function'
    ? window.calculateEloRatings(sortedMatches)
    : { ratings: {} };
  const players = {};

  function ensurePlayer(name) {
    if (!name) return;
    if (!players[name]) {
      players[name] = {
        name,
        matches: 0,
        wins: 0,
        losses: 0,
        draws: 0,
        recent: [],
        roles: {
          att: { matches: 0, wins: 0 },
          dif: { matches: 0, wins: 0 }
        },
        teammates: {},
        opponents: {}
      };
    }
  }

  sortedMatches.forEach(match => {
    [
      match.rosso_att,
      match.rosso_dif,
      match.blu_att,
      match.blu_dif
    ].forEach(ensurePlayer);

    Object.keys(players).forEach(player => {
      const outcome = insightsOutcome(match, player);
      if (!outcome) return;

      const item = players[player];
      item.matches += 1;
      item.recent.push(outcome);
      if (outcome === 'win') item.wins += 1;
      else if (outcome === 'loss') item.losses += 1;
      else item.draws += 1;

      const role = insightsRole(match, player);
      if (role) {
        item.roles[role].matches += 1;
        if (outcome === 'win') item.roles[role].wins += 1;
      }

      const teammate = insightsTeammate(match, player);
      if (teammate) {
        if (!item.teammates[teammate]) {
          item.teammates[teammate] = { matches: 0, wins: 0 };
        }
        item.teammates[teammate].matches += 1;
        if (outcome === 'win') item.teammates[teammate].wins += 1;
      }

      insightsOpponents(match, player).forEach(opponent => {
        if (!item.opponents[opponent]) {
          item.opponents[opponent] = { matches: 0, wins: 0, losses: 0 };
        }
        item.opponents[opponent].matches += 1;
        if (outcome === 'win') item.opponents[opponent].wins += 1;
        if (outcome === 'loss') item.opponents[opponent].losses += 1;
      });
    });
  });

  Object.keys(players).forEach(name => {
    const item = players[name];
    item.elo = eloResult.ratings[name] || 1000;
    item.winPercentage = item.matches
      ? (item.wins / item.matches) * 100
      : 0;
    item.recent = item.recent.slice(-5);
    item.streak = getInsightsStreak(item.recent);
  });

  return {
    players,
    eloRatings: eloResult.ratings,
    sortedMatches
  };
}

function getInsightsStreak(recent) {
  if (!recent.length) return { type: 'none', count: 0 };
  const type = recent[recent.length - 1];
  let count = 0;

  for (let index = recent.length - 1; index >= 0; index -= 1) {
    if (recent[index] !== type) break;
    count += 1;
  }

  return { type, count };
}

function getInsightsPlayerLabel(player) {
  const streak = player.streak;
  if (streak.type === 'win' && streak.count >= 3) return 'Macchina da guerra';
  if (streak.type === 'loss' && streak.count >= 3) return 'Il Maledetto';
  if (player.elo >= 1060) return 'Il Fenomeno';
  if (player.winPercentage >= 65) return 'Il Professore';
  if (player.winPercentage <= 35 && player.matches >= 3) return 'Il Cuore';
  return 'Il Professionista';
}

function getInsightsRole(player) {
  const attack = player.roles.att;
  const defense = player.roles.dif;
  const attackPercentage = attack.matches
    ? (attack.wins / attack.matches) * 100
    : -1;
  const defensePercentage = defense.matches
    ? (defense.wins / defense.matches) * 100
    : -1;

  if (attackPercentage === -1 && defensePercentage === -1) {
    return { role: 'Nessun ruolo', percentage: 0 };
  }
  if (attackPercentage >= defensePercentage) {
    return { role: 'Attaccante', percentage: attackPercentage };
  }
  return { role: 'Difensore', percentage: defensePercentage };
}

function getInsightsBestTeammate(player) {
  const entries = Object.entries(player.teammates);
  if (!entries.length) return null;

  entries.sort((a, b) => {
    const percentageA = a[1].matches ? a[1].wins / a[1].matches : 0;
    const percentageB = b[1].matches ? b[1].wins / b[1].matches : 0;
    return percentageB - percentageA || b[1].matches - a[1].matches;
  });

  return {
    name: entries[0][0],
    matches: entries[0][1].matches,
    wins: entries[0][1].wins
  };
}

function getInsightsNemesis(player) {
  const entries = Object.entries(player.opponents);
  if (!entries.length) return null;

  entries.sort((a, b) => {
    const percentageA = a[1].matches ? a[1].losses / a[1].matches : 0;
    const percentageB = b[1].matches ? b[1].losses / b[1].matches : 0;
    return percentageB - percentageA || b[1].matches - a[1].matches;
  });

  return {
    name: entries[0][0],
    matches: entries[0][1].matches,
    losses: entries[0][1].losses
  };
}

function renderInsightsSummary(data) {
  const container = document.getElementById('insights-summary');
  if (!container) return;

  const playerList = Object.values(data.players);
  const eloLeader = playerList.slice().sort((a, b) => b.elo - a.elo)[0];
  const formLeader = playerList.slice().sort((a, b) => {
    const streakA = a.streak.type === 'win' ? a.streak.count : 0;
    const streakB = b.streak.type === 'win' ? b.streak.count : 0;
    return streakB - streakA || b.winPercentage - a.winPercentage;
  })[0];
  const roleLeader = playerList.slice().sort((a, b) => {
    const roleA = getInsightsRole(a);
    const roleB = getInsightsRole(b);
    return roleB.percentage - roleA.percentage;
  })[0];

  const cards = [
    {
      kicker: 'Re dell’Elo',
      value: eloLeader ? eloLeader.name : 'Nessun dato',
      meta: eloLeader ? `${Math.round(eloLeader.elo)} punti` : 'Gioca la prima partita'
    },
    {
      kicker: 'In forma',
      value: formLeader ? formLeader.name : 'Nessun dato',
      meta: formLeader && formLeader.streak.type === 'win'
        ? `${formLeader.streak.count} vittorie consecutive`
        : 'In attesa di una serie'
    },
    {
      kicker: 'Specialista',
      value: roleLeader ? roleLeader.name : 'Nessun dato',
      meta: roleLeader
        ? `${getInsightsRole(roleLeader).role} · ${getInsightsRole(roleLeader).percentage.toFixed(0)}%`
        : 'Gioca la prima partita'
    }
  ];

  container.innerHTML = cards.map(card => `
    <article class="summary-card">
      <span>${escapeInsightsHtml(card.kicker)}</span>
      <strong>${escapeInsightsHtml(card.value)}</strong>
      <small>${escapeInsightsHtml(card.meta)}</small>
    </article>
  `).join('');
}

function renderPlayerInsight(data, playerName) {
  const container = document.getElementById('player-insight-detail');
  if (!container) return;

  const player = data.players[playerName];
  if (!player) {
    container.innerHTML = '<p class="empty-insight">Seleziona un giocatore.</p>';
    return;
  }

  const role = getInsightsRole(player);
  const teammate = getInsightsBestTeammate(player);
  const nemesis = getInsightsNemesis(player);
  const form = player.recent.map(outcome => {
    const label = outcome === 'win' ? 'V' : outcome === 'loss' ? 'S' : 'P';
    return `<span class="form-dot form-${outcome}" title="${label}">${label}</span>`;
  }).join('');

  container.innerHTML = `
    <div class="player-insight-hero">
      <div>
        <span class="player-nickname">${escapeInsightsHtml(getInsightsPlayerLabel(player))}</span>
        <h4>${escapeInsightsHtml(player.name)}</h4>
      </div>
      <div class="elo-orb">
        <strong>${Math.round(player.elo)}</strong>
        <span>Elo</span>
      </div>
    </div>
    <div class="metric-grid">
      <div><span>Vittorie</span><strong>${player.wins}</strong></div>
      <div><span>Partite</span><strong>${player.matches}</strong></div>
      <div><span>% vittorie</span><strong>${player.winPercentage.toFixed(0)}%</strong></div>
      <div><span>Ruolo forte</span><strong>${escapeInsightsHtml(role.role)}</strong></div>
    </div>
    <div class="insight-detail-row">
      <span>Forma recente</span>
      <div class="form-dots">${form || '<small>Nessuna partita</small>'}</div>
    </div>
    <div class="insight-detail-row">
      <span>Compagno preferito</span>
      <strong>${teammate
        ? `${escapeInsightsHtml(teammate.name)} · ${teammate.wins}/${teammate.matches}`
        : 'Nessun dato'}</strong>
    </div>
    <div class="insight-detail-row">
      <span>Nemesi</span>
      <strong>${nemesis
        ? `${escapeInsightsHtml(nemesis.name)} · ${nemesis.losses} sconfitte`
        : 'Nessun dato'}</strong>
    </div>
  `;
}

function renderHeadToHead(data, playerName, opponentName) {
  const container = document.getElementById('head-to-head-detail');
  if (!container) return;

  if (!playerName || !opponentName || playerName === opponentName) {
    container.innerHTML = '<p class="empty-insight">Scegli due giocatori diversi.</p>';
    return;
  }

  let games = 0;
  let wins = 0;
  let losses = 0;

  data.sortedMatches.forEach(match => {
    const playerInRed = match.rosso_att === playerName || match.rosso_dif === playerName;
    const playerInBlue = match.blu_att === playerName || match.blu_dif === playerName;
    const opponentInRed = match.rosso_att === opponentName || match.rosso_dif === opponentName;
    const opponentInBlue = match.blu_att === opponentName || match.blu_dif === opponentName;

    if (!((playerInRed && opponentInBlue) || (playerInBlue && opponentInRed))) return;

    games += 1;
    const playerWon = (playerInRed && match.gol_rosso > match.gol_blu)
      || (playerInBlue && match.gol_blu > match.gol_rosso);
    const opponentWon = (opponentInRed && match.gol_rosso > match.gol_blu)
      || (opponentInBlue && match.gol_blu > match.gol_rosso);

    if (playerWon) wins += 1;
    if (opponentWon) losses += 1;
  });

  const percentage = games ? (wins / games) * 100 : 0;
  const verdict = !games
    ? 'Non si sono mai affrontati: il duello è ancora da scrivere.'
    : wins > losses
      ? `${playerName} domina il confronto.`
      : losses > wins
        ? `${opponentName} ha la meglio.`
        : 'Pareggio perfetto: il duello è apertissimo.';

  container.innerHTML = `
    <div class="h2h-score">
      <div><strong>${wins}</strong><span>${escapeInsightsHtml(playerName)}</span></div>
      <span class="h2h-divider">–</span>
      <div><strong>${losses}</strong><span>${escapeInsightsHtml(opponentName)}</span></div>
    </div>
    <div class="h2h-progress">
      <span style="width:${percentage}%"></span>
    </div>
    <p>${escapeInsightsHtml(verdict)}</p>
    <small>${games} duelli registrati · ${percentage.toFixed(0)}% vittorie per ${escapeInsightsHtml(playerName)}</small>
  `;
}

function renderRecentForm(data) {
  const container = document.getElementById('recent-form-list');
  if (!container) return;

  const players = Object.values(data.players).sort((a, b) => {
    const streakA = a.streak.type === 'win' ? a.streak.count : 0;
    const streakB = b.streak.type === 'win' ? b.streak.count : 0;
    return streakB - streakA || b.winPercentage - a.winPercentage;
  }).slice(0, 6);

  container.innerHTML = players.map(player => {
    const dots = player.recent.map(outcome => {
      const label = outcome === 'win' ? 'V' : outcome === 'loss' ? 'S' : 'P';
      return `<span class="form-dot form-${outcome}" title="${label}">${label}</span>`;
    }).join('');
    const streakText = player.streak.type === 'win'
      ? `${player.streak.count} vittorie di fila`
      : player.streak.type === 'loss'
        ? `${player.streak.count} sconfitte di fila`
        : 'Serie neutra';

    return `
      <div class="recent-form-row">
        <div><strong>${escapeInsightsHtml(player.name)}</strong><small>${streakText}</small></div>
        <div class="form-dots">${dots || '<small>Nessuna partita</small>'}</div>
      </div>
    `;
  }).join('') || '<p class="empty-insight">Nessuna partita registrata.</p>';
}

function renderGoliardicInsights(data) {
  const container = document.getElementById('goliardic-insights-list');
  if (!container) return;

  const players = Object.values(data.players);
  const mostWins = players.slice().sort((a, b) => b.wins - a.wins)[0];
  const mostMatches = players.slice().sort((a, b) => b.matches - a.matches)[0];
  const mostConsistent = players.slice().sort((a, b) => {
    const roleA = getInsightsRole(a);
    const roleB = getInsightsRole(b);
    return roleB.percentage - roleA.percentage;
  })[0];

  const facts = [
    {
      icon: '🏆',
      title: 'Cacciatore di vittorie',
      text: mostWins
        ? `${mostWins.name} ne ha conquistate ${mostWins.wins}.`
        : 'Nessun dato.'
    },
    {
      icon: '🎟',
      title: 'Sempre in campo',
      text: mostMatches
        ? `${mostMatches.name} ha giocato ${mostMatches.matches} partite.`
        : 'Nessun dato.'
    },
    {
      icon: '🧤',
      title: 'Ruolo preferito',
      text: mostConsistent
        ? `${mostConsistent.name} è più efficace in ${getInsightsRole(mostConsistent).role.toLowerCase()}.`
        : 'Nessun dato.'
    }
  ];

  container.innerHTML = facts.map(fact => `
    <div class="goliardic-row">
      <span aria-hidden="true">${fact.icon}</span>
      <div><strong>${escapeInsightsHtml(fact.title)}</strong><p>${escapeInsightsHtml(fact.text)}</p></div>
    </div>
  `).join('');
}

function calculatePrediction(data) {
  const ids = [
    'prediction-red-att',
    'prediction-red-dif',
    'prediction-blue-att',
    'prediction-blue-dif'
  ];
  const values = ids.map(id => document.getElementById(id).value);

  if (values.some(value => !value)) {
    alert('Seleziona tutti i quattro giocatori.');
    return;
  }
  if (new Set(values).size !== values.length) {
    alert('Ogni giocatore può essere selezionato una sola volta.');
    return;
  }

  const redAverage = (
    (data.eloRatings[values[0]] || 1000)
    + (data.eloRatings[values[1]] || 1000)
  ) / 2;
  const blueAverage = (
    (data.eloRatings[values[2]] || 1000)
    + (data.eloRatings[values[3]] || 1000)
  ) / 2;
  const redProbability = 1 / (
    1 + 10 ** ((blueAverage - redAverage) / 400)
  );
  const blueProbability = 1 - redProbability;
  const favorite = redProbability >= blueProbability ? 'Rosso' : 'Blu';
  const favoriteProbability = Math.max(redProbability, blueProbability);
  const result = document.getElementById('prediction-result');

  let verdict = 'Partita equilibrata: preparatevi al calcio balilla più imprevedibile.';
  if (favoriteProbability >= 0.72) {
    verdict = `Il pronostico vede ${favorite} nettamente favorito.`;
  } else if (favoriteProbability >= 0.58) {
    verdict = `${favorite} parte leggermente avanti, ma il ribaltone è possibile.`;
  }

  result.innerHTML = `
    <div class="prediction-verdict">
      <div>
        <span>Probabilità Rosso</span>
        <strong>${(redProbability * 100).toFixed(0)}%</strong>
      </div>
      <div class="prediction-meter">
        <span class="red-meter" style="width:${redProbability * 100}%"></span>
        <span class="blue-meter" style="width:${blueProbability * 100}%"></span>
      </div>
      <div>
        <span>Probabilità Blu</span>
        <strong>${(blueProbability * 100).toFixed(0)}%</strong>
      </div>
    </div>
    <p>${escapeInsightsHtml(verdict)}</p>
  `;
}

function populateInsightsSelects(players) {
  const options = players.map(player =>
    `<option value="${escapeInsightsHtml(player)}">${escapeInsightsHtml(player)}</option>`
  ).join('');

  [
    'insights-player-select',
    'h2h-player-select',
    'h2h-opponent-select',
    'prediction-red-att',
    'prediction-red-dif',
    'prediction-blue-att',
    'prediction-blue-dif'
  ].forEach(id => {
    const select = document.getElementById(id);
    if (select) select.innerHTML = options;
  });
}

function refreshInsights(matches) {
  const panel = document.getElementById('panel-insights');
  if (!panel) return;

  const data = buildInsights(matches || []);
  const players = getInsightsPlayers();
  const knownPlayers = players.length
    ? players
    : Object.keys(data.players).sort();

  populateInsightsSelects(knownPlayers);
  renderInsightsSummary(data);

  const playerSelect = document.getElementById('insights-player-select');
  const h2hPlayer = document.getElementById('h2h-player-select');
  const h2hOpponent = document.getElementById('h2h-opponent-select');

  if (playerSelect && knownPlayers.length) {
    playerSelect.value = knownPlayers[0];
    renderPlayerInsight(data, playerSelect.value);
  }

  if (h2hPlayer && h2hOpponent && knownPlayers.length) {
    h2hPlayer.value = knownPlayers[0];
    h2hOpponent.value = knownPlayers[1] || knownPlayers[0];
    renderHeadToHead(data, h2hPlayer.value, h2hOpponent.value);
  }

  renderRecentForm(data);
  renderGoliardicInsights(data);

  const runPrediction = document.getElementById('prediction-run-btn');
  if (runPrediction) {
    runPrediction.onclick = () => calculatePrediction(data);
  }

  if (playerSelect) {
    playerSelect.onchange = () => renderPlayerInsight(data, playerSelect.value);
  }
  if (h2hPlayer) {
    h2hPlayer.onchange = () => renderHeadToHead(
      data,
      h2hPlayer.value,
      h2hOpponent.value
    );
  }
  if (h2hOpponent) {
    h2hOpponent.onchange = () => renderHeadToHead(
      data,
      h2hPlayer.value,
      h2hOpponent.value
    );
  }

  window.currentInsightsData = data;
}

window.refreshInsights = refreshInsights;

document.addEventListener('DOMContentLoaded', async () => {
  try {
    const snapshot = await window.db.collection('matches').get();
    const matches = snapshot.docs.map(doc => ({ id: doc.id, ...doc.data() }));
    refreshInsights(matches);
  } catch (error) {
    console.error(error);
    refreshInsights([]);
  }

  window.addEventListener('tabchange', event => {
    if (event.detail.panelId === 'panel-insights') {
      if (window.currentInsightsData) {
        refreshInsights(window.currentInsightsData.sortedMatches);
      }
    }
  });
});
