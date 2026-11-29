/* Live Stats V3 - soltanto UI di acquisizione; eventi, archivio e cloud rimangono V2. */
(function(){
  'use strict';

  let selectedAction=null;
  let repeatAction=false;
  let lastPlayerTap=0;
  let lastOppFoulTap=0;
  let renderedRoster='';
  const actionNames={
    '1M':'+1','2M':'+2','3M':'+3',
    '1X':'TL sbagliato','2X':'2PT sbagliato','3X':'3PT sbagliato',
    'RD':'Rimbalzo dif.','RO':'Rimbalzo off.',
    'AST':'Assist','STL':'Recupero','TO':'Palla persa',
    'FOUL':'Fallo','FREC':'Fallo subito','BLK':'Stoppata'
  };
  const actionButtons=[...document.querySelectorAll('[data-qact]'),document.querySelector('#quickMore')];
  const rosterGrid=document.querySelector('#v3RosterGrid');
  const repeatButton=document.querySelector('#v3RepeatToggle');
  const menu=document.querySelector('#v3Menu');
  const menuToggle=document.querySelector('#v3MenuToggle');
  const eventList=document.querySelector('#eventList');

  // Compatibilità con vecchi HTML rimasti nella cache del telefono:
  // sposta comunque i punti avversari sopra le azioni, anche senza nuovo markup.
  const opponentScorePanel=document.querySelector('.opponentQuickPanel');
  const toolbar=document.querySelector('.v3Toolbar');
  if(opponentScorePanel&&toolbar&&opponentScorePanel.parentElement!==toolbar.parentElement){
    toolbar.insertAdjacentElement('afterend',opponentScorePanel);
  }

  function alpha(a,b){
    return String(a.name||'').localeCompare(String(b.name||''),'it',{sensitivity:'base'})||
      (Number(a.num)||0)-(Number(b.num)||0);
  }
  const originalNewState=newState;
  newState=function(players,opponents){
    return originalNewState([...players].sort(alpha),opponents);
  };
  const originalNormalizeState=normalizeState;
  normalizeState=function(){
    originalNormalizeState();
    if(S)S.players.sort(alpha);
  };

  function refreshCapture(){
    actionButtons.forEach(button=>{
      if(!button)return;
      const type=button.dataset.qact||'BLK';
      const armed=selectedAction===type;
      button.classList.toggle('v3Armed',armed);
      button.setAttribute('aria-pressed',String(armed));
      button.disabled=!S;
    });
    const label=document.querySelector('#v3ActionLabel');
    label.textContent=selectedAction?'AZIONE: '+actionNames[selectedAction]:'Scegli prima un’azione';
    repeatButton.setAttribute('aria-pressed',String(repeatAction));
    repeatButton.textContent=repeatAction?'RIPETI: SÌ':'RIPETI: NO';
  }

  function refreshLastEvent(){
    const label=document.querySelector('#v3LastLabel');
    if(!S?.events?.length){label.textContent='Pronto per registrare';return;}
    const event=S.events[S.events.length-1];
    const side=event.side||'us';
    const player=event.playerId?findPlayer(side,event.playerId):null;
    label.textContent=side==='opp'?'AVV. '+(actionNames[event.type]||event.type):
      (player?'#'+player.num+' ':'')+(actionNames[event.type]||event.type);
  }

  function rosterSignature(){
    if(!S)return '';
    return S.players.map(p=>String(p.id)+'|'+String(p.num)+'|'+String(p.name)).join('~');
  }
  function shortPlayerName(player){
    const name=String(player.name||'Giocatore').trim().replace(/\s+/g,' ');
    const parts=name.split(' ');
    if(parts.length<2)return name;
    // Il nome completo resta nel roster e nell'etichetta accessibile;
    // in campo mostriamo iniziale + cognome per liberare spazio.
    return parts.slice(0,-1).map(part=>part.charAt(0)+'.').join('')+' '+parts[parts.length-1];
  }
  function refreshLiveCounters(){
    if(!S)return;
    [['us','#teamFouls'],['opp','#oppFouls']].forEach(([side,selector])=>{
      const badge=document.querySelector(selector);
      if(!badge)return;
      const fouls=teamFouls(side);
      const label='F Q'+S.period+': '+fouls;
      if(badge.textContent!==label)badge.textContent=label;
      badge.classList.toggle('v3Bonus',fouls>=4);
      badge.setAttribute('aria-label',(side==='us'?'ASM70':'Avversari')+': '+fouls+' falli di squadra nel quarto '+S.period);
    });
    const totals=new Map(S.players.map(p=>[String(p.id),{fouls:0,points:0}]));
    for(const event of S.events){
      if((event.side||'us')!=='us'||event.playerId==null)continue;
      const total=totals.get(String(event.playerId));
      if(!total)continue;
      if(event.type==='FOUL')total.fouls++;
      if(event.type==='1M')total.points++;
      if(event.type==='2M')total.points+=2;
      if(event.type==='3M')total.points+=3;
    }
    rosterGrid.querySelectorAll('[data-v3-pid]').forEach(button=>{
      const total=totals.get(button.dataset.v3Pid)||{fouls:0,points:0};
      const foulBadge=button.querySelector('.v3PlayerFouls');
      const ptsBadge=button.querySelector('.v3PlayerPts');
      if(foulBadge){
        const label='F '+total.fouls+'/5';
        if(foulBadge.textContent!==label)foulBadge.textContent=label;
        foulBadge.classList.toggle('warn',total.fouls===4);
        foulBadge.classList.toggle('out',total.fouls>=5);
      }
      if(ptsBadge){
        const label='PT '+total.points;
        if(ptsBadge.textContent!==label)ptsBadge.textContent=label;
      }
    });
  }
  // Non ricreare le tessere ogni secondo quando si aggiorna il cronometro.
  // Così il dito trova sempre lo stesso giocatore nello stesso punto.
  renderPlayers=function(){
    if(!S)return;
    const signature=rosterSignature();
    if(signature===renderedRoster)return;
    renderedRoster=signature;
    const n=S.players.length;
    const cols=n>18?4:3;
    rosterGrid.style.setProperty('--v3-cols',cols);
    rosterGrid.style.setProperty('--v3-rows',Math.max(1,Math.ceil(n/cols)));
    rosterGrid.innerHTML=n?S.players.map(p=>
      '<button type="button" class="v3Player" data-v3-pid="'+esc(p.id)+'" title="'+esc(p.name)+'" aria-label="Registra azione per '+esc(p.name)+' maglia '+esc(p.num)+'">'+
      '<span class="v3PlayerMain"><strong class="v3Num">#'+esc(p.num)+'</strong><span class="v3Name">'+esc(shortPlayerName(p))+'</span></span>'+
      '<span class="v3PlayerMeta"><span class="v3PlayerFouls">F 0/5</span><span class="v3PlayerPts">PT 0</span></span></button>'
    ).join(''):'<div class="v3NoPlayers">Nessun giocatore convocato</div>';
  };
  renderOpponents=function(){};

  function chooseAction(type){
    if(!S)return toast('Avvia prima una partita');
    if(!Object.prototype.hasOwnProperty.call(actionNames,type))return;
    selectedAction=type;
    refreshCapture();
  }

  function capturePlayer(playerId){
    if(!S)return;
    if(!selectedAction){
      document.querySelector('#v3ActionLabel').textContent='Prima tocca un’azione sopra';
      return;
    }
    const now=performance.now();
    if(now-lastPlayerTap<300)return; // Protezione dai doppi tocchi involontari.
    const player=findPlayer('us',playerId);
    if(!player)return;
    lastPlayerTap=now;
    const type=selectedAction;
    S.events.push({id:uid(),side:'us',playerId:player.id,type,
      period:S.period,clock:S.clock,at:new Date().toISOString()});
    if(!repeatAction)selectedAction=null;
    save();
    renderAll();
    const button=[...rosterGrid.querySelectorAll('[data-v3-pid]')]
      .find(b=>b.dataset.v3Pid===String(player.id));
    if(button){
      button.classList.add('v3Flash');
      setTimeout(()=>button.classList.remove('v3Flash'),350);
    }
    if(navigator.vibrate)navigator.vibrate(16);
  }

  rosterGrid.addEventListener('click',event=>{
    const button=event.target.closest('[data-v3-pid]');
    if(button&&rosterGrid.contains(button))capturePlayer(button.dataset.v3Pid);
  });
  document.querySelectorAll('[data-qact]').forEach(button=>{
    button.addEventListener('click',()=>chooseAction(button.dataset.qact));
  });
  document.querySelector('#quickMore').addEventListener('click',()=>chooseAction('BLK'));
  const opponentFoulButton=document.querySelector('#v3OppFoul');
  if(opponentFoulButton)opponentFoulButton.addEventListener('click',()=>{
    if(!S)return toast('Avvia prima una partita');
    const now=performance.now();
    if(now-lastOppFoulTap<250)return;
    lastOppFoulTap=now;
    S.events.push({id:uid(),side:'opp',playerId:null,type:'FOUL',
      label:'Fallo avversari · numero non rilevato',period:S.period,clock:S.clock,
      at:new Date().toISOString()});
    save();
    renderAll();
    toast('Fallo avversari Q'+S.period+': '+teamFouls('opp'));
    if(navigator.vibrate)navigator.vibrate(16);
  });

  // Cronologia V3: ogni riga ha un proprio comando di eliminazione.
  // I totali vengono sempre ricalcolati dagli eventi rimasti, anche per
  // canestri e falli cancellati nel mezzo della partita.
  let renderedHistoryState=null;
  let renderedHistorySignature='';
  renderEvents=function(){
    if(!S||document.querySelector('#tabHistory').classList.contains('hidden'))return;
    const signature=S.events.map((e,i)=>String(e.id??'legacy_'+i)).join('|');
    if(renderedHistoryState===S&&renderedHistorySignature===signature)return;
    renderedHistoryState=S;
    renderedHistorySignature=signature;
    if(!S.events.length){
      eventList.innerHTML='<div class="empty">Nessun evento. Ogni nuova azione apparirà qui e potrà essere eliminata singolarmente.</div>';
      return;
    }
    const labels=Object.fromEntries(actionDefs.map(item=>[item[0],item[1]]));
    eventList.innerHTML=historyRows().reverse().map((e,reverseIndex)=>{
      const side=sideOf(e),p=e.playerId?findPlayer(side,e.playerId):null;
      const team=side==='us'?S.team:S.opponent;
      const action=labels[e.type]||e.label||e.type;
      const eventIndex=S.events.length-1-reverseIndex;
      const number=p?'#'+esc(p.num):'—';
      return '<div class="event '+(side==='opp'?'oppEvent':'usEvent')+'">'+
        '<div class="etime">Q'+esc(e.period)+' '+fmt(e.clock)+'</div>'+
        '<div class="eventTeam" title="'+esc(team)+'">'+esc(team)+'</div>'+
        '<div class="enum">'+number+'</div>'+
        '<div class="elabel" title="'+esc((p?.name?p.name+' · ':'')+action)+'">'+
          (p?.name?esc(p.name)+' · ':'')+esc(action)+'</div>'+
        '<div class="eventScore">'+e.scoreUs+'-'+e.scoreOpp+'</div>'+
        '<button type="button" class="v3EventDelete" data-v3-event-index="'+eventIndex+'" data-v3-event-id="'+esc(e.id??'')+'" '+
          'aria-label="Elimina evento Q'+esc(e.period)+' '+fmt(e.clock)+' '+esc(team)+' '+esc(action)+'">Elimina</button></div>';
    }).join('');
  };

  function swapCourtForEvent(court,event){
    if(event.type!=='SUB'||sideOf(event)!=='us'||!event.otherPlayerId)return;
    const a=String(event.playerId),b=String(event.otherPlayerId);
    if(!court.has(a)||!court.has(b))return;
    const old=court.get(a);
    court.set(a,court.get(b));
    court.set(b,old);
  }
  function removeSelectedEvent(index,expectedId){
    const event=S?.events?.[index];
    if(!event||String(event.id??'')!==expectedId){
      toast('La cronologia è cambiata: riapri la riga');
      renderedHistorySignature='';
      renderEvents();
      return;
    }
    const side=sideOf(event);
    const p=event.playerId?findPlayer(side,event.playerId):null;
    const team=side==='us'?S.team:S.opponent;
    const action=event.label||actionNames[event.type]||event.type;
    const description='Q'+event.period+' · '+fmt(event.clock)+' · '+team+
      (p?' · #'+p.num+' '+p.name:'')+' · '+action;
    if(!confirm('Eliminare SOLO questo evento?\n\n'+description+
      '\n\nLe altre righe rimarranno. Punteggio, falli e statistiche saranno ricalcolati.'))return;

    // I cambi presenti in vecchie partite V2 modificano anche il quintetto.
    // Ricava la situazione iniziale e riapplica i cambi sopravvissuti.
    let initialCourt=null;
    if(event.type==='SUB'){
      initialCourt=new Map(S.players.map(player=>[String(player.id),!!player.onCourt]));
      for(let i=S.events.length-1;i>=0;i--)swapCourtForEvent(initialCourt,S.events[i]);
    }
    S.events.splice(index,1);
    if(initialCourt){
      S.events.forEach(e=>swapCourtForEvent(initialCourt,e));
      S.players.forEach(player=>{player.onCourt=initialCourt.get(String(player.id))??player.onCourt});
    }
    save();
    renderAll();
    toast('Riga eliminata · statistiche aggiornate');
  }
  eventList.addEventListener('click',event=>{
    const button=event.target.closest('.v3EventDelete');
    if(!button||!eventList.contains(button))return;
    removeSelectedEvent(Number(button.dataset.v3EventIndex),button.dataset.v3EventId);
  });
  repeatButton.addEventListener('click',()=>{
    repeatAction=!repeatAction;
    refreshCapture();
  });

  function closeMenu(){
    menu.classList.remove('v3Open');
    menuToggle.setAttribute('aria-expanded','false');
  }
  menuToggle.addEventListener('click',()=>{
    const open=menu.classList.toggle('v3Open');
    menuToggle.setAttribute('aria-expanded',String(open));
  });
  document.addEventListener('click',event=>{
    if(!menu.contains(event.target)&&event.target!==menuToggle)closeMenu();
  });
  document.addEventListener('keydown',event=>{
    if(event.key==='Escape')closeMenu();
  });
  function updateReviewMode(){
    document.querySelector('#gameView').classList.toggle('v3Review',
      document.querySelector('#tabLive').classList.contains('hidden'));
  }
  menu.querySelectorAll('button').forEach(button=>{
    button.addEventListener('click',()=>{
      closeMenu();
      updateReviewMode();
    });
  });

  const originalShowGame=showGame;
  showGame=function(){
    selectedAction=null;
    repeatAction=false;
    renderedRoster='';
    document.documentElement.classList.add('v3Playing');
    document.body.classList.add('v3Playing');
    closeMenu();
    originalShowGame();
    updateReviewMode();
    refreshCapture();
  };
  const originalShowSetup=showSetup;
  showSetup=function(){
    document.documentElement.classList.remove('v3Playing');
    document.body.classList.remove('v3Playing');
    closeMenu();
    originalShowSetup();
  };
  const originalRenderAll=renderAll;
  renderAll=function(){
    originalRenderAll();
    refreshLiveCounters();
    refreshCapture();
    refreshLastEvent();
  };
  refreshCapture();
})();
