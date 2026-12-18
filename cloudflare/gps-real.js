/* ============================================================
   GPS-REAL — ponte entre a interface comercial (app.js/mapa.js,
   100% local/demonstrativa) e o backend autenticado do piloto
   Cloudflare (login real, D1, GPS de verdade). Só existe nesta
   implantação do Worker — nunca é copiado para a demonstração
   oficial (GitHub Pages). Sem efeito nenhum quando não há sessão
   real: todo o resto da interface continua 100% demonstrativo.
   ============================================================ */
(function(){
  const KEY = "interligaCoopRealAuth";
  const ROLE_TIPO = {
    motorista:"Motorista", proprietario:"Proprietário", fiscal:"Fiscal",
    // CMD005-E (item 11): a conta do painel TV é só de exibição. Antes virava
    // "Administrador" na interface local e podia abrir as telas de gestão;
    // agora é o perfil "Painel TV", que só tem o painel TV como página.
    operacao:"Supervisor", presidente:"Presidente", tv:"Painel TV",
  };
  const ROLE_HOME = {
    motorista:"motorista.html", proprietario:"proprietario.html", fiscal:"fiscal.html",
    operacao:"operacao.html", presidente:"presidente.html", tv:"painel-tv.html",
  };

  const KEY_TV = "interligaCoopTvDispositivo";
  // CMD005-F: sem login, o painel TV pode estar pareado com uma credencial
  // exclusiva do aparelho (somente leitura, revogável, guardada só neste
  // aparelho) — funciona o expediente inteiro sem novo login a cada 8 h.
  function dispositivo(){ try{ const d = JSON.parse(localStorage.getItem(KEY_TV)); return d && d.token ? d : null; }catch(e){ return null; } }
  function sessao(){
    try{ const s = JSON.parse(sessionStorage.getItem(KEY)); if(s) return s; }catch(e){ /* segue */ }
    const d = dispositivo();
    return d ? { token:d.token, role:"tv", exp:Number.MAX_SAFE_INTEGER, name:d.nome||"Painel TV", tenant:d.tenant, dispositivo:true } : null;
  }
  function ativo(){ const s = sessao(); return !!(s && s.exp > Date.now()); }
  function token(){ return sessao()?.token || ""; }
  function papel(){ return sessao()?.role || ""; }

  async function chamar(caminho, dados){
    const r = await fetch(caminho, {
      method: dados ? "POST" : "GET",
      headers: { ...(token()?{Authorization:"Bearer "+token()}:{}), ...(dados?{"Content-Type":"application/json"}:{}) },
      body: dados ? JSON.stringify(dados) : undefined, cache:"no-store",
    });
    const valor = await r.json().catch(()=>({}));
    if(!r.ok) throw new Error(valor.error || "Falha na comunicação com o backend real.");
    return valor;
  }

  async function login(usuario, senha){
    const resposta = await chamar("/login", { name:usuario, password:senha });
    sessionStorage.setItem(KEY, JSON.stringify({ token:resposta.token, role:resposta.role, exp:resposta.exp, name:usuario, tenant:resposta.tenant }));
    const tipo = ROLE_TIPO[resposta.role] || "Painel TV"; // papel desconhecido nunca vira administrador
    if(typeof setUser === "function") setUser({ id:usuario, nome:"Piloto GPS real · "+usuario, tipo, real:true });
    location.href = ROLE_HOME[resposta.role] || "login.html";
  }

  async function sair(){
    if(sessao()?.dispositivo) return; // credencial do aparelho só sai pela revogação na Operação/Presidência
    try{ if(token()) await chamar("/logout", {}); }catch(e){ /* sessão já pode ter expirado no servidor */ }
    sessionStorage.removeItem(KEY);
  }

  let alca = null;
  function parar(){ if(alca){ clearInterval(alca); alca = null; } }

  // Extraído de acompanhar() para ser reaproveitado por telas que precisam
  // só dos dados (sem desenhar no mapa), como o painel "Meu veículo agora"
  // do motorista — evita duplicar a lógica de status/velocidade/frescor.
  async function obterPosicoes(){
    const frota = await chamar("/frota");
    const posicoes = {};
    const agora = Date.now();
    for(const linha of frota){
      if(!linha.position) continue;
      posicoes[linha.vehicle] = {
        veiculoId: linha.vehicle, lat: linha.position.lat, lng: linha.position.lon,
        status: linha.status,
        atrasoMin: (linha.status==="atrasado" && linha.expected) ? Math.max(0, Math.round((agora-linha.expected)/60000)) : 0,
        velocidadeKmh: linha.position.fresh && linha.position.accuracy<=50 && linha.position.speed!=null ? Math.round(linha.position.speed*3.6) : null,
        motorista: linha.driver, sentido: linha.direction, atualizadaEm: linha.position.captured,
        fresh: linha.position.fresh, inicioEm: linha.tripStart || null, chegadaEm: linha.tripEnd ? null : linha.expected || null,
        prefixo: linha.vehicle, origem: "gps",
      };
    }
    return { frota, posicoes };
  }

  async function acompanhar(map, listaId){
    parar();
    if(!ativo() || !map) return;
    let anteriores={};
    const atualizar = async () => {
      if(!ativo()){window.Mapa?.atualizarFrota(map,{});parar();return;}
      let frota, posicoes;
      try{ ({frota,posicoes} = await obterPosicoes()); }
      catch(e){
        window.Mapa?.informarTransmissao?.(map,{falha:true});
        window.Mapa?.atualizarFrota(map,Object.fromEntries(Object.entries(anteriores).map(([id,p])=>[
          id,{...p,fresh:false,velocidadeKmh:null,status:"sem-sinal"},
        ])));
        return;
      }
      anteriores=posicoes;
      window.Mapa?.informarTransmissao?.(map,{falha:false});
      window.Mapa?.atualizarFrota(map, posicoes);
      if(listaId) renderLista(listaId, frota);
    };
    await atualizar();
    alca = setInterval(atualizar, 15000);
  }

  function renderLista(id, frota){
    const el = document.getElementById(id); if(!el) return;
    if(!frota.length){ el.innerHTML = "<p>Nenhum veículo piloto autorizado no momento.</p>"; return; }
    el.innerHTML = frota.map(f => `<div class="gps-real-item"><b>${f.vehicle}</b> · ${f.status}${f.driver?(" · "+f.driver):""}</div>`).join("");
  }

  async function autorizarTurno(dados){ return chamar("/turnos", dados); }
  async function encerrarTurno(id){ return chamar("/turnos/encerrar", { id }); }

  /* app.js (renderTop) insere, em TODA página, a faixa fixa ".demo-ribbon"
     ("Ambiente de demonstração — dados fictícios, sem GPS real") — com uma
     sessão real essa frase fica incorreta (relatado pelo usuário: o aviso de
     demonstração continuava aparecendo após login institucional). Em vez de
     só escondê-la (o que apagaria o aviso sem dizer o que é real), ela é
     reaproveitada com um texto que diz exatamente o que é real nesta
     implantação (autenticação, turno e localização dos 3 veículos piloto) e
     o que continua em modo de demonstração na mesma tela (fila, financeiro,
     cadastro, fiscalização). app.js roda depois deste script (ordem das
     tags <script>), então a faixa pode não existir ainda quando este código
     executa — um MutationObserver aguarda ela aparecer, sem depender de
     timing de DOMContentLoaded. */
  function aplicarFaixa(){
    if(document.getElementById("gpsRealFaixa")) return true;
    const faixa = document.querySelector(".demo-ribbon");
    if(!faixa) return false;
    faixa.id = "gpsRealFaixa";
    faixa.classList.remove("demo-ribbon");
    faixa.style.cssText = "background:#fff4da;border-bottom:1px solid #e8c874;padding:6px 14px;font-size:12px;font-weight:400;text-align:left;color:#5a4418;display:block";
    // CMD005-F: fila, escalas, cadastros, fiscalização e financeiro agora são
    // os dados reais da cooperativa, sincronizados entre aparelhos (D1).
    faixa.innerHTML = sessao()?.dispositivo
      ? "<b>Painel TV · acesso do aparelho (somente leitura)</b> — dados reais da cooperativa e GPS real dos veículos piloto."
      : "<b>Piloto real ativo</b> — dados operacionais da cooperativa sincronizados entre aparelhos e GPS real dos veículos piloto. A demonstração fica separada.";
    return true;
  }
  function rotular(){
    if(!ativo() || aplicarFaixa()) return;
    const obs = new MutationObserver(()=>{ if(aplicarFaixa()) obs.disconnect(); });
    obs.observe(document.body, { childList:true });
    setTimeout(()=>obs.disconnect(), 8000);
  }
  rotular();

  window.GPSReal = { ativo, papel, login, sair, acompanhar, parar, autorizarTurno, encerrarTurno, chamar, token, obterPosicoes,
    dispositivo: () => Boolean(sessao()?.dispositivo) };
})();
