"use strict";
const KEY = "estudos-bnb-fgv-v1";
const LETTERS = ["A","B","C","D","E"];
let state = load();
let view = {name:"home"};
let quiz = null; // {kind:'module'|'errors'|'simulado'|'subject', moduleId, subjectId, items:[{mid,qi,perm?}], idx, answers:[], startedAt, timerId, limitMs}

// Trava de rolagem dos overlays (histórico e Configurações).
// Só overflow:hidden no body vaza no Chrome/Android: o fundo continua
// rolando atrás da gaveta. A técnica confiável é fixar o body na posição
// atual (top negativo) e restaurar a rolagem exata ao fechar. Donos em
// conjunto permitem trocar histórico -> Configurações sem destravar no meio.
const pageScrollLock = {owners:new Set(), x:0, y:0, htmlStyle:null, bodyStyle:null};
function pageScrollLocked(){ return pageScrollLock.owners.size > 0; }
function currentScrollY(){ return pageScrollLocked() ? pageScrollLock.y : (window.scrollY||0); }
function lockPageScroll(owner){
  if(pageScrollLock.owners.has(owner)) return;
  if(!pageScrollLocked()){
    const html = document.documentElement, body = document.body;
    pageScrollLock.x = window.scrollX||0;
    pageScrollLock.y = window.scrollY||0;
    pageScrollLock.htmlStyle = {overflow:html.style.overflow, overscrollBehavior:html.style.overscrollBehavior};
    pageScrollLock.bodyStyle = {position:body.style.position, top:body.style.top, left:body.style.left,
      right:body.style.right, width:body.style.width, overflow:body.style.overflow,
      overscrollBehavior:body.style.overscrollBehavior};
    html.classList.add("overlay-open");
    body.classList.add("overlay-open");
    html.style.overflow = "hidden";
    html.style.overscrollBehavior = "none";
    body.style.position = "fixed";
    body.style.top = `-${pageScrollLock.y}px`;
    body.style.left = `-${pageScrollLock.x}px`;
    body.style.right = "0";
    body.style.width = "100%";
    body.style.overflow = "hidden";
    body.style.overscrollBehavior = "none";
  }
  pageScrollLock.owners.add(owner);
}
function unlockPageScroll(owner){
  if(!pageScrollLock.owners.delete(owner) || pageScrollLocked()) return;
  const html = document.documentElement, body = document.body;
  const hs = pageScrollLock.htmlStyle || {}, bs = pageScrollLock.bodyStyle || {};
  html.classList.remove("overlay-open");
  body.classList.remove("overlay-open");
  html.style.overflow = hs.overflow||"";
  html.style.overscrollBehavior = hs.overscrollBehavior||"";
  body.style.position = bs.position||"";
  body.style.top = bs.top||"";
  body.style.left = bs.left||"";
  body.style.right = bs.right||"";
  body.style.width = bs.width||"";
  body.style.overflow = bs.overflow||"";
  body.style.overscrollBehavior = bs.overscrollBehavior||"";
  pageScrollLock.htmlStyle = null;
  pageScrollLock.bodyStyle = null;
  window.scrollTo(pageScrollLock.x, pageScrollLock.y);
}

function load(){
  try{ const s = JSON.parse(localStorage.getItem(KEY)); if(s && s.modules){
    s.session = s.session || null; s.audio = s.audio || {}; s.watchedVideos = s.watchedVideos || [];
    s.subjectSims = s.subjectSims || {}; s.simHistory = Array.isArray(s.simHistory) ? s.simHistory : [];
    s.lessonOpen = normalizeLessonOpen(s.lessonOpen);
    s.updatedAt = s.updatedAt || 0;
    delete s.theme; delete s.themeAt; // modo claro removido: ignora tema salvo antigo
    return s;
  }}catch(e){}
  return {modules:{}, errors:[], simulado:null, subjectSims:{}, simHistory:[], days:[], session:null, audio:{}, watchedVideos:[], lessonOpen:{}, updatedAt:0};
}
function save(){
  try{ localStorage.setItem(KEY, JSON.stringify(state)); }catch(e){}
  scheduleSync();
}
// --- Persistência exata da sessão (retomar de onde parou) ---
function quizElapsedMs(){
  if(!quiz) return 0;
  return (quiz.baseElapsed||0) + (quiz.startedAt ? Date.now()-quiz.startedAt : 0);
}
function snapshotSession(){
  const prev = state.session || {};
  state.session = {
    view: view,
    scrollY: Math.round(currentScrollY()),
    lesson: prev.lesson ?? null,
    quiz: quiz ? {kind:quiz.kind, moduleId:quiz.moduleId||null, subjectId:quiz.subjectId||null,
      items:quiz.items, idx:quiz.idx, answers:quiz.answers,
      elapsedMs:Math.round(quizElapsedMs()), limitMs:quiz.limitMs||null} : null,
    result: prev.result || null,
    savedAt: Date.now()
  };
  state.updatedAt = Date.now();
  const audio = document.getElementById("pod");
  if(audio && view.name==="module"){
    state.audio = state.audio || {};
    state.audio[view.id] = {t: audio.ended ? 0 : (audio.currentTime||0), rate: audio.playbackRate||1};
  }
  save();
}
let scrollSaveAt = 0;
window.addEventListener("scroll", ()=>{
  if(pageScrollLocked()) return; // fundo travado: não salvar rolagem do overlay
  const now = Date.now();
  if(now-scrollSaveAt < 400) return;
  scrollSaveAt = now;
  // lição aberta = última lição cujo topo já passou da tela
  const lessons = document.querySelectorAll(".lesson");
  if(lessons.length && state.session){
    let current = 0;
    lessons.forEach((el,i)=>{ if(el.getBoundingClientRect().top <= 120) current = i; });
    state.session.lesson = current;
  }
  snapshotSession();
}, {passive:true});
document.addEventListener("visibilitychange", ()=>{ if(document.visibilityState==="hidden") snapshotSession(); });
window.addEventListener("pagehide", snapshotSession);
window.addEventListener("beforeunload", snapshotSession);
function touchDay(){
  const today = new Date().toISOString().slice(0,10);
  if(!state.days.includes(today)){ state.days.push(today); save(); }
}
function modState(id){ return state.modules[id] || {best:0, done:false, attempts:0}; }
function isUnlocked(i){ return i===0 || modState(MODULES[i-1].id).done; }
function allDone(){ return MODULES.every(m=>modState(m.id).done); }
// Lições recolhíveis em acordeão único: estado por fase (array de
// booleanos) com no máximo uma aberta. Estado antigo, sem o campo, abre só
// a primeira lição; estado antigo com várias abertas mantém só a primeira
// aberta. Nenhuma aberta também é permitido.
function normalizeLessonOpen(value){
  const out = {};
  if(!value || typeof value !== "object" || Array.isArray(value)) return out;
  MODULES.forEach(m=>{
    if(Array.isArray(value[m.id])){
      const firstOpen = value[m.id].findIndex(v=>v === true);
      out[m.id] = m.lessons.map((_,i)=>i === firstOpen);
    }
  });
  return out;
}
function lessonOpenState(m){
  state.lessonOpen = normalizeLessonOpen(state.lessonOpen);
  if(!Object.prototype.hasOwnProperty.call(state.lessonOpen, m.id))
    state.lessonOpen[m.id] = m.lessons.map((_,i)=>i===0);
  return state.lessonOpen[m.id];
}
function wireLessons(m){
  app.querySelectorAll("[data-lesson-toggle]").forEach(btn=>{
    btn.addEventListener("click", ()=>{
      const i = Number(btn.dataset.lessonToggle);
      const card = btn.closest(".lesson");
      const body = document.getElementById(`lesson-body-${i}`);
      if(!card || !body || !m.lessons[i]) return;
      const openState = lessonOpenState(m);
      const willOpen = !openState[i];
      // Vídeo tocando numa lição que vai fechar: fecha o player junto,
      // para o som não continuar com a lição recolhida.
      if(typeof activeVideo !== "undefined" && activeVideo && activeVideo.item){
        const activeLesson = activeVideo.item.closest(".lesson");
        if(activeLesson && !(willOpen && activeLesson === card)) closeActiveVideo();
      }
      // Acordeão único: abrir uma fecha as outras da mesma fase;
      // clicar na aberta fecha ela (todas recolhidas é permitido).
      m.lessons.forEach((_,j)=>{ openState[j] = willOpen && j === i; });
      app.querySelectorAll("[data-lesson-toggle]").forEach(otherBtn=>{
        const j = Number(otherBtn.dataset.lessonToggle);
        const otherCard = otherBtn.closest(".lesson");
        const otherBody = document.getElementById(`lesson-body-${j}`);
        if(!otherCard || !otherBody) return;
        otherCard.classList.toggle("open", openState[j]);
        otherBtn.setAttribute("aria-expanded", openState[j] ? "true" : "false");
        otherBody.setAttribute("aria-hidden", openState[j] ? "false" : "true");
        if("inert" in otherBody) otherBody.inert = !openState[j];
      });
      snapshotSession();
    });
  });
}
function esc(s){ return s.replace(/[&<>"']/g, c=>({"&":"&amp;","<":"&lt;",">":"&gt;",'"':"&quot;","'":"&#39;"}[c])); }
/* Ícones Lucide (lucide.dev) — open source, licença ISC. SVG embutido para funcionar offline. */
const ICONS = {
  "route": '<circle cx="6" cy="19" r="3"/><path d="M9 19h8.5a3.5 3.5 0 0 0 0-7h-11a3.5 3.5 0 0 1 0-7H15"/><circle cx="18" cy="5" r="3"/>',
  "book-x": '<path d="M4 19.5v-15A2.5 2.5 0 0 1 6.5 2H20v20H6.5a2.5 2.5 0 0 1 0-5H20"/><path d="m9.5 9.5 5 5"/><path d="m14.5 9.5-5 5"/>',
  "timer": '<line x1="10" x2="14" y1="2" y2="2"/><line x1="12" x2="15" y1="14" y2="11"/><circle cx="12" cy="14" r="8"/>',
  "download": '<path d="M12 15V3"/><path d="M21 15v4a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2v-4"/><path d="m7 10 5 5 5-5"/>',
  "flame": '<path d="M12 3q1 4 4 6.5t3 5.5a1 1 0 0 1-14 0 5 5 0 0 1 1-3 1 1 0 0 0 5 0c0-2-1.5-3-1.5-5q0-2 2.5-4"/>',
  "megaphone": '<path d="m3 11 18-5v12L3 14v-3z"/><path d="M11.6 16.8a3 3 0 1 1-5.8-1.6"/>',
  "check": '<path d="M20 6 9 17l-5-5"/>',
  "lock": '<rect width="18" height="11" x="3" y="11" rx="2" ry="2"/><path d="M7 11V7a5 5 0 0 1 10 0v4"/>',
  "chevron-right": '<path d="m9 18 6-6-6-6"/>',
  "chevron-down": '<path d="m6 9 6 6 6-6"/>',
  "chevron-up": '<path d="m18 15-6-6-6 6"/>',
  "arrow-left": '<path d="m12 19-7-7 7-7"/><path d="M19 12H5"/>',
  "headphones": '<path d="M3 14h3a2 2 0 0 1 2 2v3a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2z"/><path d="M21 14h-3a2 2 0 0 0-2 2v3a2 2 0 0 0 2 2h1a2 2 0 0 0 2-2z"/><path d="M3 14v-3a9 9 0 0 1 18 0v3"/>',
  "play": '<path d="M5 5a2 2 0 0 1 3.008-1.728l11.997 6.998a2 2 0 0 1 .003 3.458l-12 7A2 2 0 0 1 5 19z"/>',
  "pause": '<rect x="6" y="4" width="4" height="16" rx="1"/><rect x="14" y="4" width="4" height="16" rx="1"/>',
  "rotate-ccw": '<path d="M3 12a9 9 0 1 0 9-9 9.75 9.75 0 0 0-6.74 2.74L3 8"/><path d="M3 3v5h5"/>',
  "rotate-cw": '<path d="M21 12a9 9 0 1 1-9-9c2.52 0 4.93 1 6.74 2.74L21 8"/><path d="M21 3v5h-5"/>',
  "gauge": '<path d="m12 14 4-4"/><path d="M3.34 19a10 10 0 1 1 17.32 0"/>',
  "book-open": '<path d="M12 7v14"/><path d="M3 18a1 1 0 0 1-1-1V4a1 1 0 0 1 1-1h5a4 4 0 0 1 4 4 4 4 0 0 1 4-4h5a1 1 0 0 1 1 1v13a1 1 0 0 1-1 1h-6a3 3 0 0 0-3 3 3 3 0 0 0-3-3z"/>',
  "lightbulb": '<path d="M15 14c.2-1 .7-1.7 1.5-2.5 1-.9 1.5-2.2 1.5-3.5A6 6 0 0 0 6 8c0 1 .2 2.2 1.5 3.5.7.7 1.3 1.5 1.5 2.5"/><path d="M9 18h6"/><path d="M10 22h4"/>',
  "list-checks": '<path d="M3 17 5 19 9 15"/><path d="M3 7l2 2 4-4"/><path d="M13 6h8"/><path d="M13 12h8"/><path d="M13 18h8"/>',
  "circle-check": '<circle cx="12" cy="12" r="10"/><path d="m16 9-5.5 5.5L8 12"/>',
  "circle-x": '<circle cx="12" cy="12" r="10"/><path d="m15 9-6 6"/><path d="m9 9 6 6"/>',
  "trophy": '<path d="M6 9H4.5a2.5 2.5 0 0 1 0-5H6"/><path d="M18 9h1.5a2.5 2.5 0 0 0 0-5H18"/><path d="M4 22h16"/><path d="M10 14.66V17c0 .55-.47.98-.97 1.21C7.85 18.75 7 20.24 7 22"/><path d="M14 14.66V17c0 .55.47.98.97 1.21C16.15 18.75 17 20.24 17 22"/><path d="M18 2H6v7a6 6 0 0 0 12 0V2Z"/>',
  "target": '<circle cx="12" cy="12" r="10"/><circle cx="12" cy="12" r="6"/><circle cx="12" cy="12" r="2"/>',
  "clock": '<circle cx="12" cy="12" r="10"/><path d="M12 6v6l4 2"/>',
  "refresh-cw": '<path d="M3 12a9 9 0 0 1 9-9 9.75 9.75 0 0 1 6.74 2.74L21 8"/><path d="M21 3v5h-5"/><path d="M21 12a9 9 0 0 1-9 9 9.75 9.75 0 0 1-6.74-2.74L3 16"/><path d="M8 16H3v5"/>',
  "cloud": '<path d="M17.5 19H9a7 7 0 1 1 6.71-9h1.79a4.5 4.5 0 1 1 0 9Z"/>',
  "copy": '<rect width="14" height="14" x="8" y="8" rx="2" ry="2"/><path d="M4 16c-1.1 0-2-.9-2-2V4c0-1.1.9-2 2-2h10c1.1 0 2 .9 2 2"/>',
  "maximize": '<path d="M8 3H5a2 2 0 0 0-2 2v3"/><path d="M21 8V5a2 2 0 0 0-2-2h-3"/><path d="M3 16v3a2 2 0 0 0 2 2h3"/><path d="M16 21h3a2 2 0 0 0 2-2v-3"/>',
  "minimize": '<path d="M8 3v3a2 2 0 0 1-2 2H3"/><path d="M21 8h-3a2 2 0 0 1-2-2V3"/><path d="M3 16h3a2 2 0 0 1 2 2v3"/><path d="M16 21v-3a2 2 0 0 1 2-2h3"/>',
  "settings": '<path d="M12.22 2h-.44a2 2 0 0 0-2 2v.18a2 2 0 0 1-1 1.73l-.43.25a2 2 0 0 1-2 0l-.15-.08a2 2 0 0 0-2.73.73l-.22.38a2 2 0 0 0 .73 2.73l.15.1a2 2 0 0 1 1 1.72v.51a2 2 0 0 1-1 1.74l-.15.09a2 2 0 0 0-.73 2.73l.22.38a2 2 0 0 0 2.73.73l.15-.08a2 2 0 0 1 2 0l.43.25a2 2 0 0 1 1 1.73V20a2 2 0 0 0 2 2h.44a2 2 0 0 0 2-2v-.18a2 2 0 0 1 1-1.73l.43-.25a2 2 0 0 1 2 0l.15.08a2 2 0 0 0 2.73-.73l.22-.39a2 2 0 0 0-.73-2.73l-.15-.08a2 2 0 0 1-1-1.74v-.5a2 2 0 0 1 1-1.74l.15-.09a2 2 0 0 0 .73-2.73l-.22-.38a2 2 0 0 0-2.73-.73l-.15.08a2 2 0 0 1-2 0l-.43-.25a2 2 0 0 1-1-1.73V4a2 2 0 0 0-2-2z"/><circle cx="12" cy="12" r="3"/>',
  "landmark": '<line x1="3" x2="21" y1="22" y2="22"/><line x1="6" x2="6" y1="18" y2="11"/><line x1="10" x2="10" y1="18" y2="11"/><line x1="14" x2="14" y1="18" y2="11"/><line x1="18" x2="18" y1="18" y2="11"/><polygon points="12 2 20 7 4 7"/>',
  "languages": '<path d="m5 8 6 6"/><path d="m4 14 6-6 2-3"/><path d="M2 5h12"/><path d="M7 2h1"/><path d="m22 22-5-10-5 10"/><path d="M14 18h6"/>',
  "calculator": '<rect width="16" height="20" x="4" y="2" rx="2"/><line x1="8" x2="16" y1="6" y2="6"/><line x1="16" x2="16" y1="14" y2="18"/><path d="M16 10h.01"/><path d="M12 10h.01"/><path d="M8 10h.01"/><path d="M12 14h.01"/><path d="M8 14h.01"/><path d="M12 18h.01"/><path d="M8 18h.01"/>',
  "cpu": '<rect x="4" y="4" width="16" height="16" rx="2"/><rect x="9" y="9" width="6" height="6"/><path d="M15 2v2"/><path d="M15 20v2"/><path d="M2 15h2"/><path d="M2 9h2"/><path d="M20 15h2"/><path d="M20 9h2"/><path d="M9 2v2"/><path d="M9 20v2"/>',
  "panel-left": '<rect width="18" height="18" x="3" y="3" rx="2"/><path d="M9 3v18"/>',
  "history": '<path d="M3 12a9 9 0 1 0 9-9 9.75 9.75 0 0 0-6.74 2.74L3 8"/><path d="M3 3v5h5"/><path d="M12 7v5l4 2"/>',
  "calendar-days": '<path d="M8 2v4"/><path d="M16 2v4"/><rect width="18" height="18" x="3" y="4" rx="2"/><path d="M3 10h18"/><path d="M8 14h.01"/><path d="M12 14h.01"/><path d="M16 14h.01"/><path d="M8 18h.01"/><path d="M12 18h.01"/>',
  "clapperboard": '<path d="M20.2 6 3 11l-.9-2.4c-.3-1.1.3-2.2 1.3-2.5l13.5-4c1.1-.3 2.2.3 2.5 1.3Z"/><path d="m6.2 5.3 3.1 3.9"/><path d="m12.4 3.4 3.1 4"/><path d="M3 11h18v8a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2Z"/>'
};
function ic(name, size){
  const s = size || 20;
  return `<svg class="lic" width="${s}" height="${s}" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">${ICONS[name]||""}</svg>`;
}
const app = document.getElementById("app");

// Simulado por matéria: treino rápido com o banco existente das fases,
// questões e alternativas embaralhadas, cronômetro regressivo e gabarito
// comentado só ao final (ritmo de prova: 10 questões em 25 minutos).
const SUBJECT_SIMS = [
  {id:"bancarios", name:"Conhecimentos Bancários", modules:["m1","m2","m3","m4"], icon:"landmark", detail:"Fases 1 a 4"},
  {id:"portugues", name:"Língua Portuguesa", modules:["m5"], icon:"languages", detail:"Fase 5"},
  {id:"matematica", name:"Matemática e Lógica", modules:["m6"], icon:"calculator", detail:"Fase 6"},
  {id:"ti", name:"TI e Competências Digitais", modules:["m7"], icon:"cpu", detail:"Fase 7"}
];
const SUBJECT_QUESTIONS = 10;
const SUBJECT_LIMIT_MS = 25*60*1000;
function subjectSim(id){ return SUBJECT_SIMS.find(x=>x.id===id) || null; }
function shuffled(arr){
  const a = arr.slice();
  for(let i=a.length-1;i>0;i--){ const j=Math.floor(Math.random()*(i+1)); [a[i],a[j]]=[a[j],a[i]]; }
  return a;
}

// Banco de questões: as 10 originais de cada fase são as da trilha;
// extraQuestions (fases 1 a 3 e 5 a 7) só entram nos simulados, para refazer
// várias vezes sem repetir sempre o mesmo conjunto. qi >= 10 aponta para
// o banco extra, sem mudar desbloqueio, progresso nem estado salvo.
function moduleQuestions(m, includeExtra){
  return includeExtra ? m.questions.concat(m.extraQuestions||[]) : m.questions;
}
function questionAt(mid, qi){
  const m = MODULES.find(x=>x.id===mid);
  if(!m) return null;
  return qi < m.questions.length ? m.questions[qi] : (m.extraQuestions||[])[qi-m.questions.length];
}
function subjectPoolSize(subj){
  return subj.modules.reduce((n,mid)=>{
    const m = MODULES.find(x=>x.id===mid);
    return n + (m ? moduleQuestions(m,true).length : 0);
  },0);
}

function setNav(name){
  document.querySelectorAll(".nav-btn").forEach(b=>b.classList.toggle("active", b.dataset.nav===name));
}
document.querySelectorAll(".nav-btn").forEach(b=>b.addEventListener("click",()=>{
  stopTimer();
  if(b.dataset.nav==="home") renderHome();
  else if(b.dataset.nav==="errors") renderErrors();
  else renderSimuladoHome();
}));

function renderHome(){
  view={name:"home"}; setNav("home"); touchDay(); if(state.session) state.session.result=null;
  const doneCount = MODULES.filter(m=>modState(m.id).done).length;
  const pct = Math.round(doneCount/MODULES.length*100);
  const next = MODULES.find((m,i)=>isUnlocked(i)&&!modState(m.id).done);
  let html = `<section class="hero"><h1>Sua trilha pro Banco do Nordeste</h1>
    <p>7 fases só do essencial, questões inéditas no estilo FGV, podcast de professor em cada fase e simulado no final. A fase seguinte desbloqueia com 60% de acertos.</p>
    <div class="progress-wrap"><div class="progress-label"><span>${doneCount} de ${MODULES.length} fases concluídas</span><span>${pct}%</span></div>
    <div class="progress"><div style="width:${pct}%"></div></div></div>
    <p class="days-line">${ic("flame",20)} ${state.days.length} dia(s) de estudo registrados</p></section>`;
  MODULES.forEach((m,i)=>{
    const st = modState(m.id), unlocked = isUnlocked(i);
    const cls = st.done ? "done" : (unlocked ? "current" : "locked");
    const icon = st.done ? ic("check",24) : (unlocked ? m.num : ic("lock",22));
    const sub = st.done ? `Concluída · melhor resultado ${st.best}%` :
      unlocked ? `${m.subject} · 3 lições · podcast · 10 questões` :
      `Conclua a fase ${m.num-1} com 60% para desbloquear`;
    html += `<button class="module-card ${cls}" style="--i:${i}" data-module="${m.id}" ${unlocked?"":"disabled"}>
      <span class="module-num">${icon}</span>
      <span class="module-info"><strong>Fase ${m.num} — ${esc(m.title)}</strong><span>${sub}</span>
      ${m.num<=3 ? '<span class="badge priority">Prioridade</span>' : m.num===4 ? '<span class="badge essential">Essencial</span>' : ""}${next && next.id===m.id ? '<span class="badge">Continue aqui</span>' : ""}${st.done?'<span class="badge done">Desbloqueou a próxima</span>':""}
      </span>${unlocked ? '<span class="card-chevron">' + ic("chevron-right",22) + '</span>' : ""}</button>`;
  });
  html += `<button class="module-card ${allDone()?"current":"locked"}" style="--i:${MODULES.length}" id="simCard" ${allDone()?"":"disabled"}>
    <span class="module-num">${allDone()?ic("timer",24):ic("lock",22)}</span>
    <span class="module-info"><strong>Simulado final</strong><span>${allDone()?"20 questões misturadas, cronometrado, resultado por matéria":"Conclua as 7 fases para desbloquear"}</span></span></button>`;
  app.innerHTML = html;
  app.querySelectorAll("[data-module]").forEach(b=>b.addEventListener("click",()=>renderModule(b.dataset.module)));
  const sim = document.getElementById("simCard");
  if(sim && allDone()) sim.addEventListener("click", renderSimuladoHome);
  window.scrollTo(0,0); snapshotSession();
}

function fmtTime(s){
  if(!isFinite(s)) return "0:00";
  s = Math.max(0, Math.floor(s));
  return Math.floor(s/60)+":"+String(s%60).padStart(2,"0");
}


function renderModule(id, restoreScroll){
  const m = MODULES.find(x=>x.id===id);
  view={name:"module", id}; setNav("home");
  const st = modState(id);
  let html = `<button class="back" id="backBtn">${ic("arrow-left",20)} Voltar à trilha</button>
    <h2 class="section">Fase ${m.num} — ${esc(m.title)}</h2>
    <div class="player"><div class="player-head-text"><h3>${ic("headphones",22)} Podcast da fase</h3><p>${esc(m.podcastTitle)} · voz de professor</p></div>
      <div class="pod-mic-stage" aria-hidden="true"><div class="pod-mic-bench"></div><div class="pod-mic-spill"></div><img class="pod-mic-reflection" src="assets/microfone-rgb.webp" alt="" loading="lazy" decoding="async"><img class="pod-mic-img" src="assets/microfone-rgb.webp" alt="" loading="lazy" decoding="async"><div class="pod-mic-halo"></div><div class="pod-mic-rgb"></div></div>
      <audio id="pod" src="${m.podcast}" preload="metadata"></audio>
      <div class="player-controls">
        <button class="small-btn skip-btn" id="back15" aria-label="Voltar 15 segundos">${ic("rotate-ccw",20)} 15s</button>
        <button class="play-btn" id="playBtn" aria-label="Ouvir podcast">${ic("play",32)}</button>
        <button class="small-btn skip-btn" id="fwd15" aria-label="Avançar 15 segundos">15s ${ic("rotate-cw",20)}</button>
      </div>
      <input class="seek" id="seek" type="range" min="0" max="100" value="0" aria-label="Progresso do podcast">
      <div class="times"><span id="cur">0:00</span><span id="dur">0:00</span></div>
      <div class="speeds"><span class="speed-label">${ic("gauge",20)} Velocidade</span>${[0.75,1,1.25].map(v=>`<button class="small-btn speed ${v===1?"active":""}" data-speed="${v}">${String(v).replace(".",",")}x</button>`).join("")}</div>
    </div>`;
  const phaseVideos = moduleVideos(m);
  if(phaseVideos.length){
    const seenPhase = phaseVideos.filter(v=>(state.watchedVideos||[]).includes(v.id)).length;
    html += `<p class="videos-phase-note">${ic("clapperboard",18)} Vídeos curtos dentro de cada lição, por assunto${seenPhase?` — você já assistiu ${seenPhase} de ${phaseVideos.length} nesta fase`:""}.</p>`;
  }
  const openLessons = lessonOpenState(m);
  m.lessons.forEach((l,i)=>{
    const open = !!openLessons[i];
    html += `<article class="lesson${open?" open":""}" id="lesson-${i}">
      <h3><button class="lesson-toggle" type="button" data-lesson-toggle="${i}" aria-expanded="${open}" aria-controls="lesson-body-${i}">
        <span class="lesson-title">${ic("book-open",22)}<span>Lição ${i+1} — ${esc(l.t)}</span></span>
        <span class="lesson-chevron" aria-hidden="true">${ic("chevron-down",22)}</span>
      </button></h3>
      <div class="lesson-body" id="lesson-body-${i}" aria-hidden="${!open}"${open?"":" inert"}>
        <div class="lesson-body-inner"><p>${esc(l.r)}</p>
        <div class="macete">${ic("lightbulb",20)}<div><strong>Macete:</strong> ${esc(l.m)}</div></div>
        <p class="exemplo"><strong>Exemplo:</strong> ${esc(l.e)}</p>
        ${lessonVideosSection(l)}</div>
      </div></article>`;
  });
  html += `<button class="cta" id="startQuiz">${ic("list-checks",24)} ${st.done?"Refazer as 10 questões":"Responder as 10 questões da fase"}</button>
    <p style="color:var(--muted);line-height:1.5">Questões inéditas no estilo FGV, com gabarito comentado. Acerte pelo menos 60% para desbloquear a próxima fase.${st.best?` Seu melhor resultado: ${st.best}%.`:""}</p>`;
  app.innerHTML = html;
  document.getElementById("backBtn").addEventListener("click", renderHome);
  document.getElementById("startQuiz").addEventListener("click", ()=>startQuiz("module", id));
  wireLessons(m);
  wirePlayer(id);
  wireVideos();
  if(restoreScroll){ requestAnimationFrame(()=>window.scrollTo(0, restoreScroll)); }
  else { window.scrollTo(0,0); if(state.session) state.session.lesson=null; snapshotSession(); }
}

// Vídeos oficiais do Banco Central (série "Pílulas É DA SUA CONTA", YouTube).
// Embed youtube-nocookie preguiçoso: miniatura + play; o iframe só carrega ao
// tocar, sem baixar/re-hospedar arquivo do BC. Precisa de internet.
function videoCardHTML(v, seen){
  return `<div class="video-item" data-video-item="${v.id}">
      <button class="video-card" data-video="${v.id}" data-title="${esc(v.t)}" aria-label="Assistir: ${esc(v.t)}">
        <span class="video-thumb"><img src="https://img.youtube.com/vi/${v.id}/hqdefault.jpg" alt="" loading="lazy">
        <span class="video-play">${ic("play",26)}</span>
        ${seen?`<span class="video-seen">${ic("check",16)} Assistido</span>`:""}</span>
        <span class="video-title">${esc(v.t)}${v.c?`<span class="video-channel">${esc(v.c)}${v.d?` · ${esc(v.d)}`:""}</span>`:""}</span>
      </button></div>`;
}
function moduleVideos(m){
  return (m.lessons||[]).flatMap(l=>l.videos||[]);
}
function lessonVideosSection(l){
  const videos = l.videos || [];
  if(!videos.length) return "";
  const watched = state.watchedVideos || [];
  const pending = videos.filter(v=>!watched.includes(v.id));
  const seen = videos.filter(v=>watched.includes(v.id));
  let html = `<section class="videos lesson-videos"><h4>${ic("clapperboard",20)} Vídeos desta lição</h4>
    <p class="videos-note">Vídeos curtos sobre este assunto, de canais oficiais e educacionais. Precisam de internet para tocar.${l.vn?` ${esc(l.vn)}`:""}${seen.length?` Você já assistiu ${seen.length} de ${videos.length} desta lição.`:""}</p>`;
  if(pending.length){
    html += `<div class="video-list">` + pending.map(v=>videoCardHTML(v,false)).join("") + `</div>`;
  } else {
    html += `<p class="videos-done">${ic("trophy",20)} Parabéns! Você assistiu todos os vídeos desta lição.</p>`;
  }
  if(seen.length){
    html += `<button class="watched-toggle" data-watched-toggle aria-expanded="false">
        <span>${ic("check",18)} Assistidos (${seen.length})</span>
        <span class="watched-chevron">${ic("chevron-down",20)}</span>
      </button>
      <div class="watched-group"><div class="video-list">` +
      seen.map(v=>videoCardHTML(v,true)).join("") + `</div></div>`;
  }
  html += `</section>`;
  return html;
}
// Um vídeo por vez: guarda o player aberto para fechar ao abrir outro.
let activeVideo = null;
function closeActiveVideo(exceptItem){
  if(!activeVideo) return;
  if(exceptItem && activeVideo.item === exceptItem) return;
  const current = activeVideo;
  activeVideo = null;
  if(current.item.isConnected) current.close();
}
function wireVideos(root){
  (root||app).querySelectorAll("[data-watched-toggle]").forEach(btn=>{
    if(btn.dataset.wired) return;
    btn.dataset.wired = "1";
    btn.addEventListener("click", ()=>{
      const group = btn.nextElementSibling;
      const open = group.classList.toggle("open");
      btn.setAttribute("aria-expanded", open ? "true" : "false");
      btn.querySelector(".watched-chevron").innerHTML = ic(open ? "chevron-up" : "chevron-down", 20);
    });
  });
  (root||app).querySelectorAll("[data-video]").forEach(btn=>btn.addEventListener("click", ()=>{
    const id = btn.dataset.video, title = btn.dataset.title;
    const item = btn.closest("[data-video-item]");
    if(!item) return;
    closeActiveVideo(item);
    const pod = document.getElementById("pod");
    if(pod && !pod.paused){ pod.pause(); const pb=document.getElementById("playBtn"); if(pb) pb.innerHTML=ic("play",32); }
    // Player limpo a pedido do Antônio: só o vídeo e play/pause ao tocar.
    // controls=0 esconde barra/CC/engrenagem; rel=0 + voltar à miniatura no
    // fim evitam sugestões; cc_load_policy=0 sem legenda automática.
    const params = "autoplay=1&controls=0&rel=0&modestbranding=1&iv_load_policy=3&cc_load_policy=0&disablekb=1&fs=0&playsinline=1&enablejsapi=1";
    item.innerHTML = `<div class="video-embed">
        <iframe src="https://www.youtube-nocookie.com/embed/${id}?${params}" title="${esc(title)} — Banco Central do Brasil" loading="lazy" allow="accelerometer; autoplay; encrypted-media; fullscreen" referrerpolicy="strict-origin-when-cross-origin"></iframe>
        <div class="video-cover" hidden><img src="https://img.youtube.com/vi/${id}/hqdefault.jpg" alt=""><span class="video-cover-play">${ic("play",30)}</span></div>
        <button class="video-toggle" aria-label="Pausar vídeo"><span class="video-toggle-icon">${ic("pause",34)}</span></button>
        <div class="video-progress" role="slider" tabindex="0" aria-label="Progresso do vídeo" aria-valuemin="0" aria-valuemax="100" aria-valuenow="0">
          <span class="video-time video-time-cur">0:00</span>
          <span class="video-progress-track"><span class="video-progress-fill"></span><span class="video-progress-thumb"></span></span>
          <span class="video-time video-time-dur">0:00</span>
        </div>
        <button class="video-fs" aria-label="Aumentar a tela">${ic("maximize",18)}</button>
      </div>
      <p class="video-title playing">${esc(title)}</p>`;
    state.watchedVideos = state.watchedVideos || [];
    if(!state.watchedVideos.includes(id)){ state.watchedVideos.push(id); save(); }
    snapshotSession();
    const iframe = item.querySelector("iframe");
    const toggle = item.querySelector(".video-toggle");
    const icon = item.querySelector(".video-toggle-icon");
    const embed = item.querySelector(".video-embed");
    const cover = item.querySelector(".video-cover");
    const fsBtn = item.querySelector(".video-fs");
    const progress = item.querySelector(".video-progress");
    const progressFill = item.querySelector(".video-progress-fill");
    const progressThumb = item.querySelector(".video-progress-thumb");
    const timeCur = item.querySelector(".video-time-cur");
    const timeDur = item.querySelector(".video-time-dur");
    let playing = true, flashTimer = null;
    // Barra de progresso arrastável: posição/duração vêm do infoDelivery do
    // player; entre uma atualização e outra, estima pelo relógio local.
    let vidDuration = 0, vidBaseTime = 0, vidBaseStamp = Date.now(), scrubbing = false, scrubTime = 0;
    const paintProgress = t=>{
      const ratio = vidDuration > 0 ? Math.min(1, Math.max(0, t / vidDuration)) : 0;
      progressFill.style.width = (ratio*100) + "%";
      progressThumb.style.left = (ratio*100) + "%";
      timeCur.textContent = fmtTime(t);
      timeDur.textContent = fmtTime(vidDuration);
      progress.setAttribute("aria-valuenow", String(Math.round(ratio*100)));
      progress.setAttribute("aria-valuetext", fmtTime(t) + " de " + fmtTime(vidDuration));
    };
    const currentVidTime = ()=> scrubbing ? scrubTime
      : Math.min(vidDuration || Infinity, vidBaseTime + (playing ? (Date.now()-vidBaseStamp)/1000 : 0));
    const progressTimer = setInterval(()=>{ if(!scrubbing) paintProgress(currentVidTime()); }, 250);
    // Pausado: cobre o player com a miniatura + play, escondendo o overlay
    // de sugestões/logo do YouTube. Tocando: nada por cima.
    const setPausedUI = paused=>{ cover.hidden = !paused; };
    fsBtn.addEventListener("click", e=>{
      e.stopPropagation(); e.preventDefault();
      if(document.fullscreenElement || document.webkitFullscreenElement){
        (document.exitFullscreen || document.webkitExitFullscreen).call(document);
      } else {
        const req = embed.requestFullscreen || embed.webkitRequestFullscreen;
        if(req){ const p = req.call(embed); if(p && p.catch) p.catch(()=>{}); }
      }
    });
    const onFsChange = ()=>{
      const fs = document.fullscreenElement === embed || document.webkitFullscreenElement === embed;
      fsBtn.innerHTML = ic(fs ? "minimize" : "maximize", 18);
      fsBtn.setAttribute("aria-label", fs ? "Sair da tela cheia" : "Aumentar a tela");
    };
    document.addEventListener("fullscreenchange", onFsChange);
    document.addEventListener("webkitfullscreenchange", onFsChange);
    const flash = name=>{
      icon.innerHTML = ic(name,34);
      icon.classList.remove("show"); void icon.offsetWidth; icon.classList.add("show");
      clearTimeout(flashTimer);
      flashTimer = setTimeout(()=>{ if(playing) icon.classList.remove("show"); }, 600);
    };
    const command = (func, args)=>{
      try{ iframe.contentWindow.postMessage(JSON.stringify({event:"command",func,args:args===undefined?"":args}), "https://www.youtube-nocookie.com"); }catch(e){}
    };
    // Arrastar/tocar na barra busca o ponto, com prévia durante o arrasto e
    // seek ao soltar; stopPropagation para não disparar o play/pause.
    const seekFromEvent = e=>{
      const track = progress.querySelector(".video-progress-track");
      const rect = track.getBoundingClientRect();
      const ratio = rect.width > 0 ? Math.min(1, Math.max(0, (e.clientX-rect.left)/rect.width)) : 0;
      return ratio * vidDuration;
    };
    progress.addEventListener("pointerdown", e=>{
      e.stopPropagation(); e.preventDefault();
      if(!vidDuration) return;
      scrubbing = true;
      try{ progress.setPointerCapture(e.pointerId); }catch(err){}
      scrubTime = seekFromEvent(e);
      paintProgress(scrubTime);
    });
    progress.addEventListener("pointermove", e=>{
      if(!scrubbing) return;
      e.stopPropagation(); e.preventDefault();
      scrubTime = seekFromEvent(e);
      paintProgress(scrubTime);
    });
    const endScrub = e=>{
      if(!scrubbing) return;
      e.stopPropagation(); e.preventDefault();
      scrubTime = seekFromEvent(e);
      scrubbing = false;
      vidBaseTime = scrubTime; vidBaseStamp = Date.now();
      command("seekTo", [scrubTime, true]);
      paintProgress(scrubTime);
    };
    progress.addEventListener("pointerup", endScrub);
    progress.addEventListener("pointercancel", endScrub);
    progress.addEventListener("click", e=>{ e.stopPropagation(); e.preventDefault(); });
    progress.addEventListener("keydown", e=>{
      if(!vidDuration) return;
      let target = null;
      if(e.key === "ArrowRight") target = currentVidTime() + 5;
      else if(e.key === "ArrowLeft") target = currentVidTime() - 5;
      else if(e.key === "Home") target = 0;
      else if(e.key === "End") target = vidDuration;
      if(target === null) return;
      e.preventDefault(); e.stopPropagation();
      target = Math.min(vidDuration, Math.max(0, target));
      vidBaseTime = target; vidBaseStamp = Date.now();
      command("seekTo", [target, true]);
      paintProgress(target);
    });
    flash("pause");
    toggle.addEventListener("click", ()=>{
      vidBaseTime = currentVidTime(); vidBaseStamp = Date.now();
      playing = !playing;
      command(playing ? "playVideo" : "pauseVideo");
      toggle.setAttribute("aria-label", playing ? "Pausar vídeo" : "Continuar vídeo");
      setPausedUI(!playing);
      flash(playing ? "play" : "pause");
      if(!playing){ clearTimeout(flashTimer); icon.classList.remove("show"); }
    });
    // Escuta o estado do player: ao terminar, volta pra miniatura (sem tela
    // de sugestões do YouTube) mantendo o selo Assistido.
    const onMsg = e=>{
      if(!/youtube(-nocookie)?\.com$/.test(new URL(e.origin).hostname)) return;
      if(e.source !== iframe.contentWindow) return;
      let data; try{ data = typeof e.data==="string" ? JSON.parse(e.data) : e.data; }catch(err){ return; }
      const info = data && data.info ? data.info : {};
      if(typeof info.duration === "number" && info.duration > 0) vidDuration = info.duration;
      if(typeof info.currentTime === "number" && !scrubbing){
        vidBaseTime = info.currentTime; vidBaseStamp = Date.now();
        paintProgress(info.currentTime);
      }
      const st = typeof info.playerState==="number" ? info.playerState : null;
      if(st===0){ finishThis(); } else if(st===1){ playing=true; vidBaseStamp=Date.now(); setPausedUI(false); toggle.setAttribute("aria-label","Pausar vídeo"); }
      else if(st===2){ playing=false; vidBaseTime=currentVidTime(); vidBaseStamp=Date.now(); setPausedUI(true); icon.classList.remove("show"); toggle.setAttribute("aria-label","Continuar vídeo"); }
    };
    // Fecha este player e volta pra miniatura (selo Assistido mantido).
    const closeThis = ()=>{
      window.removeEventListener("message", onMsg);
      document.removeEventListener("fullscreenchange", onFsChange);
      document.removeEventListener("webkitfullscreenchange", onFsChange);
      clearTimeout(flashTimer);
      clearInterval(progressTimer);
      if((document.fullscreenElement === embed || document.webkitFullscreenElement === embed) && document.exitFullscreen) document.exitFullscreen().catch(()=>{});
      if(activeVideo && activeVideo.item === item) activeVideo = null;
      item.innerHTML = videoCardHTML({id:id, t:title}, (state.watchedVideos||[]).includes(id))
        .replace(/^<div class="video-item"[^>]*>/, "").replace(/<\/div>$/, "");
      wireVideos(item);
    };
    // Terminou: some imediatamente da lista de não assistidos (recolhe +
    // fade ~350ms), o próximo sobe pro lugar dele e ele entra no grupo
    // recolhido "Assistidos". Replay de já assistido só volta à miniatura.
    let finishing = false;
    const finishThis = ()=>{
      if(finishing) return;
      finishing = true;
      const section = item.closest(".videos");
      const inWatched = !!item.closest(".watched-group");
      if(!section || inWatched){ closeThis(); return; }
      window.removeEventListener("message", onMsg);
      document.removeEventListener("fullscreenchange", onFsChange);
      document.removeEventListener("webkitfullscreenchange", onFsChange);
      clearTimeout(flashTimer);
      clearInterval(progressTimer);
      if((document.fullscreenElement === embed || document.webkitFullscreenElement === embed) && document.exitFullscreen) document.exitFullscreen().catch(()=>{});
      if(activeVideo && activeVideo.item === item) activeVideo = null;
      const pendingList = item.parentElement;
      const settle = ()=>{
        // Move o card (já com selo Assistido) pro grupo recolhido.
        item.classList.remove("leaving");
        item.removeAttribute("style");
        item.innerHTML = videoCardHTML({id:id, t:title}, true)
          .replace(/^<div class="video-item"[^>]*>/, "").replace(/<\/div>$/, "");
        let group = section.querySelector(".watched-group");
        if(!group){
          const toggleBtn = document.createElement("button");
          toggleBtn.className = "watched-toggle";
          toggleBtn.setAttribute("data-watched-toggle", "");
          toggleBtn.setAttribute("aria-expanded", "false");
          toggleBtn.innerHTML = `<span>${ic("check",18)} Assistidos (0)</span><span class="watched-chevron">${ic("chevron-down",20)}</span>`;
          group = document.createElement("div");
          group.className = "watched-group";
          group.innerHTML = `<div class="video-list"></div>`;
          section.appendChild(toggleBtn);
          section.appendChild(group);
          wireVideos(section);
        }
        group.querySelector(".video-list").appendChild(item);
        wireVideos(item);
        // Atualiza contador do grupo e da nota da seção.
        const seenCount = group.querySelectorAll("[data-video-item]").length;
        const total = section.querySelectorAll("[data-video-item]").length;
        const label = section.querySelector("[data-watched-toggle] > span:first-child");
        if(label) label.innerHTML = `${ic("check",18)} Assistidos (${seenCount})`;
        const note = section.querySelector(".videos-note");
        if(note) note.textContent = note.textContent.replace(/ Você já assistiu \d+ de \d+ desta lição\.$/, "") + ` Você já assistiu ${seenCount} de ${total} desta lição.`;
        // Contador da fase (todas as lições) também atualiza na hora.
        const phaseNote = document.querySelector(".videos-phase-note");
        if(phaseNote){
          const phaseTotal = document.querySelectorAll(".lesson-videos [data-video-item]").length;
          const phaseSeen = document.querySelectorAll(".lesson-videos .watched-group [data-video-item]").length;
          phaseNote.innerHTML = `${ic("clapperboard",18)} Vídeos curtos dentro de cada lição, por assunto — você já assistiu ${phaseSeen} de ${phaseTotal} nesta fase.`;
        }
        // Último não assistido: mostra o parabéns no lugar da lista.
        if(pendingList && !pendingList.querySelector("[data-video-item]")){
          const done = document.createElement("p");
          done.className = "videos-done";
          done.innerHTML = `${ic("trophy",20)} Parabéns! Você assistiu todos os vídeos desta lição.`;
          pendingList.replaceWith(done);
        }
      };
      const reduced = window.matchMedia && window.matchMedia("(prefers-reduced-motion: reduce)").matches;
      if(reduced){ settle(); return; }
      try{
        item.style.height = item.offsetHeight + "px";
        item.classList.add("leaving");
        requestAnimationFrame(()=>requestAnimationFrame(()=>{
          item.style.height = "0px";
          item.style.opacity = "0";
          item.style.marginBottom = "-12px";
        }));
        let doneOnce = false;
        const finish = ()=>{ if(doneOnce) return; doneOnce = true; settle(); };
        item.addEventListener("transitionend", e=>{ if(e.propertyName === "height") finish(); }, {once:true});
        setTimeout(finish, 420); // se a animação falhar, remove direto
      }catch(e){ settle(); }
    };
    activeVideo = {item:item, close:closeThis};
    window.addEventListener("message", onMsg);
    iframe.addEventListener("load", ()=>{
      try{ iframe.contentWindow.postMessage(JSON.stringify({event:"listening",id:id,channel:"widget"}), "https://www.youtube-nocookie.com"); }catch(e){}
    });
  }));
}

function wirePlayer(moduleId){
  const audio = document.getElementById("pod");
  const play = document.getElementById("playBtn");
  const seek = document.getElementById("seek");
  const cur = document.getElementById("cur"), dur = document.getElementById("dur");
  play.addEventListener("click", ()=>{
    if(audio.paused){ const pr=audio.play(); if(pr&&pr.catch)pr.catch(()=>{}); play.innerHTML=ic("pause",32); play.setAttribute("aria-label","Pausar podcast"); }
    else { audio.pause(); play.innerHTML=ic("play",32); play.setAttribute("aria-label","Ouvir podcast"); }
  });
  const savedAudio = (state.audio||{})[moduleId] || {};
  const savedRate = [0.75,1,1.25].includes(savedAudio.rate) ? savedAudio.rate : 1;
  audio.playbackRate = savedRate;
  document.querySelectorAll(".speed").forEach(x=>x.classList.toggle("active", parseFloat(x.dataset.speed)===savedRate));
  audio.addEventListener("loadedmetadata", ()=>{
    dur.textContent = fmtTime(audio.duration);
    if(savedAudio.t && savedAudio.t > 1 && savedAudio.t < audio.duration-1){
      audio.currentTime = savedAudio.t;
      cur.textContent = fmtTime(audio.currentTime);
      seek.value = audio.currentTime/audio.duration*100;
    }
  });
  let audioSaveAt = 0;
  audio.addEventListener("timeupdate", ()=>{
    cur.textContent = fmtTime(audio.currentTime);
    if(audio.duration) seek.value = audio.currentTime/audio.duration*100;
    const now = Date.now();
    if(now-audioSaveAt > 2000){ audioSaveAt = now; snapshotSession(); }
  });
  audio.addEventListener("pause", snapshotSession);
  audio.addEventListener("ended", ()=>{ play.innerHTML=ic("play",32); play.setAttribute("aria-label","Ouvir podcast"); snapshotSession(); });
  seek.addEventListener("input", ()=>{ if(audio.duration){ audio.currentTime = seek.value/100*audio.duration; snapshotSession(); } });
  document.getElementById("back15").addEventListener("click", ()=>{ audio.currentTime = Math.max(0, audio.currentTime-15); });
  document.getElementById("fwd15").addEventListener("click", ()=>{ audio.currentTime = Math.min(audio.duration||0, audio.currentTime+15); });
  document.querySelectorAll(".speed").forEach(b=>b.addEventListener("click", ()=>{
    audio.playbackRate = parseFloat(b.dataset.speed);
    document.querySelectorAll(".speed").forEach(x=>x.classList.toggle("active", x===b));
    snapshotSession();
  }));
}

function startQuiz(kind, moduleId, subjectId){
  const saved = state.session && state.session.quiz;
  if(saved && saved.kind===kind && (saved.moduleId||null)===(moduleId||null) &&
     (saved.subjectId||null)===(subjectId||null) && saved.answers.length < saved.items.length){
    quiz = {kind:saved.kind, moduleId:saved.moduleId, subjectId:saved.subjectId||null, items:saved.items, idx:saved.idx,
      answers:saved.answers, baseElapsed:saved.elapsedMs||0, startedAt:Date.now(), timerId:null,
      limitMs:saved.limitMs||null};
    view = {name:"quiz"}; renderQuestion(); startSimTimer(); snapshotSession(); return;
  }
  let items = [];
  if(kind==="module"){
    const m = MODULES.find(x=>x.id===moduleId);
    items = m.questions.map((_,qi)=>({mid:moduleId, qi}));
  } else if(kind==="errors"){
    items = state.errors.map(k=>{ const [mid,qi]=k.split(":"); return {mid, qi:+qi}; });
  } else if(kind==="simulado"){
    const pool = [];
    MODULES.forEach(m=>moduleQuestions(m,true).forEach((_,qi)=>pool.push({mid:m.id, qi})));
    items = shuffled(pool).slice(0,20);
  } else if(kind==="subject"){
    const subj = subjectSim(subjectId);
    const pool = [];
    subj.modules.forEach(mid=>{
      const m = MODULES.find(x=>x.id===mid);
      moduleQuestions(m,true).forEach((_,qi)=>pool.push({mid, qi}));
    });
    // Alternativas embaralhadas: os comentários não citam letra, então o
    // gabarito comentado continua certo (perm guarda a ordem exibida).
    items = shuffled(pool).slice(0,SUBJECT_QUESTIONS)
      .map(it=>({mid:it.mid, qi:it.qi, perm:shuffled([0,1,2,3,4])}));
  }
  quiz = {kind, moduleId, subjectId:subjectId||null, items, idx:0, answers:[], baseElapsed:0,
    startedAt:Date.now(), timerId:null, limitMs:kind==="subject"?SUBJECT_LIMIT_MS:null};
  view = {name:"quiz"};
  if(state.session) state.session.result = null;
  renderQuestion();
  startSimTimer();
  snapshotSession();
}
function timerText(){
  if(quiz && quiz.kind==="subject" && quiz.limitMs)
    return fmtTime(Math.max(0, quiz.limitMs-quizElapsedMs())/1000);
  return fmtTime(quizElapsedMs()/1000);
}
function startSimTimer(){
  if(!quiz || (quiz.kind!=="simulado" && quiz.kind!=="subject")) return;
  stopTimer();
  // stopTimer pausa o relógio; retoma a contagem a partir daqui.
  quiz.startedAt = Date.now();
  quiz.timerId = setInterval(()=>{
    const el = document.getElementById("timer");
    if(el){
      el.textContent = timerText();
      if(quiz.kind==="subject" && quiz.limitMs)
        el.classList.toggle("low", quiz.limitMs-quizElapsedMs() < 60000);
    }
    if(quiz.kind==="subject" && quiz.limitMs && quizElapsedMs() >= quiz.limitMs){
      finishQuiz(true);
      return;
    }
    snapshotSession();
  }, 1000);
}
function stopTimer(){
  if(quiz && quiz.timerId){ clearInterval(quiz.timerId); quiz.timerId=null; }
  if(quiz && quiz.startedAt){ quiz.baseElapsed = quizElapsedMs(); quiz.startedAt = null; }
}

function renderQuestion(){
  const item = quiz.items[quiz.idx];
  const m = MODULES.find(x=>x.id===item.mid);
  const [q, options, correct, why] = questionAt(item.mid, item.qi);
  // Alternativas na ordem embaralhada (simulado por matéria); sem perm, ordem original.
  const perm = item.perm || options.map((_,i)=>i);
  const shownOptions = perm.map(i=>options[i]);
  const shownCorrect = perm.indexOf(correct);
  const subj = quiz.kind==="subject" ? subjectSim(quiz.subjectId) : null;
  const title = quiz.kind==="simulado" ? "Simulado final" :
    quiz.kind==="subject" ? `Simulado · ${subj.name}` :
    quiz.kind==="errors" ? "Caderno de erros" : `Fase ${m.num} — ${m.title}`;
  const timed = quiz.kind==="simulado" || quiz.kind==="subject";
  app.innerHTML = `<button class="back" id="quitBtn">${ic("arrow-left",20)} Sair</button>
    <div class="question-card">
      <div class="q-meta">${esc(title)} · Questão ${quiz.idx+1} de ${quiz.items.length} · estilo FGV ${timed?`· <span class="timer-wrap">${ic("timer",20)}<span class="timer" id="timer">${timerText()}</span></span>`:""}</div>
      <div class="progress" style="margin-bottom:16px"><div style="width:${quiz.idx/quiz.items.length*100}%"></div></div>
      <p class="q-text">${esc(q)}</p>
      <div id="options">${shownOptions.map((o,i)=>`<button class="option" data-i="${i}"><span class="letter">${LETTERS[i]}</span><span>${esc(o)}</span></button>`).join("")}</div>
      <div id="feedback"></div>
    </div>`;
  document.getElementById("quitBtn").addEventListener("click", ()=>{ stopTimer(); snapshotSession(); renderHome(); });
  const prevAnswer = quiz.answers.find(a=>a.mid===item.mid && a.qi===item.qi);
  if(quiz.kind==="subject"){
    // Ritmo de prova: marca a alternativa, sem revelar gabarito; pode trocar
    // antes de avançar. O gabarito comentado vem só no resultado.
    const last = quiz.idx === quiz.items.length-1;
    const paint = ()=>{
      const ans = quiz.answers.find(a=>a.mid===item.mid && a.qi===item.qi);
      app.querySelectorAll(".option").forEach((b,i)=>b.classList.toggle("selected", !!ans && ans.chosen===i));
      document.getElementById("feedback").innerHTML = ans
        ? `<button class="cta" id="nextBtn">${last?"Ver resultado e gabarito":"Próxima questão"}</button>` : "";
      const nb = document.getElementById("nextBtn");
      if(nb) nb.addEventListener("click", ()=>{
        if(last) finishQuiz();
        else { quiz.idx++; snapshotSession(); renderQuestion(); }
      });
    };
    app.querySelectorAll(".option").forEach(btn=>btn.addEventListener("click", ()=>{
      const chosen = +btn.dataset.i;
      const ok = chosen===shownCorrect;
      const existing = quiz.answers.find(a=>a.mid===item.mid && a.qi===item.qi);
      if(existing){ existing.chosen = chosen; existing.ok = ok; }
      else quiz.answers.push({mid:item.mid, qi:item.qi, chosen, ok});
      snapshotSession();
      paint();
    }));
    paint();
    window.scrollTo(0,0);
    return;
  }
  if(prevAnswer){
    showFeedback(prevAnswer.chosen, shownCorrect, why);
    window.scrollTo(0,0);
    return;
  }
  app.querySelectorAll(".option").forEach(btn=>btn.addEventListener("click", ()=>{
    const chosen = +btn.dataset.i;
    const ok = chosen===shownCorrect;
    quiz.answers.push({mid:item.mid, qi:item.qi, chosen, ok});
    snapshotSession();
    showFeedback(chosen, shownCorrect, why);
  }));
  window.scrollTo(0,0);
}
function showFeedback(chosen, correct, why){
  const ok = chosen===correct;
  app.querySelectorAll(".option").forEach((b,i)=>{
    b.disabled = true;
    if(i===correct) b.classList.add("correct");
    else if(i===chosen) b.classList.add("wrong");
  });
  const last = quiz.idx === quiz.items.length-1;
  document.getElementById("feedback").innerHTML =
    `<div class="feedback ${ok?"ok":"bad"}"><strong class="feedback-title">${ok?ic("circle-check",22):ic("circle-x",22)} ${ok?"Acertou!":"Não foi dessa vez."} Gabarito: ${LETTERS[correct]}.</strong><br>${esc(why)}</div>
     <button class="cta" id="nextBtn">${last?"Ver resultado":"Próxima questão"}</button>`;
  document.getElementById("nextBtn").addEventListener("click", ()=>{
    if(last) finishQuiz();
    else { quiz.idx++; snapshotSession(); renderQuestion(); }
  });
}

// Histórico de tentativas de simulado (matéria e completo), salvo no
// estado do aparelho e sincronizado entre aparelhos pelo mesmo código.
const SIM_HISTORY_MAX = 100;
function recordSimHistory(entry){
  state.simHistory = Array.isArray(state.simHistory) ? state.simHistory : [];
  state.simHistory.unshift(entry);
  state.simHistory = state.simHistory.slice(0, SIM_HISTORY_MAX);
}
function simHistoryId(kind, subjectId, at){
  return kind + ":" + (subjectId||"completo") + ":" + at;
}

function finishQuiz(timedOut){
  stopTimer(); touchDay();
  const total = quiz.items.length;
  const hits = quiz.answers.filter(a=>a.ok).length;
  const pct = total ? Math.round(hits/total*100) : 0;
  // caderno de erros: erradas (e não respondidas no tempo) entram, acertadas saem
  quiz.items.forEach(item=>{
    const a = quiz.answers.find(x=>x.mid===item.mid && x.qi===item.qi);
    const k = item.mid+":"+item.qi;
    if(a && a.ok) state.errors = state.errors.filter(x=>x!==k);
    else if(!state.errors.includes(k)) state.errors.push(k);
  });
  let extra = "";
  if(quiz.kind==="module"){
    const st = modState(quiz.moduleId);
    st.attempts++; st.best = Math.max(st.best, pct);
    if(pct>=60) st.done = true;
    state.modules[quiz.moduleId] = st;
    const m = MODULES.find(x=>x.id===quiz.moduleId);
    extra = pct>=60
      ? (m.num<7 ? `<p class="result-note">${ic("trophy",22)} Fase concluída! A fase ${m.num+1} foi desbloqueada.</p>` : `<p class="result-note">${ic("trophy",22)} Última fase concluída! O simulado final está desbloqueado.</p>`)
      : `<p>Você precisa de pelo menos 60% para desbloquear a próxima fase. Revise as lições, ouça o podcast e tente de novo — as erradas foram para o caderno de erros.</p>`;
  }
  let bySubject = "";
  if(quiz.kind==="subject"){
    const subj = subjectSim(quiz.subjectId);
    const secs = Math.min(Math.round(quizElapsedMs()/1000),
      quiz.limitMs ? Math.round(quiz.limitMs/1000) : Infinity);
    state.subjectSims = state.subjectSims || {};
    const prev = state.subjectSims[subj.id] || {bestPct:0, attempts:0};
    const bestPct = Math.max(prev.bestPct||0, pct);
    const atIso = new Date().toISOString();
    state.subjectSims[subj.id] = {
      bestPct, attempts:(prev.attempts||0)+1,
      lastPct:pct, hits, total, secs, at:atIso
    };
    recordSimHistory({id:simHistoryId("subject", subj.id, atIso), kind:"subject",
      subjectId:subj.id, name:subj.name, hits, total, pct, secs, at:atIso});
    extra = `<p class="result-note">${ic("clock",20)} Tempo: <strong>${fmtTime(secs)}</strong> de ${fmtTime(SUBJECT_LIMIT_MS/1000)}${timedOut?" · tempo esgotado":""}</p>
      <p class="result-note">${ic("trophy",20)} Melhor resultado em ${esc(subj.name)}: <strong>${bestPct}%</strong></p>`;
    // Gabarito comentado ao final, questão por questão.
    bySubject = `<div class="review"><h3>${ic("list-checks",22)} Gabarito comentado</h3>` +
      quiz.items.map((item,i)=>{
        const m = MODULES.find(x=>x.id===item.mid);
        const [q, options, correct, why] = questionAt(item.mid, item.qi);
        const perm = item.perm || options.map((_,j)=>j);
        const shownCorrect = perm.indexOf(correct);
        const a = quiz.answers.find(x=>x.mid===item.mid && x.qi===item.qi);
        const ok = !!(a && a.ok);
        const yours = a ? `${LETTERS[a.chosen]}) ${esc(options[perm[a.chosen]])}` : "não respondida";
        return `<article class="review-item ${ok?"ok":"bad"}">
          <p class="review-q"><strong>${i+1}.</strong> ${esc(q)}</p>
          <p class="review-line">${ok?ic("circle-check",18):ic("circle-x",18)} Sua resposta: ${yours}</p>
          <p class="review-line">Gabarito: <strong>${LETTERS[shownCorrect]}) ${esc(options[correct])}</strong></p>
          <p class="review-why">${esc(why)}</p></article>`;
      }).join("") + `</div>`;
  }
  if(quiz.kind==="simulado"){
    const secs = Math.round(quizElapsedMs()/1000);
    const atIso = new Date().toISOString();
    state.simulado = {pct, hits, total, secs, at:atIso};
    recordSimHistory({id:simHistoryId("simulado", null, atIso), kind:"simulado",
      subjectId:null, name:"Simulado completo", hits, total, pct, secs, at:atIso});
    const agg = {};
    quiz.answers.forEach(a=>{
      const m = MODULES.find(x=>x.id===a.mid);
      agg[m.subject] = agg[m.subject] || {h:0,t:0};
      agg[m.subject].t++; if(a.ok) agg[m.subject].h++;
    });
    bySubject = `<p class="result-note">${ic("clock",20)} Tempo: <strong>${fmtTime(secs)}</strong></p><table>` +
      Object.entries(agg).map(([s,v])=>`<tr><td>${esc(s)}</td><td>${v.h}/${v.t}</td></tr>`).join("") + `</table>`;
  }
  const resultData = {pct, hits, total, extra, bySubject, errorsCount: state.errors.length,
    kind: quiz.kind, subjectId: quiz.subjectId||null};
  quiz = null; view = {name:"result"};
  if(state.session){ state.session.quiz = null; state.session.result = resultData; }
  save();
  renderResult(resultData);
  snapshotSession();
}
function renderResult(r){
  const {pct, hits, total, bySubject} = r;
  const extra = (r.extra||"").replace("\u{1F389}", ic("trophy",22));
  app.innerHTML = `<section class="result"><h2 class="section">Resultado</h2>
    <div class="score-icon">${ic("target",40)}</div><div class="score">${pct}%</div><p>${hits} de ${total} questões certas</p>${extra}${bySubject}
    <button class="cta" id="homeBtn">${ic("route",24)} Voltar à trilha</button>
    ${r.kind==="subject" && r.subjectId?`<button class="cta secondary" id="againSubjectBtn">${ic("timer",24)} Outro simulado desta matéria</button>
    <button class="cta secondary" id="simHomeBtn">${ic("list-checks",24)} Simulados por matéria</button>`:""}
    ${r.errorsCount?`<button class="cta secondary" id="errBtn">${ic("book-x",24)} Refazer questões erradas (${r.errorsCount})</button>`:""}
    </section>`;
  document.getElementById("homeBtn").addEventListener("click", renderHome);
  const again = document.getElementById("againSubjectBtn");
  if(again) again.addEventListener("click", ()=>startQuiz("subject", null, r.subjectId));
  const simHome = document.getElementById("simHomeBtn");
  if(simHome) simHome.addEventListener("click", renderSimuladoHome);
  const eb = document.getElementById("errBtn");
  if(eb) eb.addEventListener("click", renderErrors);
  window.scrollTo(0,0);
}

function renderErrors(){
  view={name:"errors"}; setNav("errors");
  if(!state.errors.length){
    app.innerHTML = `<h2 class="section">${ic("book-x",24)} Caderno de erros</h2><div class="empty">Nenhuma questão errada por aqui. Conforme você responde as fases, as questões que errar caem neste caderno para refazer até acertar — aí elas saem daqui.</div>
    <button class="cta" id="homeBtn">${ic("route",24)} Voltar à trilha</button>`;
    document.getElementById("homeBtn").addEventListener("click", renderHome);
    window.scrollTo(0,0); snapshotSession();
    return;
  }
  app.innerHTML = `<h2 class="section">${ic("book-x",24)} Caderno de erros</h2>
    <div class="empty">Você tem <strong>${state.errors.length}</strong> questão(ões) para refazer. Acertou, sai do caderno. Errou de novo, continua aqui para a próxima revisão.</div>
    <button class="cta" id="startErr">${ic("list-checks",24)} Refazer questões erradas</button>`;
  document.getElementById("startErr").addEventListener("click", ()=>startQuiz("errors"));
  window.scrollTo(0,0); snapshotSession();
}

function renderSimuladoHome(){
  view={name:"simulado"}; setNav("simulado");
  const saved = state.session && state.session.quiz;
  const inProgress = saved && saved.answers.length < saved.items.length ? saved : null;
  let html = `<h2 class="section">${ic("timer",24)} Simulado</h2>`;
  // Simulado completo: continua desbloqueando ao concluir as 7 fases.
  if(!allDone()){
    const doneCount = MODULES.filter(m=>modState(m.id).done).length;
    html += `<div class="empty"><span class="empty-icon">${ic("lock",22)}</span> <strong>Simulado completo</strong> — 20 questões misturadas de todas as matérias. Desbloqueia quando você concluir as 7 fases com pelo menos 60% em cada uma.<br><br>Progresso: <strong>${doneCount} de 7 fases</strong> concluídas.</div>`;
  } else {
    const last = state.simulado;
    const cont = inProgress && inProgress.kind==="simulado";
    html += `<div class="empty"><strong>Simulado completo</strong> — 20 questões misturadas de todas as matérias, cronômetro rodando e resultado por matéria no final, com gabarito comentado em cada questão.
    ${last?`<br><br>Último simulado: <strong>${last.pct}%</strong> (${last.hits}/${last.total}) em ${fmtTime(last.secs)}.`:""}</div>
    <button class="cta" id="startSim">${ic("timer",24)} ${cont?`Continuar simulado completo (questão ${inProgress.idx+1} de ${inProgress.items.length})`:"Começar simulado completo"}</button>`;
  }
  // Simulado por matéria: treino rápido, disponível desde já.
  html += `<h2 class="section subject-heading">${ic("list-checks",24)} Simulado por matéria</h2>
    <p class="subject-note">${SUBJECT_QUESTIONS} questões inéditas estilo FGV em ${fmtTime(SUBJECT_LIMIT_MS/1000)}, ritmo de prova, com gabarito comentado só ao final. Um simulado por vez: se fechar no meio, continua de onde parou.</p>`;
  SUBJECT_SIMS.forEach((subj,i)=>{
    const best = (state.subjectSims||{})[subj.id];
    const cont = inProgress && inProgress.kind==="subject" && inProgress.subjectId===subj.id;
    const sub = cont
      ? `Em andamento · questão ${inProgress.idx+1} de ${inProgress.items.length} · toque para continuar`
      : `${subj.detail} · ${SUBJECT_QUESTIONS} de ${subjectPoolSize(subj)} questões · ${fmtTime(SUBJECT_LIMIT_MS/1000)}${best?` · melhor resultado ${best.bestPct}%`:" · ainda não fez"}`;
    html += `<button class="module-card ${cont?"current":""}" style="--i:${i}" data-subject="${subj.id}">
      <span class="module-num subject-icon">${ic(subj.icon,24)}</span>
      <span class="module-info"><strong>${esc(subj.name)}</strong><span>${sub}</span>
      ${cont?'<span class="badge">Continue aqui</span>':""}</span>
      <span class="card-chevron">${ic("chevron-right",22)}</span></button>`;
  });
  app.innerHTML = html;
  const startSim = document.getElementById("startSim");
  if(startSim) startSim.addEventListener("click", ()=>startQuiz("simulado"));
  app.querySelectorAll("[data-subject]").forEach(b=>
    b.addEventListener("click", ()=>startQuiz("subject", null, b.dataset.subject)));
  window.scrollTo(0,0); snapshotSession();
}

// Sem tela cheia automática (decisão do usuário): o app abre normal, com a
// barra de status do celular visível. Tela cheia só pelo botão do vídeo.

if("serviceWorker" in navigator){
  window.addEventListener("load", ()=>navigator.serviceWorker.register("sw.js").catch(()=>{}));
}

// --- Sincronização gratuita entre aparelhos (Supabase, sem conta) ---
// Um código gerado num aparelho (ex.: BNB-AB3K-9XYZ) conecta os outros.
// Sem código conectado, o app continua 100% local, como sempre foi.
// O código nunca vai para o servidor em texto puro na tabela: o banco
// guarda só o hash SHA-256 dele (ver supabase-estudos-sync.sql).
const SYNC_URL = "https://wuvchbnmgiqkgusctofi.supabase.co";
const SYNC_KEY = "sb_publishable_BRJP7Qw2UbRZ-Tvp1O4RCQ_-5u5YILs";
const SYNC_CODE_KEY = "estudos-bnb-sync-code";
let syncStatus = "off"; // off | idle | syncing | offline | error
let syncTimer = null;
let applyingRemote = false;
let lastPushedKey = "";

function syncCode(){
  try{ return localStorage.getItem(SYNC_CODE_KEY) || ""; }catch(e){ return ""; }
}
function setSyncCode(code){
  try{
    if(code) localStorage.setItem(SYNC_CODE_KEY, code);
    else localStorage.removeItem(SYNC_CODE_KEY);
  }catch(e){}
}
function normalizeSyncCode(raw){
  return String(raw||"").trim().toUpperCase().replace(/\s+/g,"");
}
function generateSyncCode(){
  const alphabet = "ABCDEFGHJKMNPQRSTUVWXYZ23456789"; // sem I, L, O, 0, 1
  const bytes = new Uint8Array(8);
  (window.crypto || {}).getRandomValues ? crypto.getRandomValues(bytes)
    : bytes.forEach((_,i)=>bytes[i]=Math.floor(Math.random()*256));
  const chars = [...bytes].map(b=>alphabet[b % alphabet.length]).join("");
  return `BNB-${chars.slice(0,4)}-${chars.slice(4)}`;
}
async function syncRpc(name, body){
  const res = await fetch(`${SYNC_URL}/rest/v1/rpc/${name}`, {
    method: "POST",
    headers: {
      "apikey": SYNC_KEY,
      "Authorization": `Bearer ${SYNC_KEY}`,
      "Content-Type": "application/json"
    },
    body: JSON.stringify(body),
    keepalive: true
  });
  if(!res.ok) throw new Error("sync http " + res.status);
  const text = await res.text();
  return text ? JSON.parse(text) : null;
}
// Mesclagem sem perder progresso: fases concluídas e melhores resultados
// nunca voltam atrás, erros/dias/vídeos assistidos são união, e a rodada
// em andamento (session) vale a do aparelho que salvou por último.
function mergeSimHistory(a, b){
  const byId = new Map();
  [...(Array.isArray(a)?a:[]), ...(Array.isArray(b)?b:[])].forEach(e=>{
    if(!e || !e.at) return;
    const id = e.id || simHistoryId(e.kind||"simulado", e.subjectId||null, e.at);
    if(!byId.has(id)) byId.set(id, {...e, id});
  });
  return [...byId.values()]
    .sort((x,y)=>String(y.at).localeCompare(String(x.at)))
    .slice(0, SIM_HISTORY_MAX);
}
function mergeStates(local, remote){
  if(!remote) return local;
  const newer = (remote.updatedAt||0) > (local.updatedAt||0) ? remote : local;
  const merged = {
    modules: {},
    errors: [...new Set([...(local.errors||[]), ...(remote.errors||[])])],
    simulado: null,
    days: [...new Set([...(local.days||[]), ...(remote.days||[])])].sort(),
    session: newer.session || local.session || remote.session || null,
    audio: {...(local.audio||{}), ...(remote.audio||{}), ...(newer.audio||{})},
    watchedVideos: [...new Set([...(local.watchedVideos||[]), ...(remote.watchedVideos||[])])],
    lessonOpen: normalizeLessonOpen({
      ...normalizeLessonOpen((newer === remote ? local : remote).lessonOpen),
      ...normalizeLessonOpen(newer.lessonOpen)
    }),
    subjectSims: {},
    simHistory: mergeSimHistory(local.simHistory, remote.simHistory),
    updatedAt: Math.max(local.updatedAt||0, remote.updatedAt||0)
  };
  // Melhor resultado por matéria nunca volta atrás; o último vale o mais recente.
  const subjIds = new Set([...Object.keys(local.subjectSims||{}), ...Object.keys(remote.subjectSims||{})]);
  subjIds.forEach(id=>{
    const a = (local.subjectSims||{})[id], b = (remote.subjectSims||{})[id];
    if(!a || !b){ merged.subjectSims[id] = a || b; return; }
    const last = String(b.at||"") > String(a.at||"") ? b : a;
    merged.subjectSims[id] = {...last,
      bestPct: Math.max(a.bestPct||0, b.bestPct||0),
      attempts: Math.max(a.attempts||0, b.attempts||0)};
  });
  const ids = new Set([...Object.keys(local.modules||{}), ...Object.keys(remote.modules||{})]);
  ids.forEach(id=>{
    const a = (local.modules||{})[id] || {best:0, done:false, attempts:0};
    const b = (remote.modules||{})[id] || {best:0, done:false, attempts:0};
    merged.modules[id] = {
      best: Math.max(a.best||0, b.best||0),
      done: !!(a.done || b.done),
      attempts: Math.max(a.attempts||0, b.attempts||0)
    };
  });
  const sims = [local.simulado, remote.simulado].filter(Boolean);
  merged.simulado = sims.length
    ? sims.sort((x,y)=>String(y.at||"").localeCompare(String(x.at||"")))[0]
    : null;
  return merged;
}
function syncPayloadKey(st){
  // Chave para não enviar à toa: ignora rolagem e relógio da sessão.
  const clone = JSON.parse(JSON.stringify(st));
  if(clone.session){ delete clone.session.scrollY; delete clone.session.savedAt; }
  delete clone.updatedAt;
  return JSON.stringify(clone);
}
function setSyncStatus(status){
  syncStatus = status;
  const el = document.getElementById("syncStatus");
  if(el) el.innerHTML = syncStatusHtml();
  // Na home, nada aparece quando está tudo certo; se a sincronização
  // falhar, pontinho discreto no botão da barra lateral (topo) e na
  // engrenagem dentro dela.
  ["syncErrorDot","syncErrorDotTop"].forEach(id=>{
    const dot = document.getElementById(id);
    if(dot) dot.hidden = status !== "error";
  });
  const btn = document.getElementById("settingsBtn");
  if(btn) btn.setAttribute("aria-label",
    status === "error" ? "Configurações (erro de sincronização)" : "Configurações");
  const hBtn = document.getElementById("historyBtn");
  if(hBtn) hBtn.setAttribute("aria-label",
    status === "error" ? "Histórico de estudos (erro de sincronização)" : "Histórico de estudos");
}
function syncStatusHtml(){
  if(!syncCode()) return "";
  if(syncStatus==="syncing") return `${ic("refresh-cw",18)} Sincronizando...`;
  if(syncStatus==="offline") return `${ic("cloud",18)} Sem internet agora — sincroniza quando voltar.`;
  if(syncStatus==="error") return `${ic("cloud",18)} Não consegui sincronizar agora. Seu progresso está salvo neste aparelho.`;
  return `${ic("check",18)} Sincronizado entre seus aparelhos.`;
}
async function pushSync(){
  const code = syncCode();
  if(!code || applyingRemote) return;
  const key = syncPayloadKey(state);
  if(key === lastPushedKey) return;
  setSyncStatus("syncing");
  try{
    await syncRpc("estudos_sync_put", {p_code: code, p_state: state});
    lastPushedKey = key;
    setSyncStatus("idle");
  }catch(e){
    setSyncStatus(navigator.onLine === false ? "offline" : "error");
  }
}
function scheduleSync(){
  if(!syncCode() || applyingRemote) return;
  clearTimeout(syncTimer);
  syncTimer = setTimeout(pushSync, 3000);
}
async function pullSync(){
  const code = syncCode();
  if(!code) return false;
  setSyncStatus("syncing");
  try{
    const rows = await syncRpc("estudos_sync_get", {p_code: code});
    const remote = rows && rows[0] ? rows[0].state : null;
    if(!remote){
      setSyncStatus("idle");
      await pushSync();
      return false;
    }
    const before = JSON.stringify(state);
    const merged = mergeStates(state, remote);
    const changed = JSON.stringify(merged) !== before;
    if(changed){
      applyingRemote = true;
      state = merged;
      try{ localStorage.setItem(KEY, JSON.stringify(state)); }catch(e){}
      applyingRemote = false;
      refreshAfterSync();
    }
    setSyncStatus("idle");
    // Se a mesclagem juntou coisas dos dois lados, devolve o resultado.
    if(syncPayloadKey(merged) !== syncPayloadKey(remote)){
      lastPushedKey = "";
      await pushSync();
    } else {
      lastPushedKey = syncPayloadKey(state);
    }
    return changed;
  }catch(e){
    setSyncStatus(navigator.onLine === false ? "offline" : "error");
    return false;
  }
}
function refreshAfterSync(){
  // Não interrompe questão em andamento nem a tela de resultado.
  if(view.name==="home") renderHome();
  else if(view.name==="module") renderModule(view.id, currentScrollY());
  else if(view.name==="errors") renderErrors();
  else if(view.name==="simulado") renderSimuladoHome();
}
window.addEventListener("online", ()=>{ if(syncCode()) pullSync(); });
window.addEventListener("focus", ()=>{ if(syncCode()) pullSync(); });
document.addEventListener("visibilitychange", ()=>{
  if(document.visibilityState==="visible" && syncCode()) pullSync();
  if(document.visibilityState==="hidden" && syncCode()) pushSync();
});

function syncSection(){
  const code = syncCode();
  if(code){
    return `<section class="sync-card"><h3>${ic("refresh-cw",22)} Sincronizar aparelhos</h3>
      <p>Este aparelho está conectado. Use o mesmo código no outro aparelho para continuar de onde parou:</p>
      <div class="sync-code-row"><code class="sync-code" id="syncCodeText">${esc(code)}</code>
      <button class="small-btn" id="syncCopy">${ic("copy",18)} Copiar</button></div>
      <p class="sync-status" id="syncStatus">${syncStatusHtml()}</p>
      <div class="sync-actions">
        <button class="small-btn" id="syncNow">${ic("refresh-cw",18)} Sincronizar agora</button>
        <button class="small-btn" id="syncOff">Desconectar</button>
      </div>
      <p class="sync-msg" id="syncMsg" role="status"></p></section>`;
  }
  return `<section class="sync-card"><h3>${ic("refresh-cw",22)} Sincronizar aparelhos</h3>
    <p>Estude no celular e continue no computador, de onde parou. Gere um código aqui e digite o mesmo código no outro aparelho. Grátis e sem conta.</p>
    <button class="cta" id="syncGen">${ic("cloud",22)} Gerar código de sincronização</button>
    <p class="sync-or">Já tem um código de outro aparelho?</p>
    <div class="sync-connect-row">
      <input id="syncInput" class="sync-input" type="text" inputmode="text" autocomplete="off"
        autocapitalize="characters" spellcheck="false" placeholder="BNB-XXXX-XXXX" aria-label="Código de sincronização">
      <button class="small-btn sync-connect" id="syncConnect">Conectar</button>
    </div>
    <p class="sync-msg" id="syncMsg" role="status"></p></section>`;
}
function wireSync(){
  const msg = document.getElementById("syncMsg");
  const say = (text)=>{ if(msg) msg.textContent = text; };
  const gen = document.getElementById("syncGen");
  if(gen) gen.addEventListener("click", async ()=>{
    gen.disabled = true; say("Gerando seu código...");
    try{
      let code = generateSyncCode();
      // Evita colisão com código já existente (raríssimo).
      for(let i=0;i<5;i++){
        const rows = await syncRpc("estudos_sync_get", {p_code: code});
        if(!rows || !rows.length) break;
        code = generateSyncCode();
      }
      setSyncCode(code);
      lastPushedKey = "";
      await pushSync();
      openSettings();
    }catch(e){
      gen.disabled = false;
      say(navigator.onLine === false
        ? "Sem internet agora. Conecte e tente de novo."
        : "Não consegui gerar agora. Tente de novo em instantes.");
    }
  });
  const connect = document.getElementById("syncConnect");
  if(connect) connect.addEventListener("click", async ()=>{
    const input = document.getElementById("syncInput");
    const code = normalizeSyncCode(input && input.value);
    if(!/^BNB-[A-Z0-9]{4}-[A-Z0-9]{4}$/.test(code)){
      say("Confira o código: o formato é BNB-XXXX-XXXX.");
      return;
    }
    connect.disabled = true; say("Conectando e trazendo seu progresso...");
    try{
      const rows = await syncRpc("estudos_sync_get", {p_code: code});
      if(!rows || !rows.length){
        connect.disabled = false;
        say("Não achei esse código. Gere o código no outro aparelho primeiro e confira as letras.");
        return;
      }
      setSyncCode(code);
      lastPushedKey = "";
      await pullSync();
      openSettings();
    }catch(e){
      connect.disabled = false;
      say(navigator.onLine === false
        ? "Sem internet agora. Conecte e tente de novo."
        : "Não consegui conectar agora. Tente de novo em instantes.");
    }
  });
  const copy = document.getElementById("syncCopy");
  if(copy) copy.addEventListener("click", async ()=>{
    try{
      await navigator.clipboard.writeText(syncCode());
      say("Código copiado. Cole no outro aparelho.");
    }catch(e){
      say("Anote o código acima e digite no outro aparelho.");
    }
  });
  const now = document.getElementById("syncNow");
  if(now) now.addEventListener("click", async ()=>{ lastPushedKey=""; await pullSync(); await pushSync(); });
  const off = document.getElementById("syncOff");
  if(off) off.addEventListener("click", ()=>{
    setSyncCode("");
    syncStatus = "off";
    lastPushedKey = "";
    setSyncStatus("off");
    openSettings();
  });
}


// Histórico em barra lateral (gaveta da esquerda, como a do chat):
// resultados de simulados, fases concluídas, dias e sequência de estudo.
// Os resultados ficam salvos neste aparelho e, com o código conectado,
// sincronizados entre celular e computador.
function studyStreak(){
  const days = new Set(state.days||[]);
  if(!days.size) return 0;
  const d = new Date(); d.setHours(12,0,0,0);
  const key = (x)=>x.toISOString().slice(0,10);
  if(!days.has(key(d))) d.setDate(d.getDate()-1); // sequência vale até ontem
  let streak = 0;
  while(days.has(key(d))){ streak++; d.setDate(d.getDate()-1); }
  return streak;
}
function historyEntries(){
  // Tentativas salvas + último resultado antigo (antes do histórico existir),
  // sem duplicar: o id legado é determinístico a partir da data salva.
  const entries = [...(Array.isArray(state.simHistory)?state.simHistory:[])];
  const ids = new Set(entries.map(e=>e.id));
  Object.entries(state.subjectSims||{}).forEach(([id,v])=>{
    if(!v || !v.at) return;
    const eid = simHistoryId("subject", id, v.at);
    if(ids.has(eid)) return;
    const subj = subjectSim(id);
    entries.push({id:eid, kind:"subject", subjectId:id,
      name:subj?subj.name:id, hits:v.hits||0, total:v.total||0,
      pct:(v.lastPct!=null?v.lastPct:v.bestPct)||0, secs:v.secs||0, at:v.at});
  });
  if(state.simulado && state.simulado.at){
    const eid = simHistoryId("simulado", null, state.simulado.at);
    if(!ids.has(eid)){
      const v = state.simulado;
      entries.push({id:eid, kind:"simulado", subjectId:null, name:"Simulado completo",
        hits:v.hits||0, total:v.total||0, pct:v.pct||0, secs:v.secs||0, at:v.at});
    }
  }
  return entries.sort((a,b)=>String(b.at).localeCompare(String(a.at)));
}
function historyDayLabel(iso){
  const d = new Date(iso);
  if(isNaN(d)) return "";
  const today = new Date(); today.setHours(12,0,0,0);
  const that = new Date(d); that.setHours(12,0,0,0);
  const diff = Math.round((today-that)/86400000);
  if(diff===0) return "Hoje";
  if(diff===1) return "Ontem";
  return d.toLocaleDateString("pt-BR", {day:"2-digit", month:"short", year:"numeric"});
}
function historyHtml(){
  const done = MODULES.filter(m=>modState(m.id).done);
  const streak = studyStreak();
  let html = `<div class="history-summary">
    <div class="history-stat">${ic("calendar-days",22)}<strong>${(state.days||[]).length}</strong><span>dia(s) de estudo</span></div>
    <div class="history-stat">${ic("flame",22)}<strong>${streak}</strong><span>dia(s) seguidos</span></div>
    <div class="history-stat">${ic("trophy",22)}<strong>${done.length}/${MODULES.length}</strong><span>fases concluídas</span></div>
  </div>
  <div class="history-edital">${ic("megaphone",18)}<p><strong>Edital ainda não saiu.</strong> Contrato com a FGV assinado em 23/12/2026; prova prevista para o 1º semestre de 2027. Vigilância diária ativa.</p></div>`;
  if(done.length){
    html += `<h3 class="history-heading">${ic("check",20)} Fases concluídas</h3>` +
      done.map(m=>`<div class="history-row">
        <span class="history-row-icon done">${ic("check",18)}</span>
        <span class="history-row-main"><strong>Fase ${m.num} — ${esc(m.title)}</strong>
        <span>Melhor resultado ${modState(m.id).best}%</span></span></div>`).join("");
  }
  const entries = historyEntries();
  html += `<h3 class="history-heading">${ic("timer",20)} Simulados</h3>`;
  if(!entries.length){
    html += `<p class="history-empty">Nenhum simulado feito ainda. Quando você fizer um simulado por matéria ou o completo, o resultado aparece aqui com data, acertos e tempo.</p>`;
  } else {
    let lastDay = null;
    entries.forEach(e=>{
      const day = historyDayLabel(e.at);
      if(day !== lastDay){ html += `<p class="history-day">${esc(day)}</p>`; lastDay = day; }
      const subj = e.subjectId ? subjectSim(e.subjectId) : null;
      const icon = subj ? subj.icon : "timer";
      const when = new Date(e.at).toLocaleTimeString("pt-BR", {hour:"2-digit", minute:"2-digit"});
      html += `<div class="history-row">
        <span class="history-row-icon">${ic(icon,18)}</span>
        <span class="history-row-main"><strong>${esc(e.name||"Simulado")}</strong>
        <span>${e.hits}/${e.total} acertos · ${fmtTime(e.secs||0)} · ${when}</span></span>
        <span class="history-pct ${e.pct>=60?"ok":""}">${e.pct}%</span></div>`;
    });
  }
  html += `<p class="history-note">${syncCode()
    ? "Resultados salvos neste aparelho e sincronizados entre seus aparelhos pelo código."
    : "Resultados salvos neste aparelho. Conecte a sincronização em Configurações, no rodapé desta barra, para ver também no outro aparelho."}</p>`;
  return html;
}
function openHistory(){
  lockPageScroll("history");
  closeHistory({keepScrollLock:true}); closeSettings();
  const overlay = document.createElement("div");
  overlay.className = "history-overlay";
  overlay.id = "historyOverlay";
  overlay.setAttribute("role", "dialog");
  overlay.setAttribute("aria-modal", "true");
  overlay.setAttribute("aria-label", "Histórico de estudos");
  overlay.innerHTML = `<aside class="history-drawer">
    <div class="history-head">
      <h2 class="section">${ic("history",24)} Histórico</h2>
      <button class="history-close" id="historyClose" aria-label="Fechar histórico">${ic("arrow-left",22)}</button>
    </div>
    <div class="history-scroll">${historyHtml()}</div>
    <div class="history-foot">
      <button class="settings-circle" id="settingsBtn" aria-label="${syncStatus==="error" ? "Configurações (erro de sincronização)" : "Configurações"}">${ic("settings",24)}<span class="sync-error-dot" id="syncErrorDot"${syncStatus==="error" ? "" : " hidden"}></span></button>
      <span class="history-foot-label">Configurações</span>
    </div>
  </aside>`;
  document.body.appendChild(overlay);
  document.body.classList.add("history-open");
  document.getElementById("historyClose").addEventListener("click", closeHistory);
  document.getElementById("settingsBtn").addEventListener("click", openSettings);
  overlay.addEventListener("click", (e)=>{ if(e.target === overlay) closeHistory(); });
  // Arrastar fora da lista interna (fundo visível, cabeçalho, rodapé) não
  // pode rolar a tela de trás; só .history-scroll rola.
  overlay.addEventListener("touchmove", (e)=>{
    if(!e.target.closest(".history-scroll")) e.preventDefault();
  }, {passive:false});
}
function closeHistory(options){
  const overlay = document.getElementById("historyOverlay");
  if(overlay) overlay.remove();
  document.body.classList.remove("history-open");
  if(!(options && options.keepScrollLock)) unlockPageScroll("history");
}
const historyBtn = document.getElementById("historyBtn");
if(historyBtn) historyBtn.addEventListener("click", openHistory);

// Configurações em overlay sobre a tela atual (não interrompe questão,
// vídeo nem podcast em andamento). A sincronização mora aqui, fora da
// home, para não tirar a concentração do estudo.
function openSettings(){
  lockPageScroll("settings");
  closeSettings({keepScrollLock:true}); closeHistory();
  const code = syncCode();
  const overlay = document.createElement("div");
  overlay.className = "settings-overlay";
  overlay.id = "settingsOverlay";
  overlay.setAttribute("role", "dialog");
  overlay.setAttribute("aria-modal", "true");
  overlay.setAttribute("aria-label", "Configurações");
  overlay.innerHTML = `<div class="settings-sheet">
    <button class="back" id="settingsBack">${ic("arrow-left",20)} Voltar</button>
    <h2 class="section">${ic("settings",24)} Configurações</h2>
    ${code ? `<p class="settings-summary">${ic("check",18)} Sincronização ativa neste aparelho.</p>` : ""}
    ${syncSection()}
  </div>`;
  document.body.appendChild(overlay);
  document.body.classList.add("settings-open");
  document.getElementById("settingsBack").addEventListener("click", closeSettings);
  overlay.addEventListener("click", (e)=>{ if(e.target === overlay) closeSettings(); });
  wireSync();
}
function closeSettings(options){
  const overlay = document.getElementById("settingsOverlay");
  if(overlay) overlay.remove();
  document.body.classList.remove("settings-open");
  if(!(options && options.keepScrollLock)) unlockPageScroll("settings");
}
document.addEventListener("keydown", (e)=>{ if(e.key === "Escape"){ closeSettings(); closeHistory(); } });


// Restaura exatamente onde parou (tela, questão, simulado, áudio)
(function restore(){
  const s = state.session;
  if(!s || !s.view){ renderHome(); return; }
  if(s.quiz && s.view.name==="quiz"){
    quiz = {kind:s.quiz.kind, moduleId:s.quiz.moduleId, subjectId:s.quiz.subjectId||null,
      items:s.quiz.items, idx:s.quiz.idx,
      answers:s.quiz.answers, baseElapsed:s.quiz.elapsedMs||0, startedAt:Date.now(), timerId:null,
      limitMs:s.quiz.limitMs||null};
    view = {name:"quiz"};
    setNav(s.quiz.kind==="errors" ? "errors" :
      (s.quiz.kind==="simulado" || s.quiz.kind==="subject") ? "simulado" : "home");
    renderQuestion(); startSimTimer();
    return;
  }
  if(s.view.name==="module" && MODULES.some(m=>m.id===s.view.id)){
    renderModule(s.view.id, s.scrollY||0);
    return;
  }
  if(s.view.name==="result" && s.result){ view={name:"result"}; renderResult(s.result); return; }
  if(s.view.name==="errors"){ renderErrors(); return; }
  if(s.view.name==="simulado"){ renderSimuladoHome(); return; }
  renderHome();
})();
// Ao abrir, se já houver código conectado, busca o progresso mais recente.
if(syncCode()) pullSync();
