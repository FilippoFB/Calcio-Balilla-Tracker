const ELO_INITIAL_RATING = 1000;
const ELO_K_FACTOR = 32;

window.getEloKFactor = () => ELO_K_FACTOR;

function calculateEloRatings(matches) {
    const sortedMatches = matches.slice().sort(
        (a, b) => new Date(a.data_partita) - new Date(b.data_partita)
    );
    const ratings = {};
    const timeline = new Map();

    const ensurePlayer = player => {
        if (!(player in ratings)) ratings[player] = ELO_INITIAL_RATING;
    };

    sortedMatches.forEach(match => {
        const redPlayers = [match.rosso_att, match.rosso_dif];
        const bluePlayers = [match.blu_att, match.blu_dif];
        [...redPlayers, ...bluePlayers].forEach(ensurePlayer);

        const before = { ...ratings };
        const redWins = match.gol_rosso > match.gol_blu;
        const blueWins = match.gol_blu > match.gol_rosso;

        if (redWins || blueWins) {
            const redOpponentRating = (
                before[match.blu_att] + before[match.blu_dif]
            ) / 2;
            const blueOpponentRating = (
                before[match.rosso_att] + before[match.rosso_dif]
            ) / 2;

            const updates = {};
            redPlayers.forEach(player => {
                const expected = 1 / (
                    1 + 10 ** ((redOpponentRating - before[player]) / 400)
                );
                const result = redWins ? 1 : 0;
                updates[player] = before[player] + ELO_K_FACTOR * (result - expected);
            });

            bluePlayers.forEach(player => {
                const expected = 1 / (
                    1 + 10 ** ((blueOpponentRating - before[player]) / 400)
                );
                const result = blueWins ? 1 : 0;
                updates[player] = before[player] + ELO_K_FACTOR * (result - expected);
            });

            Object.assign(ratings, updates);
        }
        const date = new Date(match.data_partita).toISOString().split('T')[0];
        timeline.set(date, { ...ratings });
    });

    return { ratings, timeline };
}

window.calculateEloRatings = calculateEloRatings;

// Function to calculate win/loss ratios and advanced statistics
async function calculateStatistics(matches) {
    if (!matches) {
        const matchesSnapshot = await db.collection('matches').get();
        matches = matchesSnapshot.docs.map(doc => doc.data());
    }

    const eloResult = calculateEloRatings(matches);
    let totalMatches = matches.length;
    let winsRosso = 0;
    let winsBlu = 0;

    // Statistiche per persona (vittorie e sconfitte)
    const playerStats = {}; // { nome: { attWin: n, attLoss: n, difWin: n, difLoss: n } }
    // Statistiche per combinazione squadra vincente e perdente
    const teamStats = {}; // { "Mario (A) & Luca (D)": { win: n, loss: n } }

    matches.forEach(match => {
        const rossoTeam = `${match.rosso_att} (A) & ${match.rosso_dif} (D)`;
        const bluTeam = `${match.blu_att} (A) & ${match.blu_dif} (D)`;

        // Inizializza squadre se non esistono
        if (!teamStats[rossoTeam]) teamStats[rossoTeam] = { win: 0, loss: 0 };
        if (!teamStats[bluTeam]) teamStats[bluTeam] = { win: 0, loss: 0 };

        // Inizializza giocatori se non esistono
        [match.rosso_att, match.rosso_dif, match.blu_att, match.blu_dif].forEach(player => {
            if (!playerStats[player]) playerStats[player] = { attWin: 0, attLoss: 0, difWin: 0, difLoss: 0 };
        });

        if (match.gol_rosso > match.gol_blu) {
            winsRosso++;
            teamStats[rossoTeam].win++;
            teamStats[bluTeam].loss++;

            playerStats[match.rosso_att].attWin++;
            playerStats[match.rosso_dif].difWin++;
            playerStats[match.blu_att].attLoss++;
            playerStats[match.blu_dif].difLoss++;
        } else if (match.gol_blu > match.gol_rosso) {
            winsBlu++;
            teamStats[bluTeam].win++;
            teamStats[rossoTeam].loss++;

            playerStats[match.blu_att].attWin++;
            playerStats[match.blu_dif].difWin++;
            playerStats[match.rosso_att].attLoss++;
            playerStats[match.rosso_dif].difLoss++;
        }
    });

    return {
        totalMatches,
        winsRosso,
        winsBlu,
        playerStats,
        teamStats,
        eloRatings: eloResult.ratings
    };
}

// Function to display statistics on the UI
async function displayStatistics(matches) {
    const stats = await calculateStatistics(matches);
    const statsContainer = document.getElementById('stats-display');
    if (!statsContainer) return;

    // Calcola ranking e percentuali
    const playerStatsArray = Object.entries(stats.playerStats).map(([player, roles]) => {
        const tot = roles.attWin + roles.attLoss + roles.difWin + roles.difLoss;
        const win = roles.attWin + roles.difWin;
        const loss = roles.attLoss + roles.difLoss;
        const winPerc = tot > 0 ? (win / tot) * 100 : 0;
        const lossPerc = tot > 0 ? (loss / tot) * 100 : 0;
        const elo = stats.eloRatings[player] || ELO_INITIAL_RATING;
        return {
            player,
            attWin: roles.attWin,
            attLoss: roles.attLoss,
            difWin: roles.difWin,
            difLoss: roles.difLoss,
            tot,
            win,
            loss,
            winPerc,
            lossPerc,
            elo,
            score: Math.round(elo)
        };
    });

    // Ordina per % vittorie decrescente
    playerStatsArray.sort((a, b) => b.winPerc - a.winPerc);

    // Colori medaglie più scuri
    const medalColors = {
        1: '#D6A800',   // oro scuro
        2: '#8a8a8a',   // argento scuro
        3: '#a97142'    // bronzo scuro
    };

    // Calcola ranking condiviso per giocatori (senza saltare numeri)
    let lastPercPlayer = null;
    let lastRankPlayer = 1;
    playerStatsArray.forEach((p, idx) => {
        if (lastPercPlayer === null || p.winPerc !== lastPercPlayer) {
            lastRankPlayer = idx + 1;
            lastPercPlayer = p.winPerc;
        }
        p.rank = lastRankPlayer;
    });

    const playerStatsTable = `
        <table>
            <thead>
                <tr>
                    <th>Ranking</th>
                    <th>Giocatore</th>
                    <th>Attacco V/S</th>
                    <th>Difesa V/S</th>
                    <th>Partite giocate</th>
                    <th>% Vittorie</th>
                </tr>
            </thead>
            <tbody>
                ${playerStatsArray.map(p => {
                    const color = medalColors[p.rank] ? `style="color:${medalColors[p.rank]};font-weight:bold"` : '';
                    return `<tr>
                        <td ${color}>${p.rank}</td>
                        <td ${color}>${p.player}</td>
                        <td ${color}>${p.attWin} / ${p.attLoss}</td>
                        <td ${color}>${p.difWin} / ${p.difLoss}</td>
                        <td ${color}>${p.tot}</td>
                        <td ${color}>${p.winPerc.toFixed(1)}%</td>
                    </tr>`;
                }).join('')}
            </tbody>
        </table>
    `;

    // Calcola array squadre con % vittorie e ranking condiviso
    const teamsArray = Object.entries(stats.teamStats).map(([team, stats]) => {
        const tot = stats.win + stats.loss;
        const perc = tot > 0 ? (stats.win / tot) * 100 : 0;
        return {
            team,
            win: stats.win,
            loss: stats.loss,
            perc
        };
    });

    // Ordina per % vittorie decrescente
    teamsArray.sort((a, b) => b.perc - a.perc);

    // Calcola ranking condiviso (senza saltare numeri, ranking sempre consecutivo)
    let lastPerc = null;
    let lastRank = 1;
    teamsArray.forEach((t, idx) => {
        if (lastPerc === null || t.perc !== lastPerc) {
            lastRank = idx + 1;
            lastPerc = t.perc;
        }
        t.rank = lastRank;
    });
    // Correggi ranking consecutivo (non saltare numeri dopo ranking condiviso)
    let currentRank = 1;
    for (let i = 0; i < teamsArray.length; i++) {
        if (i > 0 && teamsArray[i].perc !== teamsArray[i - 1].perc) {
            currentRank = i + 1;
        }
        teamsArray[i].rank = currentRank;
    }

    // Colori medaglie più scuri
    const medalColorsTeams = {
        1: '#D6A800',   // oro scuro
        2: '#8a8a8a',   // argento scuro
        3: '#a97142'    // bronzo scuro
    };

    const teamStatsTable = `
        <table>
            <thead>
                <tr>
                    <th>Ranking</th>
                    <th>Squadra (Attaccante & Difensore)</th>
                    <th>Vittorie</th>
                    <th>Sconfitte</th>
                    <th>Partite giocate</th>
                    <th>% Vittorie</th>
                </tr>
            </thead>
            <tbody>
                ${teamsArray.map(t => {
                    const color = medalColorsTeams[t.rank] ? `style="color:${medalColorsTeams[t.rank]};font-weight:bold"` : '';
                    const tot = t.win + t.loss;
                    return `<tr>
                        <td ${color}>${t.rank}</td>
                        <td ${color}>${t.team}</td>
                        <td ${color}>${t.win}</td>
                        <td ${color}>${t.loss}</td>
                        <td ${color}>${tot}</td>
                        <td ${color}>${t.perc.toFixed(1)}%</td>
                    </tr>`;
                }).join('')}
            </tbody>
        </table>
    `;

    // Funzioni di ordinamento
    const playerSorters = {
        vittorie: (a, b) => b.win - a.win,
        percentuale: (a, b) => b.winPerc - a.winPerc,
        punteggio: (a, b) => b.score - a.score
    };
    const teamSorters = {
        vittorie: (a, b) => b.win - a.win,
        percentuale: (a, b) => b.perc - a.perc,
        punteggio: (a, b) => b.score - a.score
    };

    playerStatsArray.forEach(p => {
        p.score = Math.round(stats.eloRatings[p.player] || ELO_INITIAL_RATING);
    });
    teamsArray.forEach(t => {
        const [attacker, defender] = t.team.split(' (A) & ');
        const defenderName = defender.replace(' (D)', '');
        const attackerElo = stats.eloRatings[attacker] || ELO_INITIAL_RATING;
        const defenderElo = stats.eloRatings[defenderName] || ELO_INITIAL_RATING;
        t.score = Math.round((attackerElo + defenderElo) / 2);
    });

    // Dropdown per ordinamento
    const playerSortSelect = `
        <label>Ordina giocatori per:
            <select id="player-sort">
                <option value="percentuale">Percentuale vittorie</option>
                <option value="vittorie">Numero vittorie</option>
                <option value="punteggio" selected>Elo</option>
            </select>
        </label>
    `;
    const teamSortSelect = `
        <label>Ordina squadre per:
            <select id="team-sort">
                <option value="percentuale">Percentuale vittorie</option>
                <option value="vittorie">Numero vittorie</option>
                <option value="punteggio" selected>Elo medio</option>
            </select>
        </label>
    `;

    // Funzione per generare la tabella giocatori
    function renderPlayerTable(sortKey = "punteggio") { // <-- default punteggio
        playerStatsArray.sort(playerSorters[sortKey]);
        let lastValue = null, lastRank = 1;
        playerStatsArray.forEach((p, idx) => {
            let value = sortKey === "percentuale" ? p.winPerc : sortKey === "vittorie" ? p.win : p.score;
            if (lastValue === null || value !== lastValue) {
                lastRank = idx + 1;
                lastValue = value;
            }
            p.rank = lastRank;
        });
        // Tabella
        return `
            <table>
                <thead>
                    <tr>
                        <th>Ranking</th>
                        <th>Giocatore</th>
                        <th>Attacco V/S</th>
                        <th>Difesa V/S</th>
                        <th>Partite giocate</th>
                        <th>% Vittorie</th>
                        <th>Elo</th>
                    </tr>
                </thead>
                <tbody>
                    ${playerStatsArray.map(p => {
                        const color = medalColors[p.rank] ? `style="color:${medalColors[p.rank]};font-weight:bold"` : '';
                        return `<tr>
                            <td ${color}>${p.rank}</td>
                            <td ${color}>${p.player}</td>
                            <td ${color}>${p.attWin} / ${p.attLoss}</td>
                            <td ${color}>${p.difWin} / ${p.difLoss}</td>
                            <td ${color}>${p.tot}</td>
                            <td ${color}>${p.winPerc.toFixed(1)}%</td>
                            <td ${color}>${p.score}</td>
                        </tr>`;
                    }).join('')}
                </tbody>
            </table>
        `;
    }

    // Funzione per generare la tabella squadre
    function renderTeamTable(sortKey = "punteggio") { // <-- default punteggio
        teamsArray.sort(teamSorters[sortKey]);
        let lastValue = null, lastRank = 1;
        teamsArray.forEach((t, idx) => {
            let value = sortKey === "percentuale" ? t.perc : sortKey === "vittorie" ? t.win : t.score;
            if (lastValue === null || value !== lastValue) {
                lastRank = idx + 1;
                lastValue = value;
            }
            t.rank = lastRank;
        });
        return `
            <table>
                <thead>
                    <tr>
                        <th>Ranking</th>
                        <th>Squadra (Attaccante & Difensore)</th>
                        <th>Vittorie</th>
                        <th>Sconfitte</th>
                        <th>Partite giocate</th>
                        <th>% Vittorie</th>
                        <th>Elo medio</th>
                    </tr>
                </thead>
                <tbody>
                    ${teamsArray.map(t => {
                        const color = medalColorsTeams[t.rank] ? `style="color:${medalColorsTeams[t.rank]};font-weight:bold"` : '';
                        const tot = t.win + t.loss;
                        return `<tr>
                            <td ${color}>${t.rank}</td>
                            <td ${color}>${t.team}</td>
                            <td ${color}>${t.win}</td>
                            <td ${color}>${t.loss}</td>
                            <td ${color}>${tot}</td>
                            <td ${color}>${t.perc.toFixed(1)}%</td>
                            <td ${color}>${t.score}</td>
                        </tr>`;
                    }).join('')}
                </tbody>
            </table>
        `;
    }

    // Inserisci i dropdown e le tabelle nel DOM + pulsante grafico + canvas nascosto
    statsContainer.innerHTML = `
        <p><strong>Partite Totali:</strong> ${stats.totalMatches}</p>
        <p><strong class="rosso">Vittorie Rossi:</strong> ${stats.winsRosso}</p>
        <p><strong class="blu">Vittorie Blu:</strong> ${stats.winsBlu}</p>
        <h3>Vittorie/Sconfitte per Giocatore</h3>
        ${playerSortSelect}
        <div id="player-table-wrap">${renderPlayerTable()}</div>

        <div style="margin-top:0.8em;">
          <button id="show-chart-btn" class="btn-primary" type="button">Mostra grafico</button>
        </div>

        <div id="players-chart-wrap" style="display:none;margin-top:1em;">
          <canvas id="players-chart" style="width:100%;height:360px;"></canvas>
        </div>

        <h3 style="margin-top:1.6em;">Classifica Squadre (combinazioni vincenti e perdenti)</h3>
        ${teamSortSelect}
        <div id="team-table-wrap">${renderTeamTable()}</div>
    `;

    // Eventi per i dropdown
    document.getElementById('player-sort').addEventListener('change', e => {
        document.getElementById('player-table-wrap').innerHTML = renderPlayerTable(e.target.value);
    });
    document.getElementById('team-sort').addEventListener('change', e => {
        document.getElementById('team-table-wrap').innerHTML = renderTeamTable(e.target.value);
    });

    // Costruisce serie cumulative Elo per ciascun giocatore giorno per giorno.
    function buildPlayerTimeSeries(matchesList) {
      const eloResult = calculateEloRatings(matchesList);
      const dates = Array.from(eloResult.timeline.keys()).sort();
      const players = Object.keys(eloResult.ratings).sort();
      const series = {};

      players.forEach(player => {
        series[player] = dates.map(date => (
          Math.round(eloResult.timeline.get(date)[player] || ELO_INITIAL_RATING)
        ));
      });

      return { labels: dates, players, series };
    }

    let chartInstance = null;

    function getChartThemeColors(theme) {
      const isDark = theme === 'dark';
      return {
        text: isDark ? '#e5e7eb' : '#475467',
        grid: isDark ? 'rgba(148, 163, 184, 0.18)' : 'rgba(71, 84, 103, 0.14)'
      };
    }

    function applyChartTheme(chart, theme) {
      if (!chart) return;
      const colors = getChartThemeColors(theme);
      chart.options.plugins.legend.labels.color = colors.text;
      chart.options.scales.x.ticks.color = colors.text;
      chart.options.scales.x.title.color = colors.text;
      chart.options.scales.x.grid.color = colors.grid;
      chart.options.scales.y.ticks.color = colors.text;
      chart.options.scales.y.title.color = colors.text;
      chart.options.scales.y.grid.color = colors.grid;
      chart.update();
    }

    if (!window.playersChartThemeBound) {
      window.playersChartThemeBound = true;
      window.addEventListener('themechange', event => {
        applyChartTheme(window.playersChartInstance, event.detail.theme);
      });
    }

    function renderPlayersChart(matchesList) {
      const ctx = document.getElementById('players-chart').getContext('2d');
      const ts = buildPlayerTimeSeries(matchesList);
      const chartColors = getChartThemeColors(
        document.documentElement.dataset.theme
      );
      const palette = [
        '#1976d2','#d32f2f','#ffa000','#388e3c','#7b1fa2','#f57c00','#1976d2','#455a64'
      ];
      const datasets = ts.players.map((p, idx) => ({
        label: p,
        data: ts.series[p],
        borderColor: palette[idx % palette.length],
        backgroundColor: palette[idx % palette.length] + '33',
        fill: false,
        tension: 0.15,
        pointRadius: 2
      }));

      // distruggi chart precedente se esiste
      if (window.playersChartInstance) {
        try { window.playersChartInstance.destroy(); } catch(e){/*ignore*/ }
      }
      if (chartInstance) {
        try { chartInstance.destroy(); } catch(e){/*ignore*/ }
      }

      chartInstance = new Chart(ctx, {
        type: 'line',
        data: {
          labels: ts.labels,
          datasets
        },
        options: {
          maintainAspectRatio: false,
          interaction: { mode: 'index', intersect: false },
          layout: { padding: { bottom: 28 } }, // spazio per le label ruotate
          plugins: {
            legend: {
              position: 'top',
              labels: { color: chartColors.text }
            },
            tooltip: { mode: 'index', intersect: false }
          },
          scales: {
            x: {
              ticks: {
                maxRotation: 45,
                minRotation: 45,
                autoSkip: true,
                color: chartColors.text
              },
              title: {
                display: true,
                text: 'Data',
                color: chartColors.text
              },
              grid: { color: chartColors.grid }
            },
            y: {
              ticks: { color: chartColors.text },
              title: {
                display: true,
                text: 'Elo cumulativo',
                color: chartColors.text
              },
              grid: { color: chartColors.grid },
              beginAtZero: false
            }
          }
        }
      });
      window.playersChartInstance = chartInstance;
    }

    // toggle sul pulsante
    const btn = document.getElementById('show-chart-btn');
    const wrap = document.getElementById('players-chart-wrap');
    if (btn) {
      btn.addEventListener('click', () => {
        if (!wrap) return;
        if (wrap.style.display === 'none' || wrap.style.display === '') {
          wrap.style.display = 'block';
          // renderizza usando le partite passate alla funzione; se non sono state passate, ricava da DB
          if (Array.isArray(matches)) {
            renderPlayersChart(matches);
          } else {
            // Recupera le partite da Supabase.
            db.collection('matches').orderBy('data_partita', 'asc').get().then(snapshot => {
              const all = snapshot.docs.map(d => d.data());
              renderPlayersChart(all);
            }).catch(err => console.error(err));
          }
          btn.textContent = 'Nascondi grafico';
        } else {
          wrap.style.display = 'none';
          btn.textContent = 'Mostra grafico';
        }
      });
    }

    // ...rest of displayStatistics...
}
