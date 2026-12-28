const canvas=document.getElementById('canvas'),ctx=canvas.getContext('2d');
let keyCount=49,startNote=48,notes=[],falling=[],mode='strict',playing=false,paused=false;
let score={hits:0,miss:0,combo:0,maxCombo:0},elapsed=0,lastTime=0,audioCtx,activeKeys=new Set(),midiInput=null;
const names=['C','C#','D','D#','E','F','F#','G','G#','A','A#','B'];
function noteName(n){return names[n%12]+(Math.floor(n/12)-1)}
function resize(){const d=devicePixelRatio||1,r=canvas.getBoundingClientRect();canvas.width=r.width*d;canvas.height=r.height*d;ctx.setTransform(d,0,0,d,0,0)}
addEventListener('resize',resize);resize();
function buildPiano(){
 const piano=document.getElementById('piano');piano.innerHTML='';piano.style.setProperty('--count',keyCount);
 const white=[];for(let i=0;i<keyCount;i++){const n=startNote+i;if(!names[n%12].includes('#'))white.push(n)}
 piano.style.setProperty('--count',keyCount);
 white.forEach(n=>{const k=document.createElement('div');k.className='key white';k.dataset.note=n;k.innerHTML=`<b>${names[n%12]}</b><span>${n}</span>`;piano.appendChild(k)});
 for(let n=startNote;n<startNote+keyCount;n++){
   if(names[n%12].includes('#')){
     const preceding=white.filter(x=>x<n).length;
     const b=document.createElement('div');b.className='key black';b.dataset.note=n;
     b.style.left=`${(preceding/white.length)*100}%`;
     b.innerHTML=`<b>${names[n%12]}</b>`;piano.appendChild(b)
   }
 }
 piano.querySelectorAll('.key').forEach(k=>{
   const n=+k.dataset.note;
   k.addEventListener('pointerdown',e=>{e.preventDefault();e.stopPropagation();pressNote(n)}, {passive:false});
   k.addEventListener('pointerup',e=>{e.preventDefault();releaseNote(n)}, {passive:false});
 });
}
buildPiano();
function makeDemo(){
 const melody=[48,52,55,60,57,55,52,48,50,53,57,60,59,55,53,50];notes=[];
 melody.forEach((n,i)=>notes.push({time:2+i*.55,duration:.28,note:n,hit:false,miss:false}));
 document.getElementById('songName').textContent='Demo — Spark Melody';document.getElementById('songMeta').textContent='16 note · generata nel browser';elapsed=0;falling=[];resetScore();
}
makeDemo();
function resetScore(){score={hits:0,miss:0,combo:0,maxCombo:0};updateStats()}
function updateStats(){const total=score.hits+score.miss;document.getElementById('accuracy').textContent=(total?(score.hits/total*100).toFixed(0):100)+'%';document.getElementById('combo').textContent=score.combo;document.getElementById('errors').textContent=score.miss}
function initAudio(){if(!audioCtx)audioCtx=new(window.AudioContext||window.webkitAudioContext)();if(audioCtx.state==='suspended')audioCtx.resume()}
function synth(n,d=.18){initAudio();const o=audioCtx.createOscillator(),g=audioCtx.createGain(),f=audioCtx.createBiquadFilter();o.type='triangle';o.frequency.value=440*Math.pow(2,(n-69)/12);f.type='lowpass';f.frequency.value=2400;g.gain.setValueAtTime(.0001,audioCtx.currentTime);g.gain.exponentialRampToValueAtTime(.16,audioCtx.currentTime+.015);g.gain.exponentialRampToValueAtTime(.0001,audioCtx.currentTime+d);o.connect(f).connect(g).connect(audioCtx.destination);o.start();o.stop(audioCtx.currentTime+d+.02)}
function xForNote(n){const w=canvas.clientWidth,h=canvas.clientHeight;if(n<startNote||n>=startNote+keyCount)return null;return ((n-startNote+.5)/keyCount)*w}
function colForNote(n){const idx=n-startNote;return idx<0||idx>=keyCount?'#8d72ff':(idx%12===0?'#71e7ff':'#9a84ff')}
function draw(){
 const w=canvas.clientWidth,h=canvas.clientHeight;
 const pianoHeight=window.matchMedia('(max-width:760px)').matches?145:190;
 ctx.clearRect(0,0,w,h);
 const speed=+document.getElementById('speed').value/60;
 const hitY=h-pianoHeight;
 for(const n of notes){
  if(n.hit||(n.miss&&n.time+0.7<elapsed))continue;
  const y=hitY-(n.time-elapsed)*speed*70;
  if(y<-100||y>hitY+20)continue;
  const x=xForNote(n.note);if(x===null)continue;
  const ww=Math.max(w/keyCount*.82,12);
  const nearHit=Math.abs(n.time-elapsed)<.34&&!n.hit&&!n.miss;
  ctx.save();ctx.shadowColor=nearHit?'#ffbd66':colForNote(n.note);ctx.shadowBlur=nearHit?28:12;
  ctx.fillStyle=n.hit?'#66f0b1':n.miss?'#ff5575':(nearHit?'#ffb15c':colForNote(n.note));
  ctx.globalAlpha=n.hit?1:.88;roundRect(ctx,x-ww/2,y-25,ww,Math.max(18,n.duration*speed*70),7);ctx.fill();ctx.restore();
 }
 // Light only the unresolved note nearest to the hit line.
 document.querySelectorAll('.key.target').forEach(k=>k.classList.remove('target'));
 let current=null,currentDistance=Infinity;
 for(const n of notes){
   if(n.hit||n.miss||n.time<elapsed-.34||n.time>elapsed+.34)continue;
   const d=Math.abs(n.time-elapsed);
   if(d<currentDistance){current=n;currentDistance=d}
 }
 if(current){const k=document.querySelector(`.key[data-note="${current.note}"]`);if(k)k.classList.add('target')}
}
function roundRect(c,x,y,w,h,r){c.beginPath();c.roundRect(x,y,w,h,r)}
function loop(t){if(!lastTime)lastTime=t;const dt=Math.min((t-lastTime)/1000,.05);lastTime=t;if(playing&&!paused){elapsed+=dt;for(const n of notes){if(!n.hit&&!n.miss){const delta=n.time-elapsed;if(delta<-0.23){n.miss=true;score.miss++;score.combo=0;showToast('MISSED','bad');updateStats();if(mode==='strict'){paused=true;showToast('ASPETTA','bad')}}}}}draw();requestAnimationFrame(loop)}requestAnimationFrame(loop);
function showToast(text,cls){const el=document.getElementById('toast');el.textContent=text;el.className='toast show '+cls;clearTimeout(showToast.t);showToast.t=setTimeout(()=>el.className='toast',700)}
function pressNote(n){n=(+n);synth(n);activeKeys.add(n);const k=document.querySelector(`.key[data-note="${n}"]`);if(k){k.classList.add('active');setTimeout(()=>k.classList.remove('active'),150)}
 let target=null,best=Infinity;for(const nt of notes){if(!nt.hit&&!nt.miss){const d=Math.abs(nt.time-elapsed);if(nt.note===n&&d<.34&&d<best){best=d;target=nt}}}
 if(target){target.hit=true;score.hits++;score.combo++;score.maxCombo=Math.max(score.maxCombo,score.combo);showToast(score.combo>4?'COMBO '+score.combo:'PERFECT','good');updateStats();if(paused&&mode==='strict')paused=false}else{score.miss++;score.combo=0;showToast('WRONG','bad');updateStats();const k=document.querySelector(`.key[data-note="${n}"]`);if(k){k.classList.add('bad');setTimeout(()=>k.classList.remove('bad'),220)}}
}
function releaseNote(n){activeKeys.delete(+n)}
function startPlayback(){initAudio();if(playing){playing=false;paused=false;document.getElementById('playBtn').textContent='▶ PLAY';return}elapsed=0;lastTime=0;playing=true;paused=false;resetScore();for(const n of notes){n.hit=false;n.miss=false}document.getElementById('playBtn').textContent='❚❚ PAUSA'}
document.getElementById('playBtn').onclick=startPlayback;
document.getElementById('restartBtn').onclick=()=>{elapsed=0;playing=false;paused=false;resetScore();for(const n of notes){n.hit=false;n.miss=false}document.getElementById('playBtn').textContent='▶ PLAY'};
document.getElementById('demoBtn').onclick=makeDemo;
document.getElementById('settingsBtn').onclick=()=>{
 const sidebar=document.querySelector('.sidebar');
 sidebar.classList.toggle('open');
};
const onlineDialog=document.getElementById('onlineSearchDialog');
document.getElementById('onlineSearchBtn').onclick=()=>{
 if(typeof onlineDialog.showModal==='function')onlineDialog.showModal();
 else onlineDialog.setAttribute('open','');
 document.getElementById('onlineQuery').focus();
};
document.getElementById('closeSearchBtn').onclick=()=>onlineDialog.close();
onlineDialog.addEventListener('click',e=>{if(e.target===onlineDialog)onlineDialog.close()});
document.getElementById('onlineSearchForm').addEventListener('submit',e=>{
 e.preventDefault();
 const query=[document.getElementById('onlineQuery').value.trim(),document.getElementById('onlineCategory').value,document.getElementById('onlineDifficulty').value,'MIDI file download'].filter(Boolean).join(' ');
 window.open('https://duckduckgo.com/?q='+encodeURIComponent(query),'_blank','noopener,noreferrer');
 onlineDialog.close();
});
document.getElementById('modeStrict').onclick=()=>setMode('strict');document.getElementById('modeFlow').onclick=()=>setMode('flow');
function setMode(m){mode=m;document.getElementById('modeStrict').classList.toggle('active',m==='strict');document.getElementById('modeFlow').classList.toggle('active',m==='flow');paused=false}
document.getElementById('keyCount').onchange=e=>{keyCount=+e.target.value;buildPiano();};document.getElementById('octave').onchange=e=>{startNote=+e.target.value;buildPiano()};
// Computer keyboard fallback
const keys='awsedftgyhujkolp';addEventListener('keydown',e=>{if(e.repeat)return;const i=keys.indexOf(e.key.toLowerCase());if(i>=0&&i<keyCount)pressNote(startNote+i)});addEventListener('keyup',e=>{const i=keys.indexOf(e.key.toLowerCase());if(i>=0)releaseNote(startNote+i)});
// Web MIDI
if(navigator.requestMIDIAccess)navigator.requestMIDIAccess().then(access=>{function bind(){access.inputs.forEach(input=>{midiInput=input;input.onmidimessage=msg=>{const [cmd,n,v]=msg.data;if((cmd&0xf0)===0x90&&v>0)pressNote(n);else if((cmd&0xf0)===0x80||(cmd&0xf0)===0x90&&v===0)releaseNote(n)}});const list=[...access.inputs.values()];if(list.length){document.getElementById('midiStatus').textContent=list[0].name;document.getElementById('dot').classList.add('on')}}bind();access.onstatechange=bind}).catch(()=>{});
// MIDI file parser
document.getElementById('fileInput').onchange=async e=>{const f=e.target.files[0];if(!f)return;try{const buf=await f.arrayBuffer();let parsed=null;if(window.Midi)parsed=new Midi(buf);if(!parsed)throw new Error('Parser MIDI non disponibile');notes=[];parsed.tracks.forEach(track=>track.notes.forEach(x=>notes.push({time:x.time,duration:x.duration,note:x.midi,hit:false,miss:false})));notes.sort((a,b)=>a.time-b.time);elapsed=0;playing=false;paused=false;resetScore();document.getElementById('songName').textContent=f.name.replace(/\.mid(?:i)?$/i,'');document.getElementById('songMeta').textContent=notes.length+' note · '+parsed.header.tempos.length+' tempo';document.getElementById('playBtn').textContent='▶ PLAY'}catch(err){showToast('FORMATO NON VALIDO','bad')}};
