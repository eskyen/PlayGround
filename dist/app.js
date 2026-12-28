const canvas = document.getElementById('canvas');
const ctx = canvas.getContext('2d');
let keyCount = 49, startNote = 48, notes = [], mode = 'strict';
let playing = false, paused = false, strictLock = false;
let score = { hits: 0, miss: 0, combo: 0, maxCombo: 0 };
let elapsed = 0, lastTime = 0, audioCtx;
const names = ['C','C#','D','D#','E','F','F#','G','G#','A','A#','B'];
const BITMIDI = 'https://bitmidi.com';
let searchSongs = [], searchRequest = 0;

function resize() {
  const d = devicePixelRatio || 1, r = canvas.getBoundingClientRect();
  canvas.width = r.width * d; canvas.height = r.height * d;
  ctx.setTransform(d, 0, 0, d, 0, 0);
}
addEventListener('resize', resize);
resize();

function buildPiano() {
  const piano = document.getElementById('piano');
  piano.innerHTML = '';
  piano.style.setProperty('--count', keyCount);
  const white = [];
  for (let i = 0; i < keyCount; i++) {
    const n = startNote + i;
    if (!names[n % 12].includes('#')) white.push(n);
  }
  white.forEach(n => {
    const k = document.createElement('div');
    k.className = 'key white'; k.dataset.note = n;
    k.innerHTML = `<b>${names[n % 12]}</b><span>${n}</span>`;
    piano.appendChild(k);
  });
  for (let n = startNote; n < startNote + keyCount; n++) {
    if (names[n % 12].includes('#')) {
      const preceding = white.filter(x => x < n).length;
      const b = document.createElement('div');
      b.className = 'key black'; b.dataset.note = n;
      b.style.left = `${(preceding / white.length) * 100}%`;
      b.innerHTML = `<b>${names[n % 12]}</b>`;
      piano.appendChild(b);
    }
  }
  piano.querySelectorAll('.key').forEach(k => {
    const n = +k.dataset.note;
    k.addEventListener('pointerdown', e => {
      e.preventDefault(); e.stopPropagation();
      try { k.setPointerCapture(e.pointerId); } catch (_) {}
      pressNote(n);
    }, { passive: false });
    const release = e => { e.preventDefault(); releaseNote(n); };
    k.addEventListener('pointerup', release, { passive: false });
    k.addEventListener('pointercancel', release, { passive: false });
    k.addEventListener('lostpointercapture', () => releaseNote(n));
  });
}
buildPiano();

function resetScore() {
  score = { hits: 0, miss: 0, combo: 0, maxCombo: 0 };
  updateStats();
}
function updateStats() {
  const total = score.hits + score.miss;
  document.getElementById('accuracy').textContent = (total ? (score.hits / total * 100).toFixed(0) : 100) + '%';
  document.getElementById('combo').textContent = score.combo;
  document.getElementById('errors').textContent = score.miss;
}
function initAudio() {
  if (!audioCtx) audioCtx = new (window.AudioContext || window.webkitAudioContext)();
  if (audioCtx.state === 'suspended') audioCtx.resume();
}
function synth(n, d = .18) {
  initAudio();
  const o = audioCtx.createOscillator(), g = audioCtx.createGain(), f = audioCtx.createBiquadFilter();
  o.type = 'triangle'; o.frequency.value = 440 * Math.pow(2, (n - 69) / 12);
  f.type = 'lowpass'; f.frequency.value = 2400;
  g.gain.setValueAtTime(.0001, audioCtx.currentTime);
  g.gain.exponentialRampToValueAtTime(.16, audioCtx.currentTime + .015);
  g.gain.exponentialRampToValueAtTime(.0001, audioCtx.currentTime + d);
  o.connect(f).connect(g).connect(audioCtx.destination);
  o.start(); o.stop(audioCtx.currentTime + d + .02);
}
function xForNote(n) {
  const w = canvas.clientWidth;
  if (n < startNote || n >= startNote + keyCount) return null;
  return ((n - startNote + .5) / keyCount) * w;
}
function colForNote(n) { return n % 12 === 0 ? '#71e7ff' : '#9a84ff'; }
function roundRect(c, x, y, w, h, r) { c.beginPath(); c.roundRect(x, y, w, h, r); }
function draw() {
  const w = canvas.clientWidth, h = canvas.clientHeight;
  const pianoHeight = matchMedia('(max-width:760px)').matches ? 112 : 190;
  ctx.clearRect(0, 0, w, h);
  const speed = +document.getElementById('speed').value / 60;
  const hitY = h - pianoHeight;
  for (const n of notes) {
    if (n.hit || (n.miss && n.time + .7 < elapsed)) continue;
    const y = hitY - (n.time - elapsed) * speed * 70;
    if (y < -100 || y > hitY + 20) continue;
    const x = xForNote(n.note); if (x === null) continue;
    const ww = Math.max(w / keyCount * .82, 12);
    const nearHit = Math.abs(n.time - elapsed) < .34 && !n.hit && !n.miss;
    ctx.save(); ctx.shadowColor = nearHit ? '#ffbd66' : colForNote(n.note); ctx.shadowBlur = nearHit ? 28 : 12;
    ctx.fillStyle = n.hit ? '#66f0b1' : n.miss ? '#ff5575' : nearHit ? '#ffb15c' : colForNote(n.note);
    ctx.globalAlpha = .88; roundRect(ctx, x - ww / 2, y - 25, ww, Math.max(18, n.duration * speed * 70), 7); ctx.fill(); ctx.restore();
  }
  document.querySelectorAll('.key.target').forEach(k => k.classList.remove('target'));
  const current = notes.find(n => !n.hit && !n.miss && n.time >= elapsed - .34 && n.time <= elapsed + .34);
  if (current) document.querySelector(`.key[data-note="${current.note}"]`)?.classList.add('target');
}
function showToast(text, cls) {
  const el = document.getElementById('toast');
  el.textContent = text; el.className = 'toast show ' + cls;
  clearTimeout(showToast.t); showToast.t = setTimeout(() => { el.className = 'toast'; }, 1800);
}
function getNextUnresolved() { return notes.find(n => !n.hit && !n.miss); }
function pressNote(n) {
  n = +n; synth(n);
  const k = document.querySelector(`.key[data-note="${n}"]`);
  if (k) k.classList.add('active');
  let target = null, best = Infinity;
  for (const nt of notes) {
    if (nt.hit || nt.miss || nt.note !== n) continue;
    const d = Math.abs(nt.time - elapsed);
    if ((d < .34 || (paused && mode === 'strict' && strictLock && nt === getNextUnresolved())) && d < best) {
      best = d; target = nt;
    }
  }
  if (target) {
    target.hit = true; score.hits++; score.combo++;
    score.maxCombo = Math.max(score.maxCombo, score.combo);
    showToast(score.combo > 4 ? 'COMBO ' + score.combo : 'PERFECT', 'good');
    if (paused && mode === 'strict' && strictLock) { strictLock = false; paused = false; }
    updateStats(); checkFinished();
  } else {
    score.miss++; score.combo = 0;
    showToast('WRONG', 'bad'); updateStats();
    if (k) { k.classList.add('bad'); setTimeout(() => k.classList.remove('bad'), 220); }
    if (mode === 'strict' && playing) { paused = true; strictLock = true; }
  }
}
function releaseNote(n) {
  document.querySelector(`.key[data-note="${+n}"]`)?.classList.remove('active');
}
function updatePlayButton() {
  document.getElementById('playBtn').textContent = !playing ? '▶ PLAY' : paused ? (strictLock ? '⌛ ATTENDI' : '▶ RIPRENDI') : '❚❚ PAUSA';
}
function startPlayback() {
  initAudio();
  if (playing) {
    if (paused) {
      if (strictLock) { showToast('SUONA LA NOTA EVIDENZIATA', 'bad'); return; }
      paused = false;
    } else paused = true;
    updatePlayButton(); return;
  }
  if (!notes.length) { showToast('NESSUNA NOTA MIDI', 'bad'); return; }
  const firstNoteTime = notes[0]?.time || 0;
  elapsed = firstNoteTime - 1.5; lastTime = 0; playing = true; paused = false; strictLock = false;
  resetScore(); notes.forEach(n => { n.hit = false; n.miss = false; n.errorCounted = false; });
  updatePlayButton();
}
function stopPlayback() {
  playing = false; paused = false; strictLock = false; updatePlayButton();
}
function restartPlayback() {
  elapsed = (notes[0]?.time || 0) - 1.5; stopPlayback(); resetScore();
  notes.forEach(n => { n.hit = false; n.miss = false; n.errorCounted = false; });
}
function checkFinished() {
  if (!playing || !notes.length || notes.some(n => !n.hit && !n.miss)) return;
  finishSong();
}
function finishSong() {
  playing = false; paused = false; strictLock = false; updatePlayButton();
  const total = score.hits + score.miss;
  const accuracy = total ? score.hits / total * 100 : 100;
  const grade = accuracy >= 97 ? 'S' : accuracy >= 90 ? 'A' : accuracy >= 75 ? 'B' : accuracy >= 60 ? 'C' : 'D';
  const praise = accuracy >= 97 ? 'Incredibile! Una performance perfetta!' : accuracy >= 90 ? 'Fantastico! Hai suonato con grande precisione.' : accuracy >= 75 ? 'Ottimo lavoro, continua così!' : accuracy >= 60 ? 'Bel tentativo! Un altro giro e salirai di livello.' : 'Non mollare: la pratica rende perfetti!';
  document.getElementById('resultsGrade').textContent = grade;
  document.getElementById('resultsPraise').textContent = praise;
  document.getElementById('resultAccuracy').textContent = accuracy.toFixed(0) + '%';
  document.getElementById('resultCombo').textContent = score.maxCombo;
  document.getElementById('resultErrors').textContent = score.miss;
  document.getElementById('resultsDialog').showModal();
}
function loop(t) {
  if (!lastTime) lastTime = t;
  const dt = Math.min((t - lastTime) / 1000, .05); lastTime = t;
  if (playing && !paused) {
    elapsed += dt;
    for (const n of notes) {
      if (n.hit || n.miss || n.time - elapsed >= -.23) continue;
      if (mode === 'strict') {
        if (!n.errorCounted) { n.errorCounted = true; score.miss++; score.combo = 0; updateStats(); }
        paused = true; strictLock = true; showToast('ASPETTA — SUONA LA NOTA', 'bad'); break;
      }
      n.miss = true; score.miss++; score.combo = 0;
      showToast('MISSED', 'bad'); updateStats();
    }
    checkFinished();
  }
  draw(); requestAnimationFrame(loop);
}
requestAnimationFrame(loop);

function makeDemo() {
  const melody = [48,52,55,60,57,55,52,48,50,53,57,60,59,55,53,50];
  notes = melody.map((note, i) => ({ time: 2 + i * .55, duration: .28, note, hit: false, miss: false, errorCounted: false }));
  elapsed = 0; stopPlayback(); resetScore();
  document.getElementById('songName').textContent = 'Demo — Spark Melody';
  document.getElementById('songMeta').textContent = '16 note · generata nel browser';
}
makeDemo();

document.getElementById('playBtn').onclick = startPlayback;
document.getElementById('restartBtn').onclick = restartPlayback;
document.getElementById('demoBtn').onclick = makeDemo;
document.getElementById('settingsBtn').onclick = () => document.querySelector('.sidebar').classList.toggle('open');
document.getElementById('modeStrict').onclick = () => setMode('strict');
document.getElementById('modeFlow').onclick = () => setMode('flow');
function setMode(m) {
  mode = m;
  document.getElementById('modeStrict').classList.toggle('active', m === 'strict');
  document.getElementById('modeFlow').classList.toggle('active', m === 'flow');
  if (m === 'flow' && strictLock) { strictLock = false; paused = false; }
  updatePlayButton();
}
document.getElementById('keyCount').onchange = e => { keyCount = +e.target.value; buildPiano(); };
document.getElementById('octave').onchange = e => { startNote = +e.target.value; buildPiano(); };

// Computer keyboard fallback
const computerKeys = 'awsedftgyhujkolp';
addEventListener('keydown', e => {
  if (e.repeat || /INPUT|SELECT|TEXTAREA/.test(document.activeElement?.tagName)) return;
  const i = computerKeys.indexOf(e.key.toLowerCase());
  if (i >= 0 && i < keyCount) { e.preventDefault(); pressNote(startNote + i); }
});
addEventListener('keyup', e => {
  const i = computerKeys.indexOf(e.key.toLowerCase());
  if (i >= 0) releaseNote(startNote + i);
});

// Web MIDI input
if (navigator.requestMIDIAccess) {
  navigator.requestMIDIAccess().then(access => {
    function bind() {
      const inputs = [...access.inputs.values()];
      inputs.forEach(input => {
        input.onmidimessage = msg => {
          const [cmd, n, velocity] = msg.data;
          if ((cmd & 0xf0) === 0x90 && velocity > 0) pressNote(n);
          else if ((cmd & 0xf0) === 0x80 || ((cmd & 0xf0) === 0x90 && velocity === 0)) releaseNote(n);
        };
      });
      document.getElementById('midiStatus').textContent = inputs.length ? inputs[0].name : 'Nessun dispositivo MIDI';
      document.getElementById('dot').classList.toggle('on', inputs.length > 0);
    }
    bind(); access.onstatechange = bind;
  }).catch(() => {});
}

function loadMidiBuffer(buffer, title, sourceLabel) {
  if (!window.Midi) throw new Error('Parser MIDI non disponibile');
  const parsed = new Midi(buffer);
  const loaded = [];
  parsed.tracks.forEach(track => track.notes.forEach(x => loaded.push({
    time: x.time, duration: x.duration, note: x.midi, hit: false, miss: false, errorCounted: false
  })));
  loaded.sort((a, b) => a.time - b.time);
  if (!loaded.length) throw new Error('Il file MIDI non contiene note');
  const duration = loaded.reduce((longest, note) => Math.max(longest, note.time + note.duration), 0);
  if (loaded.length < 20) throw new Error('Il file MIDI contiene troppo poche note');
  if (duration < 30) throw new Error('Il brano MIDI dura meno di 30 secondi');
  notes = loaded; elapsed = 0; stopPlayback(); resetScore();
  const tempos = parsed.header.tempos.length;
  const durationLabel = `${Math.floor(duration / 60)}:${String(Math.floor(duration % 60)).padStart(2, '0')}`;
  document.getElementById('songName').textContent = title;
  document.getElementById('songMeta').textContent = `${loaded.length} note · ${durationLabel} · ${tempos || 1} tempo${sourceLabel ? ' · ' + sourceLabel : ''}`;
  document.getElementById('fileInput').value = '';
}
document.getElementById('fileInput').onchange = async e => {
  const file = e.target.files[0]; if (!file) return;
  try {
    loadMidiBuffer(await file.arrayBuffer(), file.name.replace(/\.midi?$/i, ''), 'file locale');
    showToast('BRANO CARICATO', 'good');
  } catch (err) { console.error(err); showToast('FORMATO NON VALIDO', 'bad'); }
};

const onlineDialog = document.getElementById('onlineSearchDialog');
const searchStatus = document.getElementById('searchStatus');
const searchResults = document.getElementById('searchResults');
document.getElementById('onlineSearchBtn').onclick = () => {
  if (typeof onlineDialog.showModal === 'function') onlineDialog.showModal();
  else onlineDialog.setAttribute('open', '');
  document.getElementById('onlineQuery').focus();
};
document.getElementById('closeSearchBtn').onclick = () => onlineDialog.close();
onlineDialog.addEventListener('click', e => { if (e.target === onlineDialog) onlineDialog.close(); });

const categoryTerms = {
  classical: /bach|beethoven|mozart|chopin|debussy|vivaldi|tchaikovsky|classical|sonata|symphony|piano concerto|liszt|handel|strauss|schubert/i,
  videogame: /game|video.?game|mario|zelda|pokemon|final fantasy|minecraft|sonic|undertale|tetris|halo|kirby|zelda|nintendo/i,
  film: /movie|film|soundtrack|theme|star wars|harry potter|disney|lord of the rings|pirates|hans zimmer|frozen|avengers|interstellar/i,
  pop: /pop|rock|queen|beatles|taylor swift|adele|coldplay|michael jackson|abba|madonna|radiohead|elvis|beyonce|bruno mars/i,
  jazz: /jazz|swing|blues|ella fitzgerald|miles davis|duke ellington|sinatra|take five|ragtime/i
};
function estimatedDifficulty(song) {
  const text = song.name || '';
  if (/beginner|easy|simple|simplified|easy piano/i.test(text)) return 'easy';
  if (/advanced|virtuoso|hard|difficult|concert|etude|étude/i.test(text)) return 'hard';
  if (/solo|piano|instrumental|theme|melody/i.test(text)) return 'medium';
  return 'medium';
}
function getFilteredSongs() {
  const category = document.getElementById('onlineCategory').value;
  const difficulty = document.getElementById('onlineDifficulty').value;
  return searchSongs.filter(song => {
    if (category && !categoryTerms[category]?.test(song.name || '')) return false;
    return !difficulty || estimatedDifficulty(song) === difficulty;
  });
}
function renderSearchResults() {
  searchResults.replaceChildren();
  const results = getFilteredSongs();
  if (!searchSongs.length) return;
  if (!results.length) {
    const empty = document.createElement('div'); empty.className = 'search-empty';
    empty.textContent = 'Nessun brano corrisponde ai filtri selezionati.'; searchResults.appendChild(empty); return;
  }
  results.forEach(song => {
    const button = document.createElement('button'); button.type = 'button'; button.className = 'search-result';
    const content = document.createElement('span'), title = document.createElement('b'), detail = document.createElement('small');
    title.textContent = (song.name || 'Brano MIDI').replace(/\.mid(i)?$/i, '');
    const noteCount = Number(song.noteCount || song.notesCount || 0);
    const duration = Number(song.duration || song.durationSeconds || 0);
    const facts = [song.source || 'Catalogo MIDI', song.license || 'licenza indicata alla fonte'];
    if (noteCount > 0) facts.push(`${noteCount.toLocaleString()} note`);
    if (duration > 0) facts.push(`${Math.round(duration / 60)}:${String(Math.floor(duration % 60)).padStart(2, '0')}`);
    facts.push(`difficoltà stimata ${estimatedDifficulty(song)}`);
    detail.textContent = facts.join(' · ');
    const action = document.createElement('em'); action.textContent = 'AVVIA →';
    content.append(title, detail); button.append(content, action);
    button.onclick = () => selectOnlineSong(song, button);
    searchResults.appendChild(button);
  });
}
document.getElementById('onlineCategory').onchange = renderSearchResults;
document.getElementById('onlineDifficulty').onchange = renderSearchResults;
document.getElementById('onlineSearchForm').addEventListener('submit', async e => {
  e.preventDefault();
  const query = document.getElementById('onlineQuery').value.trim();
  if (!query) return;
  const requestId = ++searchRequest;
  searchSongs = []; searchResults.replaceChildren();
  searchStatus.textContent = 'Ricerca nel catalogo MIDI…';
  try {
    const params = new URLSearchParams({ q: query, page: '0', pageSize: '30' });
    const response = await fetch(`/api/bitmidi/search?${params}`);
    if (!response.ok) throw new Error(`HTTP ${response.status}`);
    const payload = await response.json();
    if (requestId !== searchRequest) return;
    const result = payload.result || payload;
    searchSongs = Array.isArray(result.results) ? result.results : [];
    searchStatus.textContent = searchSongs.length
      ? `${payload.source || searchSongs[0].source || 'Catalogo MIDI'} · ${searchSongs.length} risultati reali — seleziona un brano per caricarlo`
      : 'Nessun brano reale corrispondente trovato. Prova il nome completo dell’artista o il titolo (ad es. “Bach”).';
    renderSearchResults();
  } catch (err) {
    if (requestId !== searchRequest) return;
    console.error(err);
    searchStatus.textContent = 'Ricerca non disponibile. Controlla la connessione e riprova.';
  }
});
async function selectOnlineSong(song, button) {
  if (!song.downloadUrl) { searchStatus.textContent = 'Questo risultato non ha un file MIDI disponibile.'; return; }
  const buttons = searchResults.querySelectorAll('button'); buttons.forEach(b => { b.disabled = true; });
  button.querySelector('em').textContent = 'CARICAMENTO…';
  searchStatus.textContent = 'Download e preparazione del brano MIDI…';
  try {
    let response;
    if (song.downloadUrl?.startsWith('/api/midi/download')) {
      response = await fetch(song.downloadUrl);
    } else {
      const url = new URL(song.downloadUrl, BITMIDI);
      if (url.origin !== BITMIDI || !/\.midi?$/i.test(url.pathname)) throw new Error('URL MIDI non valido');
      response = await fetch(`/api/bitmidi/download?url=${encodeURIComponent(url.pathname + url.search)}`);
    }
    if (!response.ok) throw new Error(`Download HTTP ${response.status}`);
    const buffer = await response.arrayBuffer();
    const attribution = [song.source || 'BitMidi', song.license].filter(Boolean).join(' · ');
    loadMidiBuffer(buffer, (song.name || 'Brano MIDI').replace(/\.mid(i)?$/i, ''), attribution);
    onlineDialog.close();
    startPlayback();
    showToast('BRANO AVVIATO · SUONA LE NOTE', 'good');
  } catch (err) {
    console.error(err);
    buttons.forEach(b => { b.disabled = false; });
    button.querySelector('em').textContent = 'RIPROVA →';
    searchStatus.textContent = `Impossibile caricare questo file MIDI: ${err.message || 'errore sconosciuto'}`;
  }
}

document.getElementById('resultsCloseBtn').onclick = () => document.getElementById('resultsDialog').close();
document.getElementById('resultsReplayBtn').onclick = () => {
  document.getElementById('resultsDialog').close(); restartPlayback(); startPlayback();
};
