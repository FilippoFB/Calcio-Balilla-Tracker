// Gestione giocatori, rendering checkbox e estrazione squadre (robusta)

/* default interno solo se window.DEFAULT_PLAYERS non definito */
const FALLBACK_DEFAULT_PLAYERS = [
  "Bonaccorso Hadrien",
  "Ceresoli Luca",
  "D'Angelo Angelo",
  "Di Donato Marco",
  "Fusar Bassini Filippo",
  "Rossi Andrea",
  "Zagheni Marco",
  "Basilico Federico",
  "Gritti Matteo",
  "Iuso Giorgio",
  "Ottone Erminio"
];

function getPlayers() {
  try {
    const stored = JSON.parse(localStorage.getItem('players') || 'null');
    if (Array.isArray(stored)) return stored.slice();
    const defaults = Array.isArray(window.DEFAULT_PLAYERS) ? [...window.DEFAULT_PLAYERS] : [...FALLBACK_DEFAULT_PLAYERS];
    localStorage.setItem('players', JSON.stringify(defaults));
    return defaults;
  } catch (e) {
    console.error('getPlayers error', e);
    return Array.isArray(window.DEFAULT_PLAYERS) ? [...window.DEFAULT_PLAYERS] : [...FALLBACK_DEFAULT_PLAYERS];
  }
}

function setPlayers(list) {
  if (!Array.isArray(list)) return;
  localStorage.setItem('players', JSON.stringify(list));
  if (typeof window.onPlayersUpdated === 'function') {
    try { window.onPlayersUpdated(list); } catch (e) { console.error(e); }
  }
}

function escapeHtml(s) {
  return String(s).replace(/[&<>"']/g, c => ({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[c]));
}

function renderPlayersList() {
  const container = document.getElementById('players-list');
  if (!container) return;
  const players = getPlayers();
  container.innerHTML = players.map(name => `
    <label class="player-item">
      <div class="player-left">
        <input type="checkbox" class="player-checkbox" value="${escapeHtml(name)}" checked />
        <span class="player-name">${escapeHtml(name)}</span>
      </div>
    </label>
  `).join('');
}

function printTeam(title, att, dif, colore) {
  const teamClass = colore && colore.toLowerCase().includes('rosso')
    ? 'team-card-red'
    : colore && colore.toLowerCase().includes('blu')
      ? 'team-card-blue'
      : '';

  return `
    <div class="team-card ${teamClass}">
      <h4>${escapeHtml(title)}</h4>
      <p>Attaccante: <strong>${escapeHtml(att || '')}</strong></p>
      <p>Difensore: <strong>${escapeHtml(dif || '')}</strong></p>
    </div>
  `;
}

function printReserve(name) {
  return `
    <div class="team-card">
      <h4>Giocatore di Riserva</h4>
      <p>${escapeHtml(name)}</p>
    </div>
  `;
}

function getDrawnTeamValues() {
  const red = document.querySelector('.team-card-red');
  const blue = document.querySelector('.team-card-blue');
  if (!red || !blue) return null;

  const readPlayer = (card, role) => {
    const paragraph = Array.from(card.querySelectorAll('p'))
      .find(item => item.textContent.startsWith(role));
    const strong = paragraph ? paragraph.querySelector('strong') : null;
    const player = strong ? strong.textContent.trim() : '';
    return player.replace(/ \(forzato\)$/i, '');
  };

  return {
    redAtt: readPlayer(red, 'Attaccante'),
    redDif: readPlayer(red, 'Difensore'),
    blueAtt: readPlayer(blue, 'Attaccante'),
    blueDif: readPlayer(blue, 'Difensore')
  };
}

function getDrawnTeamsData() {
  const resultDiv = document.getElementById('teams-result');
  if (!resultDiv) return null;

  const cards = Array.from(resultDiv.querySelectorAll('.team-card'));
  const teams = cards
    .filter(card => {
      const heading = card.querySelector('h4');
      return !heading || heading.textContent !== 'Giocatore di Riserva';
    })
    .map((card, index) => {
      const heading = card.querySelector('h4');
      const title = heading ? heading.textContent : `Squadra ${index + 1}`;
      const paragraphs = Array.from(card.querySelectorAll('p'));
      const attParagraph = paragraphs.find(item =>
        item.textContent.startsWith('Attaccante')
      );
      const difParagraph = paragraphs.find(item =>
        item.textContent.startsWith('Difensore')
      );
      const attStrong = attParagraph ? attParagraph.querySelector('strong') : null;
      const difStrong = difParagraph ? difParagraph.querySelector('strong') : null;
      const att = attStrong ? attStrong.textContent.trim() : '';
      const dif = difStrong ? difStrong.textContent.trim() : '';
      return {
        id: `team-${index}`,
        title,
        att: att.replace(/ \(forzato\)$/i, ''),
        dif: dif.replace(/ \(forzato\)$/i, '')
      };
    });

  const reserveCard = cards.find(card =>
    card.querySelector('h4') &&
    card.querySelector('h4').textContent === 'Giocatore di Riserva'
  );
  const reserveParagraph = reserveCard ? reserveCard.querySelector('p') : null;
  const reserve = reserveParagraph ? reserveParagraph.textContent.trim() : '';

  return { teams, reserve };
}

function renderUseTeamsButton() {
  const resultDiv = document.getElementById('teams-result');
  if (!resultDiv) return;

  const values = getDrawnTeamValues();
  if (!values) return;

  const button = document.createElement('button');
  button.type = 'button';
  button.id = 'use-teams-btn';
  button.className = 'btn-primary use-teams-btn';
  button.textContent = 'Usa queste squadre per la partita';
  button.addEventListener('click', () => {
    const fields = {
      rosso_att: values.redAtt,
      rosso_dif: values.redDif,
      blu_att: values.blueAtt,
      blu_dif: values.blueDif
    };

    Object.entries(fields).forEach(([id, value]) => {
      const select = document.getElementById(id);
      if (select) select.value = value;
    });

    const matchTab = document.getElementById('tab-match');
    if (matchTab) matchTab.click();
  });

  resultDiv.appendChild(button);

  const saveButton = document.createElement('button');
  saveButton.type = 'button';
  saveButton.className = 'secondary-button use-teams-btn';
  saveButton.textContent = 'Salva come estrazione del giorno';
  saveButton.addEventListener('click', async () => {
    const data = getDrawnTeamsData();
    if (!data || data.teams.length < 2) {
      alert('Non è possibile salvare questa estrazione.');
      return;
    }

    try {
      await window.saveDailyDraw(data.teams, data.reserve);
      alert('Estrazione salvata per oggi.');
    } catch (error) {
      console.error(error);
      alert(`Errore salvataggio estrazione: ${error.message || error}`);
    }
  });
  resultDiv.appendChild(saveButton);
}

function recordExtraction(type, timestamp) {
  if (typeof window.recordTeamExtraction === 'function') {
    window.recordTeamExtraction(type, timestamp);
  }
}

function shufflePlayers(players) {
  const shuffled = players.slice();
  for (let index = shuffled.length - 1; index > 0; index -= 1) {
    const randomIndex = Math.floor(Math.random() * (index + 1));
    [shuffled[index], shuffled[randomIndex]] =
      [shuffled[randomIndex], shuffled[index]];
  }
  return shuffled;
}

function teamPlayerKey(att, dif) {
  return [att, dif].sort().join('|');
}

function hasPreviousTeam(teams, previousTeams) {
  const previousKeys = new Set(previousTeams.map(team =>
    teamPlayerKey(team.att, team.dif)
  ));
  return teams.some(team =>
    previousKeys.has(teamPlayerKey(team.att, team.dif))
  );
}

function buildRandomTeams(players, previousTeams = []) {
  const previous = Array.isArray(previousTeams) ? previousTeams : [];

  for (let attempt = 0; attempt < 500; attempt += 1) {
    const shuffled = shufflePlayers(players);
    const teams = [];
    const numTeams = Math.floor(shuffled.length / 2);

    for (let index = 0; index < numTeams; index += 1) {
      teams.push({
        att: shuffled[index * 2],
        dif: shuffled[index * 2 + 1]
      });
    }

    if (!hasPreviousTeam(teams, previous)) return teams;
  }

  for (let offset = 1; offset < players.length; offset += 1) {
    const rotated = players.slice(offset).concat(players.slice(0, offset));
    const teams = [];
    for (let index = 0; index < Math.floor(rotated.length / 2); index += 1) {
      teams.push({
        att: rotated[index * 2],
        dif: rotated[index * 2 + 1]
      });
    }
    if (!hasPreviousTeam(teams, previous)) return teams;
  }

  return [];
}

async function drawTeams(startedAt = new Date().toISOString()) {
  const checked = Array.from(document.querySelectorAll('.player-checkbox:checked')).map(cb => cb.value);
  const resultDiv = document.getElementById('teams-result') || document.createElement('div');
  const n = checked.length;
  if (n < 4) {
    resultDiv.innerHTML = "<p>Servono almeno 4 giocatori!</p>";
    if (!document.getElementById('teams-result')) document.body.appendChild(resultDiv);
    recordExtraction('standard', startedAt);
    return false;
  }

  let previousTeams = [];
  if (typeof window.getPreviousDailyDraw === 'function') {
    const previousDraw = await window.getPreviousDailyDraw();
    previousTeams = previousDraw && Array.isArray(previousDraw.teams)
      ? previousDraw.teams
      : [];
  }

  const randomTeams = buildRandomTeams(checked, previousTeams);
  if (!randomTeams.length) {
    throw new Error('Non è possibile creare una nuova combinazione diversa dall’estrazione precedente.');
  }

  let html = "";

  randomTeams.forEach((team, i) => {
    let title, colore;
    if (i === 0) { title = 'Squadra Rossa'; colore = 'Rosso'; }
    else if (i === 1) { title = 'Squadra Blu'; colore = 'Blu'; }
    else { title = `Squadra ${i+1}`; colore = null; }
    html += printTeam(title, team.att, team.dif, colore);
  });

  if (n % 2 === 1) {
    const used = new Set(randomTeams.flatMap(team => [team.att, team.dif]));
    const last = checked.find(player => !used.has(player));
    html += printReserve(last);
  }

  resultDiv.innerHTML = `<div class="team-results-grid">${html}</div>`;
  if (!document.getElementById('teams-result')) document.body.appendChild(resultDiv);
  renderUseTeamsButton();
  recordExtraction('standard', startedAt);
  return true;
}

// funzione per sincronizzare localStorage con players.js (defaults)
function syncPlayersFromDefaults(overwrite = true) {
  const defaults = Array.isArray(window.DEFAULT_PLAYERS) ? [...window.DEFAULT_PLAYERS] : [...FALLBACK_DEFAULT_PLAYERS];
  if (!defaults.length) {
    alert('Nessun DEFAULT_PLAYERS disponibile.');
    return;
  }
  if (overwrite) {
    if (!confirm('Sovrascrivere la lista giocatori salvata con quella presente in players.js?')) return;
    setPlayers(defaults);
  } else {
    // merge: aggiunge solo i mancanti mantenendo l'ordine salvato
    const current = getPlayers();
    defaults.forEach(n => { if (!current.includes(n)) current.push(n); });
    setPlayers(current);
  }
  renderPlayersList();
  if (typeof window.updatePlayerSelects === 'function') window.updatePlayerSelects();
  alert('Lista giocatori sincronizzata.');
}

// rendi disponibile globalmente se necessario
window.syncPlayersFromDefaults = syncPlayersFromDefaults;

/* Esponi funzioni necessarie */
window.getPlayers = getPlayers;
window.setPlayers = setPlayers;
window.renderPlayersList = renderPlayersList;
window.drawTeams = drawTeams;
window.syncPlayersFromDefaults = syncPlayersFromDefaults;

// Nuova: computePlayerRoleStats ora accetta optional playersList per limitare il calcolo
async function computePlayerRoleStats(campId = null, playersList = null) {
  // ritorna oggetto { playerName: { attWin, attLoss, difWin, difLoss, score } }
  const stats = {};
  const players = Array.isArray(playersList) ? playersList.slice() : getPlayers();
  players.forEach(p => stats[p] = { attWin:0, attLoss:0, difWin:0, difLoss:0, score:0 });

  // se non c'è db, ritorna stats vuoti (ma con chiavi per i giocatori richiesti)
  if (typeof window.db === 'undefined') {
    return stats;
  }

  const col = (typeof window.matchesCollection === 'function')
    ? window.matchesCollection(campId)
    : (window.db ? window.db.collection('matches') : null);
  if (!col) return stats;

  const snapshot = await col.get();
  const matches = snapshot.docs.map(d => d.data());

  matches.forEach(m => {
    const ra = m.rosso_att, rd = m.rosso_dif, ba = m.blu_att, bd = m.blu_dif;
    if (m.gol_rosso > m.gol_blu) {
      if (stats[ra]) stats[ra].attWin++;
      if (stats[rd]) stats[rd].difWin++;
      if (stats[ba]) stats[ba].attLoss++;
      if (stats[bd]) stats[bd].difLoss++;
    } else if (m.gol_blu > m.gol_rosso) {
      if (stats[ba]) stats[ba].attWin++;
      if (stats[bd]) stats[bd].difWin++;
      if (stats[ra]) stats[ra].attLoss++;
      if (stats[rd]) stats[rd].difLoss++;
    }
  });

  const eloResult = typeof window.calculateEloRatings === 'function'
    ? window.calculateEloRatings(matches)
    : null;

  Object.keys(stats).forEach(p => {
    stats[p].score = eloResult && eloResult.ratings[p]
      ? eloResult.ratings[p]
      : 1000;
  });

  return stats;
}

async function drawTeamsInfame(startedAt = new Date().toISOString()) {
  // usa solo i giocatori selezionati nella lista (come drawTeams)
  const checked = Array.from(document.querySelectorAll('.player-checkbox:checked')).map(cb => cb.value);
  const players = checked.slice();
  if (!players || players.length < 4) {
    alert('Servono almeno 4 giocatori per eseguire l\'estrazione "infame".');
    recordExtraction('infame', startedAt);
    return false;
  }

  const campionatoSelect = document.getElementById('campionato-select');
  const campId = campionatoSelect ? campionatoSelect.value : null;
  const roleStats = await computePlayerRoleStats(campId, players);

  // ordina per forza: score desc
  players.sort((a, b) => {
    const scoreA = roleStats[a] ? roleStats[a].score : 0;
    const scoreB = roleStats[b] ? roleStats[b].score : 0;
    return scoreB - scoreA;
  });

  // Accosta il più forte al più debole, il secondo forte al secondo debole.
  const n = players.length;
  const pairs = [];
  for (let i = 0; i < Math.floor(n / 2); i++) {
    pairs.push([players[i], players[n - 1 - i]]);
  }

  // crea HTML per le squadre usando gli stessi helpers estetici
  const teamCards = [];
  pairs.forEach((pair, idx) => {
    const [p1, p2] = pair;
    const s1 = roleStats[p1] || { attWin:0,difWin:0,attLoss:0,difLoss:0 };
    const s2 = roleStats[p2] || { attWin:0,difWin:0,attLoss:0,difLoss:0 };

    const weakRole = (st) => {
      const att = st.attWin || 0;
      const dif = st.difWin || 0;
      if (att === dif) return 'ATT';
      return att < dif ? 'ATT' : 'DIF';
    };

    let role1 = weakRole(s1);
    let role2 = weakRole(s2);

    let forced2 = false;
    if (role1 === role2) {
      role2 = (role1 === 'ATT') ? 'DIF' : 'ATT';
      forced2 = true;
    }

    const attPlayer = role1 === 'ATT' ? p1 : (role2 === 'ATT' ? p2 : '');
    const difPlayer = role1 === 'DIF' ? p1 : (role2 === 'DIF' ? p2 : '');
    const attForcedNote = (attPlayer === p2 && forced2) ? ' (forzato)' : '';
    const difForcedNote = (difPlayer === p2 && forced2) ? ' (forzato)' : '';

    let title, colore;
    if (idx === 0) { title = 'Squadra Rossa'; colore = 'Rosso'; }
    else if (idx === 1) { title = 'Squadra Blu'; colore = 'Blu'; }
    else { title = `Squadra ${idx + 1}`; colore = null; }

    teamCards.push(printTeam(title, `${attPlayer}${attForcedNote}`, `${difPlayer}${difForcedNote}`, colore));
  });

  // se dispari, la persona rimanente è riserva
  let reserveHtml = '';
  if (players.length % 2 === 1) {
    const last = players[Math.floor(n / 2)];
    reserveHtml = printReserve(last);
  }

  const resultDiv = document.getElementById('teams-result') || document.createElement('div');
  resultDiv.innerHTML = `<div class="team-results-grid">${teamCards.join('')}${reserveHtml}</div>`;
  if (!document.getElementById('teams-result')) document.body.appendChild(resultDiv);
  renderUseTeamsButton();
  recordExtraction('infame', startedAt);
  return true;
}

// bind del nuovo pulsante (DOMContentLoaded)
document.addEventListener('DOMContentLoaded', () => {
  const infameBtn = document.getElementById('draw-teams-infame-btn');
  if (infameBtn) infameBtn.addEventListener('click', () => {
    // mostra conferma per chiarezza
    if (confirm('Eseguire estrazione "infame"? Verranno abbinati i più forti con i più deboli.')) {
      const startedAt = new Date().toISOString();
      drawTeamsInfame(startedAt).catch(error => {
        console.error(error);
        recordExtraction('infame', startedAt);
        alert(`Errore estrazione: ${error.message || error}`);
      });
    } else {
      recordExtraction('infame', new Date().toISOString());
    }
  });
});

// Esponi globalmente se necessario
window.drawTeamsInfame = drawTeamsInfame;

/* Collegamenti DOM: solo rendering e bind per estrazione */
document.addEventListener('DOMContentLoaded', () => {
  renderPlayersList();

  const drawBtn = document.getElementById('draw-teams-btn');
  if (drawBtn) drawBtn.addEventListener('click', () => {
    drawTeams(new Date().toISOString()).catch(error => {
      console.error(error);
      recordExtraction('standard', new Date().toISOString());
      alert(`Errore estrazione: ${error.message || error}`);
    });
  });

  // collega il pulsante di sincronizzazione (se presente nel DOM)
  const syncBtn = document.getElementById('sync-players-btn');
  if (syncBtn) syncBtn.addEventListener('click', () => syncPlayersFromDefaults(true));
});
