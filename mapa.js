/* ============================================================
   MAPA — mapa operacional em tempo real (CMD001-B), via Leaflet
   (CDN) + OpenStreetMap. Mostra a rota (paradas A→B→C...) e a
   posição simulada de cada veículo, com o aviso de que é simulação
   sempre visível (nunca escondido).
   ============================================================ */
(function(){
  const SITUACOES = {
    "em-viagem":["Em viagem","#126041"],"em-movimento":["Em movimento","#126041"],
    parado:["Parado","#274785"],aguardando:["Aguardando saída","#905401"],liberada:["Saída liberada","#176779"],
    atrasado:["Atrasado","#a52033"],"sem-sinal":["Sem sinal","#59436d"],
    indisponivel:["Indisponível","#704222"],"fora-de-turno":["Fora de turno","#475569"],
    finalizado:["Viagem concluída","#334155"],retornando:["Retornando","#3e4b86"],
    "velocidade-indisponivel":["Velocidade indisponível","#554484"],
  };
  const normalizar = s => String(s ?? "").trim().toUpperCase();

  // Desloca apenas os rótulos em pixels. A posição armazenada continua no
  // ponto original e a linha fina mostra a âncora no terminal.
  function distribuir(pontos, largura, altura, reservas=[]){
    const caixas=reservas.map(p=>({x:p.x,y:p.y,w:30,h:30}));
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

  // CMD003 seção 02 — "percurso viário configurável, sem representar linhas
  // retas como trajeto real": antes a linha do mapa ligava as paradas em
  // segmentos retos (uma van não atravessa em linha reta um trecho de baía
  // ou de mata entre duas paradas). Duas formas de desenhar um percurso:
  // 1) `rota.tracado` — uma lista de [lat,lng] já levantada a mão seguindo
  //    a estrada real (o jeito "configurável", preferível quando alguém
  //    tiver os pontos de uma via real); se existir, é usada direto.
  // 2) sem tracado definido, cada trecho entre paradas ganha pontos
  //    intermediários com uma curva suave (nunca reta) — ainda é só uma
  //    aproximação visual da demonstração, não GPS/mapa viário real.
  function curvaSuave(a, b, lado){
    const pontos = [];
    const N = 5;
    const dLat = b.lat - a.lat, dLng = b.lng - a.lng;
    const dist = Math.hypot(dLat, dLng) || 1e-9;
    const perpLat = -dLng / dist, perpLng = dLat / dist; // vetor unitário perpendicular ao trecho
    const offset = Math.min(dist * 0.28, 0.02); // bojo em graus, proporcional ao trecho, com teto
    for(let i=1;i<N;i++){
      const t = i / N;
      const bojo = Math.sin(t * Math.PI) * offset * lado;
      pontos.push([
        a.lat + dLat*t + perpLat*bojo,
        a.lng + dLng*t + perpLng*bojo,
      ]);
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

  function criar(containerId, paradas, tracado){
    const map = L.map(containerId, { scrollWheelZoom:true });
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
      const content=document.createElement("strong");
      content.textContent=letra+" · "+p.nome;
      const ll=[p.lat,p.lng];
      pontosControle.push(ll);
      L.marker(ll,{icon:L.divIcon({className:"coop-ponto",html:letra,iconSize:[30,30],iconAnchor:[15,15]})})
        .addTo(map).bindPopup(content);
    });

    map.fitBounds(pontos, { padding:[30,30] });
    const estado={marcadores:new Map(),posicoes:new Map(),base:new Map(),origem:paradas[0],
      real:!!window.GPSReal?.ativo(),controle:pontosControle};
    map._coopFrota=estado;
    adicionarBusca(map);
    map.on("moveend zoomend resize",()=>desenhar(map));
    const redesenhar=()=>desenhar(map);
    document.addEventListener("coop-ocorrencias-atualizadas",redesenhar);
    map.on("unload",()=>document.removeEventListener("coop-ocorrencias-atualizadas",redesenhar));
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
    return map;
  }

  function adicionarBusca(map){
    const controle=L.control({position:"topright"});
    controle.onAdd=()=>{
      const form=document.createElement("form");
      form.className="coop-mapa-busca";
      const input=document.createElement("input");
      input.type="search";input.placeholder="Prefixo";input.setAttribute("aria-label","Buscar veículo por prefixo");
      const botao=document.createElement("button");
      botao.type="submit";botao.textContent="Localizar";
      const msg=document.createElement("output");
      msg.setAttribute("aria-live","polite");
      form.append(input,botao,msg);
      form.onsubmit=e=>{
        e.preventDefault();
        const busca=normalizar(input.value);
        const pos=map._coopFrota.visiveis?.find(p=>normalizar(p.prefixo)===busca ||
          (/^\d+$/.test(busca)&&/^\d+$/.test(p.prefixo)&&Number(p.prefixo)===Number(busca)));
        if(!pos){msg.textContent=busca?"Prefixo não localizado.":"Informe o prefixo.";return;}
        const estado=map._coopFrota;
        estado.foco=pos.veiculoId;msg.textContent="Veículo "+pos.prefixo+" localizado.";
        map.setView([pos.lat,pos.lng],Math.max(map.getZoom(),15),{animate:false});
        desenhar(map);
        estado.marcadores.get(pos.veiculoId)?.marker.openPopup();
      };
      L.DomEvent.disableClickPropagation(form);
      L.DomEvent.disableScrollPropagation(form);
      return form;
    };
    controle.addTo(map);
  }

  function ficha(pos, situacao){
    const bloco=document.createElement("div");
    const titulo=document.createElement("strong");
    titulo.textContent="Veículo "+pos.prefixo;
    bloco.append(titulo);
    const itens=[
      ["Situação",situacao[0]],["Motorista",pos.motorista || "Não informado"],
      ["Ocorrência",window.OcorrenciasMapa?.porVeiculo(pos.prefixo,pos.origem)?.rotulo],
      ["Placa",pos.placa],["Sentido",pos.sentido],["Atraso",pos.atrasoMin>0?Math.round(pos.atrasoMin)+" min":null],
      ["Velocidade",Number.isFinite(pos.velocidadeKmh)?Math.round(pos.velocidadeKmh)+" km/h":null],
      ["Atualização",pos.atualizadaEm?new Date(pos.atualizadaEm).toLocaleTimeString("pt-BR"):null],
    ];
    for(const [rotulo,valor] of itens){
      if(!valor)continue;
      const linha=document.createElement("div");
      linha.textContent=rotulo+": "+valor;bloco.append(linha);
    }
    const fonte=document.createElement("span");
    fonte.className="coop-mapa-fonte";
    fonte.textContent=pos.origem==="gps"?(pos.fresh===false?"GPS · última posição conhecida":"GPS REAL"):"SIMULAÇÃO";
    bloco.append(fonte);
    return bloco;
  }

  function desenhar(map){
    const estado=map._coopFrota;
    const {x:largura,y:altura}=map.getSize();
    if(largura<80||altura<80)return;
    const fonte=new Map(estado.base);
    for(const [id,pos] of estado.posicoes)fonte.set(id,{...fonte.get(id),...pos});
    const filtro=estado.filtro;
    const visiveis=[...fonte.values()].filter(p=>!filtro||filtro.has(p.veiculoId))
      .sort((a,b)=>String(a.prefixo).localeCompare(String(b.prefixo),"pt-BR",{numeric:true}));
    estado.visiveis=visiveis;
    const pixels=visiveis.map(pos=>({pos,...map.latLngToContainerPoint([pos.lat,pos.lng])}))
      .filter(p=>p.x>=-35&&p.y>=-35&&p.x<=largura+35&&p.y<=altura+35);
    const reservas=estado.controle.map(ll=>map.latLngToContainerPoint(ll));
    for(let x=largura-205;x<largura;x+=28)reservas.push({x,y:24},{x,y:51});
    reservas.push({x:24,y:30},{x:24,y:58});
    const layout=distribuir(pixels.map(p=>({x:p.x,y:p.y,prefixo:p.pos.prefixo})),largura,altura,reservas);
    const manter=new Set(pixels.map(p=>p.pos.veiculoId));
    for(const [id,{marker,linha}] of estado.marcadores){
      if(!manter.has(id)){marker.remove();linha.remove();estado.marcadores.delete(id);}
    }
    for(let i=0;i<pixels.length;i++){
      const {pos,x,y}=pixels[i],d=layout[i], ancora=[pos.lat,pos.lng];
      const destino=map.containerPointToLatLng([d.x,d.y]);
      const situacao=SITUACOES[pos.status]||["Situação não informada","#475569"];
      const ocorrencia=window.OcorrenciasMapa?.porVeiculo(pos.prefixo,pos.origem);
      const estilo=pos.prefixo+"|"+pos.status+"|"+pos.origem+"|"+(ocorrencia?.rotulo||"");
      // O ícone recebe texto via DOM, inclusive prefixos cadastrados manualmente.
      const criarIcone=()=>{
        const label=document.createElement("span");
        label.textContent=pos.prefixo;
        label.style.backgroundColor=ocorrencia?.cor||situacao[1];
        if(ocorrencia){
          const simbolo=document.createElement("i");
          simbolo.textContent=ocorrencia.simbolo;
          simbolo.className="coop-ocorrencia-simbolo";
          label.append(simbolo);
        }
        if(pos.origem==="gps")label.classList.add("coop-veiculo-gps");
        return L.divIcon({className:"coop-veiculo",html:label,iconSize:[d.w,d.h],iconAnchor:[d.w/2,d.h/2],popupAnchor:[0,-d.h/2]});
      };
      let item=estado.marcadores.get(pos.veiculoId);
      if(!item){
        const marker=L.marker(destino,{icon:criarIcone(),title:pos.prefixo+" · "+situacao[0],alt:"Veículo "+pos.prefixo})
          .addTo(map).bindPopup(()=>ficha(item.pos,item.situacao));
        const linha=L.polyline([], {color:"#435873",weight:1,opacity:.42,interactive:false}).addTo(map);
        item={marker,linha,pos,situacao,estilo};estado.marcadores.set(pos.veiculoId,item);
      }else{
        item.marker.setLatLng(destino);
        if(item.estilo!==estilo){item.marker.setIcon(criarIcone());item.estilo=estilo;}
        item.pos=pos;item.situacao=situacao;
        if(item.marker.isPopupOpen())item.marker.setPopupContent(ficha(pos,situacao));
      }
      item.marker.getElement()?.setAttribute("aria-label","Veículo "+pos.prefixo+" · "+situacao[0]);
      item.marker.getElement()?.setAttribute("title",pos.prefixo+" · "+situacao[0]);
      item.linha.setLatLngs(Math.hypot(x-d.x,y-d.y)>6?[ancora,destino]:[]);
      item.marker.setZIndexOffset(estado.foco===pos.veiculoId?1000:0);
    }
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
    estado.posicoes=new Map(dados.filter(p=>p.prefixo!=null && p.prefixo!=="" && Number.isFinite(p.lat)&&Number.isFinite(p.lng))
      .map(p=>[p.veiculoId,{...p,origem:estado.real?"gps":"simulacao",
        status:!estado.real&&p.atrasoMin>0&&p.status==="em-viagem"?"atrasado":p.status}]));
    if(estado.real&&!estado.enquadrou&&estado.posicoes.size){
      estado.enquadrou=true;
      map.fitBounds([...estado.posicoes.values()].map(p=>[p.lat,p.lng]),{padding:[48,48],maxZoom:16});
    }
    desenhar(map);
  }

  window.Mapa = { criar, atualizarFrota, configurarFiltro, distribuir };
})();
