/* ============================================================
   MAPA — mapa operacional em tempo real (CMD001-B), via Leaflet
   (CDN) + OpenStreetMap. Mostra a rota (paradas A→B→C...) e a
   posição de cada veículo (simulada na demonstração, GPS real no
   piloto), com a fonte da posição sempre visível (nunca escondida).

   CMD005-C — refinamento visual e operacional:
   - cinco cores padronizadas (verde, azul, amarelo, vermelho, cinza);
   - agrupamento com contagem quando vários veículos estão no mesmo
     ponto da tela; o grupo fica ancorado na posição REAL de um dos
     veículos e se expande ao clicar (rótulos afastados em pixels, com
     linha fina até a coordenada verdadeira) — nenhuma coordenada
     geográfica é criada ou alterada;
   - filtros por situação, prefixo e sentido; tela cheia; enquadramento
     automático do percurso Candeias–Madre de Deus; aviso de GPS real
     ou simulação conforme o estado efetivo da transmissão.
   ============================================================ */
(function(){
  // Situação detalhada (texto) de cada status recebido do simulador ou do
  // backend real. A cor vem sempre de CATEGORIAS, nunca daqui.
  const SITUACOES = {
    "em-viagem":"Em viagem","em-movimento":"Em movimento",parado:"Parado",
    aguardando:"Aguardando saída",liberada:"Saída liberada",atrasado:"Em viagem · atrasado",
    "sem-sinal":"Sem sinal",indisponivel:"Indisponível","fora-de-turno":"Fora de turno",
    finalizado:"Viagem concluída",retornando:"Retornando",
    "velocidade-indisponivel":"Velocidade indisponível",
  };
  const CATEGORIAS = {
    viagem:{rotulo:"Em viagem",cor:"#15803d",texto:"#fff"},
    aguardando:{rotulo:"Aguardando saída",cor:"#1d4ed8",texto:"#fff"},
    congestionamento:{rotulo:"Congestionamento",cor:"#facc15",texto:"#2b2200"},
    critica:{rotulo:"Pane ou ocorrência crítica",cor:"#b91c1c",texto:"#fff"},
    indisponivel:{rotulo:"Indisponível ou sem sinal",cor:"#6b7280",texto:"#fff"},
  };
  const ORDEM = Object.keys(CATEGORIAS);
  const normalizar = s => String(s ?? "").trim().toUpperCase();
  const RAIO_TERMINAL_M = 400;
  const RAIO_GRUPO_M = 400; // CMD005-G: só agrupa veículos a até 400 m um do outro

  function distanciaM(a,b){
    const r=6371000, rad=Math.PI/180;
    const dLat=(b.lat-a.lat)*rad, dLng=(b.lng-a.lng)*rad;
    const h=Math.sin(dLat/2)**2+Math.cos(a.lat*rad)*Math.cos(b.lat*rad)*Math.sin(dLng/2)**2;
    return 2*r*Math.asin(Math.sqrt(h));
  }

  // Classifica um veículo em uma das cinco categorias oficiais. `noTerminal`
  // diz se a posição real está a até 400 m de um terminal (A ou C): um
  // veículo parado ali aguarda saída; parado no meio da via segue em viagem.
  function classificar(pos, ocorrencia, noTerminal){
    const detalhe = SITUACOES[pos.status] || "Situação não informada";
    if(ocorrencia?.kind==="congestionamento") return {cat:"congestionamento",detalhe:ocorrencia.rotulo};
    if(ocorrencia?.kind==="quebra"||ocorrencia?.kind==="acidente") return {cat:"critica",detalhe:ocorrencia.rotulo};
    if(pos.origem==="gps"&&pos.fresh===false&&!["indisponivel","fora-de-turno"].includes(pos.status))
      return {cat:"indisponivel",detalhe:"Sem sinal · última posição conhecida",marca:"sem-sinal"};
    switch(pos.status){
      case "sem-sinal": return {cat:"indisponivel",detalhe:pos.origem==="gps"?"Sem sinal · última posição conhecida":"Sem sinal",marca:"sem-sinal"};
      case "indisponivel": return {cat:"indisponivel",detalhe,marca:"indisponivel"};
      case "fora-de-turno": return {cat:"indisponivel",detalhe,marca:"fora-de-turno"};
      case "aguardando": case "liberada": case "finalizado": return {cat:"aguardando",detalhe};
      case "parado": case "velocidade-indisponivel":
        return noTerminal?{cat:"aguardando",detalhe:detalhe+" no terminal"}:{cat:"viagem",detalhe:detalhe+" na via"};
      case "em-viagem": case "em-movimento": case "retornando": case "atrasado": return {cat:"viagem",detalhe,atraso:pos.status==="atrasado"};
      default: return {cat:"indisponivel",detalhe,marca:"indisponivel"};
    }
  }

  // Agrupa pontos de tela próximos (menos de `raio` px do ponto-semente).
  // Âncora do grupo = o membro mais próximo do centro do grupo, ou seja,
  // sempre a posição real de um veículo — nunca um centroide inventado.
  // CMD005-G: `vizinho(i,j)` (opcional) exige também proximidade GEOGRÁFICA:
  // com o mapa afastado, 34 px podem ser mais de 1 km de estrada.
  function agrupar(pontos, raio=34, vizinho=null){
    const livres=pontos.map((p,i)=>i), grupos=[];
    const perto=(a,b)=>Math.hypot(pontos[a].x-pontos[b].x,pontos[a].y-pontos[b].y)<raio&&(!vizinho||a===b||vizinho(a,b));
    while(livres.length){
      let melhor=livres[0], max=-1;
      for(const i of livres){
        let n=0; for(const j of livres) if(perto(i,j)) n++;
        if(n>max){max=n;melhor=i;}
      }
      const membros=livres.filter(j=>perto(melhor,j));
      for(const j of membros) livres.splice(livres.indexOf(j),1);
      const cx=membros.reduce((s,j)=>s+pontos[j].x,0)/membros.length, cy=membros.reduce((s,j)=>s+pontos[j].y,0)/membros.length;
      let ancora=membros[0], d=Infinity;
      for(const j of membros){const dj=Math.hypot(pontos[j].x-cx,pontos[j].y-cy); if(dj<d){d=dj;ancora=j;}}
      grupos.push({membros,ancora});
    }
    return grupos;
  }

  // Desloca apenas os rótulos em pixels. A posição armazenada continua no
  // ponto original e a linha fina mostra a âncora no terminal.
  const EXPANSAO_MS = 60000; // grupo aberto à mão recolhe sozinho
  function distribuir(pontos, largura, altura, reservas=[]){
    const caixas=reservas.map(p=>({x:p.x,y:p.y,w:p.w||30,h:p.h||30}));
    return pontos.map(p=>{
      const w=Math.max(40,String(p.prefixo).length*8+18), h=30;
      const dentro=(x,y)=>x>=w/2+4&&x<=largura-w/2-4&&y>=h/2+4&&y<=altura-h/2-4;
      const cabe=(x,y)=>dentro(x,y)&&!caixas.some(b=>Math.abs(b.x-x)<(b.w+w)/2+3&&Math.abs(b.y-y)<(b.h+h)/2+3);
      const x0=Math.max(w/2+4,Math.min(largura-w/2-4,p.x));
      const y0=Math.max(h/2+4,Math.min(altura-h/2-4,p.y));
      let escolhido;
      for(let r=0;r<=12&&!escolhido;r++){
        for(let j=-r;j<=r&&!escolhido;j++){
          for(let i=-r;i<=r&&!escolhido;i++){
            if(Math.max(Math.abs(i),Math.abs(j))!==r)continue;
            const x=x0+i*(w+3),y=y0+j*(h+3);
            if(cabe(x,y))escolhido={x,y};
          }
        }
      }
      if(!escolhido){
        for(let y=h/2+4;y<=altura-h/2-4&&!escolhido;y+=h+3)
          for(let x=w/2+4;x<=largura-w/2-4&&!escolhido;x+=w+3)
            if(cabe(x,y))escolhido={x,y};
      }
      if(!escolhido)return {x:p.x,y:p.y,w,h};
      caixas.push({...escolhido,w,h});
      return {...escolhido,w,h};
    });
  }

  // CMD003 seção 02 — percurso configurável, sem linhas retas como trajeto
  // real: `rota.tracado` (pontos levantados seguindo a via) quando existir;
  // senão uma curva suave por trecho, apenas como aproximação visual.
  function curvaSuave(a, b, lado){
    const pontos = [];
    const N = 5;
    const dLat = b.lat - a.lat, dLng = b.lng - a.lng;
    const dist = Math.hypot(dLat, dLng) || 1e-9;
    const perpLat = -dLng / dist, perpLng = dLat / dist;
    const offset = Math.min(dist * 0.28, 0.02);
    for(let i=1;i<N;i++){
      const t = i / N;
      const bojo = Math.sin(t * Math.PI) * offset * lado;
      pontos.push([a.lat + dLat*t + perpLat*bojo, a.lng + dLng*t + perpLng*bojo]);
    }
    return pontos;
  }
  function tracarPercurso(paradas, tracado){
    if(tracado && tracado.length) return tracado.map(p => Array.isArray(p) ? p : [p.lat,p.lng]);
    const pontos = [[paradas[0].lat, paradas[0].lng]];
    for(let i=0;i<paradas.length-1;i++){
      pontos.push(...curvaSuave(paradas[i], paradas[i+1], i%2===0?1:-1));
      pontos.push([paradas[i+1].lat, paradas[i+1].lng]);
    }
    return pontos;
  }

  function el(tag, props={}, ...filhos){
    const e=document.createElement(tag);
    for(const [k,v] of Object.entries(props)){
      if(k==="class")e.className=v; else if(k==="text")e.textContent=v; else e.setAttribute(k,v);
    }
    e.append(...filhos.filter(Boolean));
    return e;
  }

  function criar(containerId, paradas, tracado){
    const map = L.map(containerId, { scrollWheelZoom:true, zoomSnap:0.25, zoomDelta:0.5 });
    L.tileLayer("https://{s}.tile.openstreetmap.org/{z}/{x}/{y}.png", {
      maxZoom: 18, attribution: "© OpenStreetMap"
    }).addTo(map);

    const pontos = tracarPercurso(paradas, tracado);
    L.polyline(pontos, { color:"#2a3f86", weight:4, opacity:.6, dashArray:"6 6", smoothFactor:1 }).addTo(map);

    const indices=[window.COOP?.PONTO_A_INDEX??0,window.COOP?.PONTO_B_INDEX??Math.floor(paradas.length/2),window.COOP?.PONTO_C_INDEX??paradas.length-1];
    const pontosControle=[];
    indices.forEach((i,n) => {
      const p=paradas[i];
      if(!p||indices.indexOf(i)!==n)return;
      const letra="ABC"[n];
      const ll=[p.lat,p.lng];
      pontosControle.push(ll);
      L.marker(ll,{icon:L.divIcon({className:"coop-ponto",html:letra,iconSize:[30,30],iconAnchor:[15,15]}),zIndexOffset:-500,
        title:letra+" · "+p.nome}).addTo(map).bindPopup(el("strong",{text:letra+" · "+p.nome}));
    });
    const terminais=[paradas[indices[0]],paradas[indices[2]]].filter(Boolean);

    const estado={marcadores:new Map(),grupos:new Map(),posicoes:new Map(),base:new Map(),origem:paradas[0],
      real:!!window.GPSReal?.ativo(),controle:pontosControle,terminais,
      rota:L.latLngBounds(pontos.concat(paradas.map(p=>[p.lat,p.lng]))),
      filtros:{cats:new Set(ORDEM),prefixo:"",sentido:""},expandido:null,usuarioMoveu:false,
      transmissao:{falha:false,recebidoEm:null,ultimoTick:null}};
    map._coopFrota=estado;
    montarControles(map);
    enquadrar(map);
    map.on("movestart",()=>{if(!estado.ajustando)estado.usuarioMoveu=true;});
    map.on("dragstart",()=>{estado.centrar=false;});
    // abrir uma ficha desloca o mapa sozinho: não conta como ajuste do usuário
    map.on("autopanstart",()=>{estado.ajustando=true;map.once("moveend",()=>{estado.ajustando=false;});});
    map.on("zoomstart",()=>{if(!estado.ajustando)estado.expandido=null;});
    map.on("click",()=>{if(estado.expandido){estado.expandido=null;desenhar(map);}});
    map.on("moveend zoomend",()=>desenhar(map));
    if(window.ResizeObserver){
      let ultimo="";
      const ro=new ResizeObserver(()=>{
        const c=map.getContainer(), chave=c.clientWidth+"x"+c.clientHeight;
        if(chave===ultimo)return; ultimo=chave;
        map.invalidateSize({animate:false});
        if(!estado.usuarioMoveu)enquadrar(map);
        desenhar(map);
      });
      ro.observe(map.getContainer());
      map.on("unload",()=>ro.disconnect());
    }else map.on("resize",()=>desenhar(map));
    const redesenhar=()=>desenhar(map);
    document.addEventListener("coop-ocorrencias-atualizadas",redesenhar);
    map.on("unload",()=>document.removeEventListener("coop-ocorrencias-atualizadas",redesenhar));
    const relogio=setInterval(()=>{
      if(estado.expandido&&Date.now()-estado.expandidoEm>EXPANSAO_MS)desenhar(map);else atualizarAviso(map);
    },5000);
    map.on("unload",()=>clearInterval(relogio));
    if(!estado.real&&window.DB){
      Promise.all([DB.all("veiculos"),DB.all("pessoas"),DB.all("sessoesCondutor")]).then(([veiculos,pessoas,sessoes])=>{
        const nomes=new Map(pessoas.map(p=>[p.id,p.nome]));
        const condutores=new Map(sessoes.filter(s=>!s.encerradoEm).map(s=>[s.veiculoId,s.motoristaId]));
        estado.base=new Map(veiculos.map(v=>[v.id,{
          veiculoId:v.id,prefixo:v.prefixo,lat:estado.origem.lat,lng:estado.origem.lng,
          status:v.situacao==="Ativo"?"aguardando":"indisponivel",situacao:v.situacao,
          motorista:nomes.get(condutores.get(v.id)||v.motoristaId),placa:v.placa,origem:"simulacao",
        }]));
        desenhar(map);
      }).catch(()=>{});
    }
    atualizarAviso(map);
    return map;
  }

  // CMD005-G: enquadra SEMPRE o percurso operacional A–B–C, e nada além dele.
  // Veículo fora do percurso não afasta mais o mapa: é contado no aviso
  // ("fora da área do percurso") e localizável pela busca.
  function enquadrar(map){
    const estado=map._coopFrota;
    const {x:largura,y:altura}=map.getSize();
    if(largura<80||altura<80)return;
    const caixa=map.getContainer().getBoundingClientRect();
    const barra=map.getContainer().querySelector(".coop-mapa-botoes")?.getBoundingClientRect();
    const rod=map.getContainer().querySelector(".coop-mapa-rodape")?.getBoundingClientRect();
    const topo=barra&&barra.height?Math.min(altura*.3,barra.bottom-caixa.top+8):50;
    const base=rod&&rod.height?Math.min(altura*.3,caixa.bottom-rod.top+8):40;
    estado.ajustando=true;
    map.setMinZoom(0);
    map.fitBounds(estado.rota,{paddingTopLeft:[26,topo],paddingBottomRight:[26,base],animate:false,maxZoom:15});
    // Limite de afastamento: a partir do percurso inteiro, só mais 1,5 nível.
    map.setMinZoom(Math.max(0,map.getZoom()-1.5));
    estado.ajustando=false;
  }

  function montarControles(map){
    const estado=map._coopFrota;
    // Zoom sobe para o canto livre; a barra fica no canto superior esquerdo
    // (o percurso vai de Candeias, a nordeste, a Madre de Deus, a sudoeste).
    const barra=L.control({position:"topleft"});
    barra.onAdd=()=>{
      const contagem=el("span",{class:"coop-mapa-badge"});
      const btnFiltros=el("button",{type:"button",class:"coop-mapa-btn","aria-expanded":"false",title:"Filtrar veículos"},el("span",{text:"Filtros"}),contagem);
      const btnPercurso=el("button",{type:"button",class:"coop-mapa-btn",title:"Enquadrar todo o percurso Candeias–Madre de Deus"},el("span",{text:"Percurso"}));
      const btnCheia=el("button",{type:"button",class:"coop-mapa-btn coop-mapa-btn-cheia",title:"Mapa em tela cheia","aria-pressed":"false"},el("span",{text:"Tela cheia"}));
      const cats=ORDEM.map(k=>{
        const cb=el("input",{type:"checkbox",checked:"",value:k});
        cb.onchange=()=>{cb.checked?estado.filtros.cats.add(k):estado.filtros.cats.delete(k);estado.expandido=null;desenhar(map);};
        const n=el("b",{class:"coop-mapa-n"});
        return {k,n,cb,lbl:el("label",{class:"coop-mapa-cat"},cb,el("i",{style:"background:"+CATEGORIAS[k].cor}),el("span",{text:CATEGORIAS[k].rotulo}),n)};
      });
      const prefixo=el("input",{type:"search",placeholder:"Ex.: 007",class:"coop-mapa-campo","aria-label":"Filtrar ou localizar por prefixo",autocomplete:"off"});
      const sentido=el("select",{class:"coop-mapa-campo","aria-label":"Sentido da viagem"},
        el("option",{value:"",text:"Ida e volta"}),el("option",{value:"ida",text:"Ida"}),el("option",{value:"volta",text:"Volta"}));
      const msg=el("output",{"aria-live":"polite",class:"coop-mapa-msg"});
      const localizar=el("button",{type:"submit",class:"coop-mapa-acao",text:"Localizar"});
      const limpar=el("button",{type:"button",class:"coop-mapa-acao sec",text:"Limpar filtros"});
      const painelId="coopFiltros"+Math.random().toString(36).slice(2,8);
      const painel=el("form",{class:"coop-mapa-filtros",id:painelId,hidden:""},
        el("fieldset",{},el("legend",{text:"Situação"}),...cats.map(c=>c.lbl)),
        el("div",{class:"coop-mapa-linha"},el("label",{},el("span",{text:"Prefixo"}),prefixo),el("label",{},el("span",{text:"Sentido"}),sentido)),
        el("div",{class:"coop-mapa-linha"},localizar,limpar),msg);
      btnFiltros.setAttribute("aria-controls",painelId);
      btnFiltros.onclick=()=>{
        const abrir=painel.hidden;painel.hidden=!abrir;btnFiltros.setAttribute("aria-expanded",String(abrir));
        // O painel nunca passa por cima do aviso de fonte: cabe no espaço livre do mapa.
        if(abrir){
          const c=map.getContainer().getBoundingClientRect(), p=painel.getBoundingClientRect();
          const rod=map.getContainer().querySelector(".coop-mapa-rodape")?.getBoundingClientRect();
          const limite=(rod&&rod.height?rod.top:c.bottom)-p.top-8;
          painel.style.maxHeight=Math.max(120,limite)+"px";
        }
        desenhar(map);
      };
      prefixo.oninput=()=>{estado.filtros.prefixo=normalizar(prefixo.value);msg.textContent="";estado.expandido=null;desenhar(map);};
      sentido.onchange=()=>{estado.filtros.sentido=sentido.value;estado.expandido=null;desenhar(map);};
      limpar.onclick=()=>{
        estado.filtros={cats:new Set(ORDEM),prefixo:"",sentido:""};prefixo.value="";sentido.value="";msg.textContent="";
        cats.forEach(c=>c.cb.checked=true);estado.expandido=null;estado.foco=null;desenhar(map);
      };
      painel.onsubmit=e=>{
        e.preventDefault();
        const busca=normalizar(prefixo.value);
        if(!busca){msg.textContent="Informe o prefixo.";return;}
        const pos=(estado.todos||[]).find(p=>casaPrefixo(p.prefixo,busca,true));
        if(!pos){msg.textContent="Prefixo não localizado.";return;}
        if(!estado.visiveis.includes(pos)){msg.textContent="Veículo "+pos.prefixo+" oculto pelo filtro de situação ou sentido.";return;}
        estado.foco=pos.veiculoId;estado.usuarioMoveu=true;
        msg.textContent="Veículo "+pos.prefixo+" localizado.";
        estado.ajustando=true;map.setView([pos.lat,pos.lng],Math.max(map.getZoom(),15),{animate:false});estado.ajustando=false;
        desenhar(map);
        estado.marcadores.get(pos.veiculoId)?.marker.openPopup();
      };
      btnPercurso.onclick=()=>{estado.usuarioMoveu=false;estado.expandido=null;estado.foco=null;enquadrar(map);desenhar(map);};
      btnCheia.onclick=()=>alternarTelaCheia(map);
      estado.ui={contagem,cats,btnCheia,msg,prefixo};
      const raiz=el("div",{class:"coop-mapa-barra"},el("div",{class:"coop-mapa-botoes"},btnFiltros,btnPercurso,btnCheia),painel);
      L.DomEvent.disableClickPropagation(raiz);
      L.DomEvent.disableScrollPropagation(raiz);
      return raiz;
    };
    map.zoomControl.setPosition("topright");
    barra.addTo(map);

    // Rodapé: aviso de fonte (GPS real/simulação) e legenda padronizada.
    const rodape=L.control({position:"bottomright"});
    rodape.onAdd=()=>{
      const aviso=el("div",{class:"coop-mapa-aviso",role:"status","aria-live":"polite"});
      const legenda=el("details",{class:"coop-mapa-legenda"},el("summary",{text:"Legenda"}),
        el("ul",{},...ORDEM.map(k=>el("li",{},el("i",{style:"background:"+CATEGORIAS[k].cor}),el("span",{text:CATEGORIAS[k].rotulo}))),
          el("li",{},el("i",{class:"tracejado"}),el("span",{text:"Cinza tracejado: sem sinal, última posição"})),
          el("li",{},el("i",{class:"grupo",text:"5"}),el("span",{text:"Vários veículos no mesmo ponto: toque para expandir"}))));
      legenda.addEventListener("toggle",()=>desenhar(map));
      estado.ui.aviso=aviso;
      const raiz=el("div",{class:"coop-mapa-rodape"},aviso,legenda);
      L.DomEvent.disableClickPropagation(raiz);
      L.DomEvent.disableScrollPropagation(raiz);
      return raiz;
    };
    rodape.addTo(map);
  }

  function casaPrefixo(prefixo, busca, exato){
    const p=normalizar(prefixo);
    if(!busca)return true;
    if(/^\d+$/.test(busca)&&/^\d+$/.test(p)&&Number(p)===Number(busca))return true;
    return exato?p===busca:p.includes(busca);
  }

  // Tela cheia do próprio mapa (TV, tablet, computador). No iPhone, onde o
  // Safari não oferece tela cheia para elementos, usa o modo "janela inteira".
  function alternarTelaCheia(map){
    const estado=map._coopFrota, alvo=map.getContainer();
    const ligado=()=>document.fullscreenElement===alvo||alvo.classList.contains("coop-mapa-cheio");
    const sincronizar=()=>{
      const on=ligado();
      estado.ui?.btnCheia.setAttribute("aria-pressed",String(on));
      if(estado.ui?.btnCheia)estado.ui.btnCheia.firstChild.textContent=on?"Sair da tela cheia":"Tela cheia";
      setTimeout(()=>{map.invalidateSize({animate:false});if(!estado.usuarioMoveu)enquadrar(map);desenhar(map);},80);
    };
    const sairSimulado=()=>{alvo.classList.remove("coop-mapa-cheio");document.documentElement.classList.remove("coop-sem-rolagem");sincronizar();};
    if(!estado.ouvindoTela){
      estado.ouvindoTela=true;
      document.addEventListener("fullscreenchange",sincronizar);
      document.addEventListener("keydown",e=>{if(e.key==="Escape"&&alvo.classList.contains("coop-mapa-cheio"))sairSimulado();});
    }
    if(ligado()){
      if(document.fullscreenElement===alvo)document.exitFullscreen?.(); else sairSimulado();
      return;
    }
    const simulado=()=>{alvo.classList.add("coop-mapa-cheio");document.documentElement.classList.add("coop-sem-rolagem");sincronizar();};
    if(alvo.requestFullscreen&&document.fullscreenEnabled!==false){
      // Alguns navegadores embutidos (TV, app) nunca respondem ao pedido:
      // sem resposta em 1 s, entra o modo "janela inteira".
      let respondeu=false;
      alvo.requestFullscreen().then(()=>{respondeu=true;}).catch(()=>{respondeu=true;simulado();});
      setTimeout(()=>{if(!respondeu&&document.fullscreenElement!==alvo&&!alvo.classList.contains("coop-mapa-cheio"))simulado();},1000);
    }else simulado();
  }

  // CMD005-G — só aparecem com base real: saída e chegada da viagem (escala
  // simulada, ou início/previsão registrados pelo servidor no GPS real).
  const emPercurso=cls=>cls&&!["aguardando","indisponivel"].includes(cls.cat);
  function tempoPercurso(pos,cls,agora=Date.now()){
    if(!emPercurso(cls)||!pos.inicioEm||agora<pos.inicioEm)return null;
    const m=Math.floor((agora-pos.inicioEm)/60000);
    return m>=60?Math.floor(m/60)+" h "+String(m%60).padStart(2,"0")+" min":m+" min";
  }
  function previsaoChegada(pos,cls){
    return emPercurso(cls)&&pos.chegadaEm?new Date(pos.chegadaEm).toLocaleTimeString("pt-BR",{hour:"2-digit",minute:"2-digit"}):null;
  }

  // Acompanha um veículo: destaca e mantém centralizado a cada nova posição.
  // Arrastar o mapa pausa a centralização até escolher de novo.
  function acompanharVeiculo(map,veiculoId){
    const estado=map._coopFrota;
    estado.seguindo=veiculoId||null;estado.centrar=!!veiculoId;estado.expandido=null;
    if(!veiculoId){estado.usuarioMoveu=false;enquadrar(map);}
    else if(!centralizar(map,true)){estado.usuarioMoveu=false;enquadrar(map);}
    desenhar(map);
  }
  function centralizar(map,aproximar){
    const estado=map._coopFrota, pos=estado.centrar&&(estado.posicoes.get(estado.seguindo)||estado.base.get(estado.seguindo));
    if(!pos)return false;
    estado.usuarioMoveu=true;estado.ajustando=true;
    map.setView([pos.lat,pos.lng],aproximar?Math.max(map.getZoom(),14):map.getZoom(),{animate:false});
    estado.ajustando=false;
    return true;
  }
  function reenquadrar(map){const e=map?._coopFrota;if(!e||!e.usuarioMoveu||e.seguindo)return;e.usuarioMoveu=false;e.expandido=null;e.foco=null;enquadrar(map);desenhar(map);}

  // Seletor de veículos com os dados do escolhido. `veiculos` vem da tela (já
  // restrito a quem pode vê-los): [{id,prefixo}]. Sem posição, diz que não há.
  function painelAcompanhamento(map,alvo,veiculos){
    const estado=map._coopFrota, botoes=new Map();
    const barra=el("div",{class:"coop-acomp-lista",role:"group","aria-label":"Escolher veículo para acompanhar"});
    const dados=el("div",{class:"coop-acomp-dados","aria-live":"off"});
    const escolher=id=>{acompanharVeiculo(map,id);pintar();};
    for(const v of [{id:"",prefixo:"Todos"},...veiculos]){
      const b=el("button",{type:"button",class:"coop-acomp-btn"},el("i"),el("span",{text:v.prefixo}));
      b.onclick=()=>escolher(v.id);botoes.set(v.id,b);barra.append(b);
    }
    alvo.classList.add("coop-acomp");alvo.replaceChildren(barra,dados);
    function pintar(){
      const por=new Map((estado.todos||[]).map(p=>[p.veiculoId,p])), atual=estado.seguindo||"";
      for(const [id,b] of botoes){
        const p=por.get(id);
        b.setAttribute("aria-pressed",String(id===atual));
        b.classList.toggle("ocorrencia",!!p?._oc);
        b.firstChild.style.background=id?(p?CATEGORIAS[p._cls.cat].cor:"#cbd5e1"):"transparent";
        b.firstChild.hidden=!id;
      }
      dados.hidden=!atual;
      if(!atual)return dados.replaceChildren();
      const p=por.get(atual), nd="Não disponível";
      if(!p)return dados.replaceChildren(el("p",{class:"coop-acomp-vazio",text:estado.real?"Este veículo não está transmitindo GPS agora.":"Sem posição para este veículo agora."}));
      const c=p._cls, cat=CATEGORIAS[c.cat];
      const itens=[
        ["Situação",cat.rotulo+(c.detalhe&&c.detalhe!==cat.rotulo?" · "+c.detalhe:"")],
        ["Motorista",p.motorista||"Não informado"],
        ["Velocidade",Number.isFinite(p.velocidadeKmh)?Math.round(p.velocidadeKmh)+" km/h":nd],
        ["Tempo de percurso",tempoPercurso(p,c)||(emPercurso(c)?nd:"Fora de viagem")],
        ["Previsão de chegada",previsaoChegada(p,c)||(emPercurso(c)?nd:"Fora de viagem")],
        [p.origem==="gps"?"Última atualização do GPS":"Última atualização (simulação)",p.atualizadaEm?new Date(p.atualizadaEm).toLocaleString("pt-BR",{day:"2-digit",month:"2-digit",hour:"2-digit",minute:"2-digit",second:"2-digit"}):nd],
      ];
      if(p._oc)itens.unshift(["Ocorrência ativa",p._oc.rotulo]);
      dados.replaceChildren(...itens.map(([r,v],i)=>el("div",{class:p._oc&&!i?"alerta":""},el("small",{text:r}),el("b",{text:v}))));
    }
    estado.aoDesenhar=pintar;pintar();
  }

  function ficha(pos, cls){
    const bloco=document.createElement("div");
    bloco.append(el("strong",{text:"Veículo "+pos.prefixo}));
    const ocorrencia=window.OcorrenciasMapa?.porVeiculo(pos.prefixo,pos.origem);
    const itens=[
      ["Situação",CATEGORIAS[cls.cat].rotulo+(cls.detalhe&&cls.detalhe!==CATEGORIAS[cls.cat].rotulo?" · "+cls.detalhe:"")],
      ["Motorista",pos.motorista || "Não informado"],
      ["Ocorrência",ocorrencia?.rotulo],
      ["Placa",pos.placa],["Sentido",pos.sentido],["Atraso",pos.atrasoMin>0?Math.round(pos.atrasoMin)+" min":null],
      ["Velocidade",Number.isFinite(pos.velocidadeKmh)?Math.round(pos.velocidadeKmh)+" km/h":null],
      ["Tempo de percurso",tempoPercurso(pos,cls)],["Previsão de chegada",previsaoChegada(pos,cls)],
      ["Atualização",pos.atualizadaEm?new Date(pos.atualizadaEm).toLocaleTimeString("pt-BR"):null],
    ];
    for(const [rotulo,valor] of itens) if(valor) bloco.append(el("div",{text:rotulo+": "+valor}));
    bloco.append(el("span",{class:"coop-mapa-fonte",text:pos.origem==="gps"?(pos.fresh===false?"GPS · última posição conhecida":"GPS REAL"):"SIMULAÇÃO"}));
    return bloco;
  }

  function filtrar(estado, lista){
    const f=estado.filtros;
    return lista.filter(p=>f.cats.has(p._cls.cat)&&casaPrefixo(p.prefixo,f.prefixo,false)&&
      (!f.sentido||String(p.sentido||"").toLowerCase()===f.sentido));
  }

  // Caixas ocupadas pelos controles do mapa: rótulos não ficam por baixo.
  function caixasDeControle(map){
    const c=map.getContainer(), caixa=c.getBoundingClientRect();
    return [...c.querySelectorAll(".leaflet-control")].map(e=>e.getBoundingClientRect()).filter(r=>r.width&&r.height)
      .map(r=>({x:r.left-caixa.left+r.width/2,y:r.top-caixa.top+r.height/2,w:r.width+6,h:r.height+6}));
  }

  function desenhar(map){
    const estado=map._coopFrota;
    const {x:largura,y:altura}=map.getSize();
    if(largura<80||altura<80)return;
    const fonte=new Map(estado.base);
    for(const [id,pos] of estado.posicoes)fonte.set(id,{...fonte.get(id),...pos});
    const filtro=estado.filtro;
    const todos=[...fonte.values()].filter(p=>!filtro||filtro.has(p.veiculoId))
      .sort((a,b)=>String(a.prefixo).localeCompare(String(b.prefixo),"pt-BR",{numeric:true}));
    for(const p of todos){
      const oc=window.OcorrenciasMapa?.porVeiculo(p.prefixo,p.origem);
      const noTerminal=estado.terminais.some(t=>distanciaM(t,p)<=RAIO_TERMINAL_M);
      p._cls=classificar(p,oc,noTerminal);p._oc=oc;
    }
    estado.todos=todos;
    const visiveis=filtrar(estado,todos);
    estado.visiveis=visiveis;
    atualizarContagens(estado,todos,visiveis);

    const pixels=visiveis.map(pos=>({pos,...map.latLngToContainerPoint([pos.lat,pos.lng])}))
      .filter(p=>p.x>=-35&&p.y>=-35&&p.x<=largura+35&&p.y<=altura+35);
    const reservas=estado.controle.map(ll=>({...map.latLngToContainerPoint(ll),w:30,h:30})).concat(caixasDeControle(map));

    // CMD005-G: quem está em viagem nunca é agrupado com os parados do
    // terminal — antes, com a frota saindo do ponto A, o grupo de 30 engolia
    // também os veículos já em movimento. Cada conjunto agrupa só quem está
    // de fato próximo; ocorrência ativa, veículo buscado ou acompanhado ficam
    // sempre individuais.
    const parado=p=>["aguardando","indisponivel"].includes(p.pos._cls.cat);
    const sozinho=p=>p.pos._oc||p.pos.veiculoId===estado.foco||p.pos.veiculoId===estado.seguindo;
    const individuais=pixels.filter(sozinho), agrupados=[], area=largura*altura;
    const cabem=area>=250000?4:area>=120000?2:1; // grupo pequeno abre se há espaço
    if(estado.expandido&&Date.now()-estado.expandidoEm>EXPANSAO_MS)estado.expandido=null;
    for(const conjunto of [pixels.filter(p=>!sozinho(p)&&!parado(p)),pixels.filter(p=>!sozinho(p)&&parado(p))]){
      for(const g of agrupar(conjunto,34,(i,j)=>distanciaM(conjunto[i].pos,conjunto[j].pos)<=RAIO_GRUPO_M)){
        const membros=g.membros.map(i=>conjunto[i]), a=conjunto[g.ancora];
        if(membros.length<=cabem){individuais.push(...membros);continue;}
        // Grupo maior só abre por ação de alguém, e recolhe sozinho depois.
        const aberto=!!estado.expandido&&membros.some(p=>estado.expandido.has(p.pos.veiculoId));
        // Leque: os rótulos partem do ponto real da âncora; cada linha fina
        // liga o rótulo à coordenada verdadeira do veículo.
        if(aberto)individuais.push(...membros.map(p=>({...p,leque:{x:a.x,y:a.y}})));
        agrupados.push({membros,ancora:a,aberto});
      }
    }
    for(const g of agrupados)reservas.push({x:g.ancora.x,y:g.ancora.y,w:g.aberto?30:46,h:g.aberto?30:46});
    const layout=distribuir(individuais.map(p=>({x:p.leque?.x??p.x,y:p.leque?.y??p.y,prefixo:p.pos.prefixo})),largura,altura,reservas);

    const manter=new Set(individuais.map(p=>p.pos.veiculoId));
    for(const [id,{marker,linha}] of estado.marcadores)
      if(!manter.has(id)){marker.remove();linha.remove();estado.marcadores.delete(id);}
    for(const [,g] of estado.grupos)g.remove();
    estado.grupos.clear();

    for(let i=0;i<individuais.length;i++){
      const {pos,x,y}=individuais[i],d=layout[i], ancora=[pos.lat,pos.lng];
      const destino=map.containerPointToLatLng([d.x,d.y]);
      const cls=pos._cls, cat=CATEGORIAS[cls.cat], ocorrencia=pos._oc;
      const estilo=[pos.prefixo,cls.cat,cls.marca,cls.atraso,pos.origem,ocorrencia?.rotulo||"",estado.seguindo===pos.veiculoId,d.w].join("|");
      const criarIcone=()=>{
        const label=el("span",{text:pos.prefixo});
        label.style.backgroundColor=cat.cor;label.style.color=cat.texto;
        if(cls.marca==="sem-sinal")label.classList.add("coop-sem-sinal");
        const selo=ocorrencia?.simbolo||(cls.marca==="sem-sinal"?"?":cls.marca==="indisponivel"?"×":cls.marca==="fora-de-turno"?"–":cls.atraso?"!":"");
        if(selo)label.append(el("i",{class:"coop-ocorrencia-simbolo",text:selo}));
        if(pos.origem==="gps")label.classList.add("coop-veiculo-gps");
        if(ocorrencia)label.classList.add("coop-com-ocorrencia");
        if(estado.seguindo===pos.veiculoId)label.classList.add("coop-seguindo");
        return L.divIcon({className:"coop-veiculo",html:label,iconSize:[d.w,d.h],iconAnchor:[d.w/2,d.h/2],popupAnchor:[0,-d.h/2]});
      };
      const titulo=pos.prefixo+" · "+cat.rotulo+(cls.detalhe&&cls.detalhe!==cat.rotulo?" · "+cls.detalhe:"");
      let item=estado.marcadores.get(pos.veiculoId);
      if(!item){
        const marker=L.marker(destino,{icon:criarIcone(),title:titulo,alt:"Veículo "+pos.prefixo})
          .addTo(map).bindPopup(()=>ficha(item.pos,item.cls));
        const linha=L.polyline([], {color:"#334155",weight:1.5,opacity:.6,interactive:false}).addTo(map);
        item={marker,linha,pos,cls,estilo};estado.marcadores.set(pos.veiculoId,item);
      }else{
        item.marker.setLatLng(destino);
        if(item.estilo!==estilo){item.marker.setIcon(criarIcone());item.estilo=estilo;}
        item.pos=pos;item.cls=cls;
        if(item.marker.isPopupOpen())item.marker.setPopupContent(ficha(pos,cls));
      }
      item.marker.getElement()?.setAttribute("aria-label","Veículo "+titulo);
      item.marker.getElement()?.setAttribute("title",titulo);
      item.linha.setLatLngs(Math.hypot(x-d.x,y-d.y)>6?[ancora,destino]:[]);
      item.marker.setZIndexOffset(estado.foco===pos.veiculoId||estado.seguindo===pos.veiculoId?1000:ocorrencia?900:individuais[i].leque?600:0);
    }

    for(const g of agrupados){
      const ll=[g.ancora.pos.lat,g.ancora.pos.lng];
      const ids=new Set(g.membros.map(m=>m.pos.veiculoId));
      const contagem={};for(const m of g.membros)contagem[m.pos._cls.cat]=(contagem[m.pos._cls.cat]||0)+1;
      let acum=0;
      const fatias=ORDEM.filter(k=>contagem[k]).map(k=>{const ini=acum;acum+=contagem[k]/g.membros.length*360;return CATEGORIAS[k].cor+" "+ini+"deg "+acum+"deg";});
      const resumo=ORDEM.filter(k=>contagem[k]).map(k=>contagem[k]+" "+CATEGORIAS[k].rotulo.toLowerCase()).join(", ");
      const html=el("span",{class:g.aberto?"coop-grupo aberto":"coop-grupo"},el("b",{text:g.aberto?"×":String(g.membros.length)}));
      // CMD005-F: grupo fechado mostra também até 3 prefixos dos veículos que
      // estão ali (ordem numérica), ancorado na posição real de um membro —
      // nenhum rótulo ganha coordenada inventada.
      if(!g.aberto){
        const pfx=g.membros.map(m=>String(m.pos.prefixo)).sort((a,b)=>a.localeCompare(b,"pt-BR",{numeric:true}));
        html.append(el("small",{class:"coop-grupo-pfx",text:pfx.slice(0,3).join(" · ")+(pfx.length>3?" +"+(pfx.length-3):"")}));
      }
      html.style.background="conic-gradient("+fatias.join(",")+")";
      const tamanho=g.aberto?30:44;
      const rotulo=g.aberto?"Recolher grupo de "+g.membros.length+" veículos":g.membros.length+" veículos neste ponto ("+resumo+"). Clique para expandir.";
      const marker=L.marker(ll,{icon:L.divIcon({className:"coop-grupo-icone",html,iconSize:[tamanho,tamanho],iconAnchor:[tamanho/2,tamanho/2]}),
        title:rotulo,alt:rotulo,keyboard:true,zIndexOffset:g.aberto?500:800}).addTo(map);
      marker.on("click",e=>{
        L.DomEvent.stopPropagation(e);
        estado.foco=null;
        estado.expandido=g.aberto?null:ids;estado.expandidoEm=Date.now();
        desenhar(map);
      });
      marker.on("keypress",e=>{if(e.originalEvent?.key==="Enter")marker.fire("click");});
      marker.getElement()?.setAttribute("aria-label",rotulo);
      marker.getElement()?.setAttribute("role","button");
      marker.getElement()?.setAttribute("data-grupo",String(g.membros.length));
      estado.grupos.set([...ids].join(","),marker);
    }
    atualizarAviso(map);
    estado.aoDesenhar?.();
  }

  function atualizarContagens(estado,todos,visiveis){
    if(!estado.ui)return;
    const n={};for(const p of todos)n[p._cls.cat]=(n[p._cls.cat]||0)+1;
    estado.ui.cats.forEach(c=>{c.n.textContent=String(n[c.k]||0);});
    const f=estado.filtros, ativos=(ORDEM.length-f.cats.size)+(f.prefixo?1:0)+(f.sentido?1:0);
    estado.ui.contagem.textContent=ativos?visiveis.length+"/"+todos.length:"";
  }

  // Aviso de fonte conforme o estado efetivo da transmissão. Também é
  // replicado nas faixas da página marcadas com [data-aviso-fonte].
  function textoAviso(estado, agora=Date.now()){
    const t=estado.transmissao, hora=ms=>new Date(ms).toLocaleTimeString("pt-BR",{hour:"2-digit",minute:"2-digit",second:"2-digit"});
    if(estado.real){
      if(t.falha)return {tipo:"falha",texto:"GPS real · sem comunicação com o servidor"+(t.recebidoEm?" desde "+hora(t.recebidoEm):"")+". Exibindo as últimas posições conhecidas, em cinza."};
      if(!t.recebidoEm)return {tipo:"neutro",texto:"GPS real · conectando ao servidor…"};
      const lista=[...estado.posicoes.values()];
      const ativos=lista.filter(p=>p.fresh!==false&&!["sem-sinal","indisponivel","fora-de-turno"].includes(p.status)).length;
      const semSinal=lista.filter(p=>p.fresh===false||p.status==="sem-sinal").length;
      const area=estado.rota.pad(0.5), fora=lista.filter(p=>!area.contains([p.lat,p.lng])).length;
      if(!lista.length)return {tipo:"neutro",texto:"GPS real · nenhum veículo transmitindo no momento (consulta às "+hora(t.recebidoEm)+")."};
      return {tipo:ativos?"real":"neutro",texto:"GPS real · "+ativos+" transmitindo agora"+(semSinal?" · "+semSinal+" sem sinal (última posição)":"")+
        (fora?" · "+fora+" fora da área do percurso (use Localizar)":"")+" · consulta às "+hora(t.recebidoEm)+"."};
    }
    const rodando=t.ultimoTick&&agora-t.ultimoTick<12000;
    if(rodando)return {tipo:"simulacao",texto:"Simulação em curso · posições calculadas pela escala do dia. Não é GPS real."};
    if(t.ultimoTick)return {tipo:"simulacao",texto:"Simulação pausada · últimas posições simuladas às "+hora(t.ultimoTick)+". Não é GPS real."};
    return {tipo:"simulacao",texto:"Simulação parada · veículos na posição de referência do terminal. Não é GPS real."};
  }
  function atualizarAviso(map){
    const estado=map._coopFrota;if(!estado?.ui?.aviso)return;
    const {tipo,texto}=textoAviso(estado);
    if(estado.ui.aviso.textContent!==texto){estado.ui.aviso.textContent=texto;estado.ui.aviso.dataset.tipo=tipo;}
    document.querySelectorAll("[data-aviso-fonte]").forEach(e=>{
      const extra=e.getAttribute("data-aviso-fonte");
      const novo=texto+(extra&&!estado.real?" "+extra:"");
      if(e.textContent!==novo){e.textContent=novo;e.dataset.tipo=tipo;}
    });
  }

  function informarTransmissao(map,info){
    const estado=map?._coopFrota;if(!estado)return;
    if(info.falha)estado.transmissao.falha=true;
    else{estado.transmissao.falha=false;estado.transmissao.recebidoEm=Date.now();}
    atualizarAviso(map);
  }

  function configurarFiltro(map,ids){
    if(map._coopFrota.real)return;
    map._coopFrota.filtro=ids?new Set(ids):null;
    desenhar(map);
  }

  function atualizarFrota(map,posicoes,filtroIds){
    if(!map?._coopFrota)return;
    const estado=map._coopFrota;
    if(filtroIds&&!estado.real)estado.filtro=new Set(filtroIds);
    const todos=Object.values(posicoes||{});
    const dados=todos.filter(p=>estado.real?p.origem==="gps":p.origem!=="gps");
    if(todos.length&&!dados.length)return;
    if(!estado.real&&dados.length)estado.transmissao.ultimoTick=Date.now();
    estado.posicoes=new Map(dados.filter(p=>p.prefixo!=null && p.prefixo!=="" && Number.isFinite(p.lat)&&Number.isFinite(p.lng))
      .map(p=>[p.veiculoId,{...p,origem:estado.real?"gps":"simulacao",
        status:!estado.real&&p.atrasoMin>0&&p.status==="em-viagem"?"atrasado":p.status}]));
    if(estado.real&&!estado.enquadrou&&estado.posicoes.size&&!estado.usuarioMoveu){
      estado.enquadrou=true;
      enquadrar(map);
    }
    centralizar(map);
    desenhar(map);
  }

  window.Mapa = { acompanharVeiculo, painelAcompanhamento, reenquadrar, tempoPercurso, previsaoChegada, percurso:tracarPercurso, RAIO_GRUPO_M, criar, atualizarFrota, configurarFiltro, distribuir, agrupar, classificar, CATEGORIAS,
    alternarTelaCheia, enquadrar, informarTransmissao, textoAviso };
})();
