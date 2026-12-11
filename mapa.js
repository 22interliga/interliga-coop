/* ============================================================
   MAPA — mapa operacional em tempo real (CMD001-B), via Leaflet
   (CDN) + OpenStreetMap. Mostra a rota (paradas A→B→C...) e a
   posição simulada de cada veículo, com o aviso de que é simulação
   sempre visível (nunca escondido).
   ============================================================ */
(function(){
  const CORES = { "em-viagem":"#17a673", aguardando:"#d98a00", finalizado:"#6b7683" };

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

    paradas.forEach((p,i) => {
      const letra = String.fromCharCode(65+i); // A, B, C...
      L.marker([p.lat,p.lng], {
        icon: L.divIcon({ className:"", html:`<div style="background:#1a2547;color:#fff;border-radius:50%;width:26px;height:26px;
          display:flex;align-items:center;justify-content:center;font-weight:800;font-size:12px;border:2px solid #fff;box-shadow:0 1px 4px rgba(0,0,0,.4)">${letra}</div>` })
      }).addTo(map).bindPopup(`<b>${letra} · ${p.nome}</b>`);
    });

    map.fitBounds(pontos, { padding:[30,30] });
    map._coopMarkers = {};
    return map;
  }

  // CMD003 seção 01: emoji trocado por rótulo de texto simples — mapa.js é
  // um módulo independente (sem acesso garantido ao icon()/SVG de app.js).
  function chipTelemetria(origem){
    return origem === "simulacao"
      ? `<span style="background:#eef0f4;color:#5b6673;padding:2px 8px;border-radius:10px;font-size:11px;font-weight:700">SIMULAÇÃO</span>`
      : `<span style="background:rgba(23,166,115,.12);color:#0d7a52;padding:2px 8px;border-radius:10px;font-size:11px;font-weight:700">GPS</span>`;
  }

  // posicoes: objeto {veiculoId: {lat,lng,status,prefixo,atrasoMin,velocidadeKmh,...}}
  function atualizarFrota(map, posicoes, filtroIds){
    Object.values(posicoes).forEach(pos => {
      if(filtroIds && !filtroIds.includes(pos.veiculoId)) {
        if(map._coopMarkers[pos.veiculoId]){ map.removeLayer(map._coopMarkers[pos.veiculoId]); delete map._coopMarkers[pos.veiculoId]; }
        return;
      }
      const cor = CORES[pos.status] || "#6b7683";
      const popup = `<b>${pos.prefixo||pos.veiculoId}</b><br>
        ${pos.status==="em-viagem"?"Em viagem":pos.status==="aguardando"?"Aguardando saída":"Viagem finalizada"}
        ${pos.atrasoMin>0?`<br><span style="color:#b52d2d;font-weight:700">${Math.round(pos.atrasoMin)}min de atraso</span>`:""}
        <br>${Math.round(pos.velocidadeKmh||0)} km/h · ${chipTelemetria(pos.origem||"simulacao")}`;

      let m = map._coopMarkers[pos.veiculoId];
      if(!m){
        m = L.circleMarker([pos.lat,pos.lng], { radius:9, color:"#fff", weight:2, fillColor:cor, fillOpacity:1 }).addTo(map);
        m.bindPopup(popup);
        map._coopMarkers[pos.veiculoId] = m;
      } else {
        m.setLatLng([pos.lat,pos.lng]);
        m.setStyle({ fillColor:cor });
        if(m.isPopupOpen()) m.setPopupContent(popup); else m.getPopup()?.setContent(popup);
      }
    });
  }

  window.Mapa = { criar, atualizarFrota };
})();
