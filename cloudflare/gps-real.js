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
    operacao:"Supervisor", presidente:"Presidente", tv:"Administrador",
  };
  const ROLE_HOME = {
    motorista:"motorista.html", proprietario:"proprietario.html", fiscal:"fiscal.html",
    operacao:"operacao.html", presidente:"presidente.html", tv:"painel-tv.html",
  };
  const STATUS_MAPA = {
    "em-movimento":"em-viagem", parado:"em-viagem", atrasado:"em-viagem", "velocidade-indisponivel":"em-viagem",
    "sem-sinal":"aguardando",
    "fora-de-turno":"finalizado", indisponivel:"finalizado",
  };

  function sessao(){ try{ return JSON.parse(sessionStorage.getItem(KEY)) || null; }catch(e){ return null; } }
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
    sessionStorage.setItem(KEY, JSON.stringify({ token:resposta.token, role:resposta.role, exp:resposta.exp, name:usuario }));
    const tipo = ROLE_TIPO[resposta.role] || "Administrador";
    if(typeof setUser === "function") setUser({ id:usuario, nome:"Piloto GPS real · "+usuario, tipo, real:true });
    location.href = ROLE_HOME[resposta.role] || "login.html";
  }

  async function sair(){
    try{ if(token()) await chamar("/logout", {}); }catch(e){ /* sessão já pode ter expirado no servidor */ }
    sessionStorage.removeItem(KEY);
  }

  let alca = null;
  function parar(){ if(alca){ clearInterval(alca); alca = null; } }

  async function acompanhar(map, listaId){
    parar();
    if(!ativo() || !map) return;
    const atualizar = async () => {
      let frota;
      try{ frota = await chamar("/frota"); }
      catch(e){ return; } // próxima tentativa no próximo ciclo — nunca derruba o resto da tela
      const posicoes = {};
      const agora = Date.now();
      for(const linha of frota){
        if(!linha.position) continue;
        posicoes[linha.vehicle] = {
          veiculoId: linha.vehicle, lat: linha.position.lat, lng: linha.position.lon,
          status: STATUS_MAPA[linha.status] || "aguardando",
          atrasoMin: (linha.status==="atrasado" && linha.expected) ? Math.max(0, Math.round((agora-linha.expected)/60000)) : 0,
          velocidadeKmh: linha.position.speed!=null ? Math.round(linha.position.speed*3.6) : 0,
          prefixo: linha.vehicle, origem: "gps",
        };
      }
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

  window.GPSReal = { ativo, papel, login, sair, acompanhar, parar, autorizarTurno, encerrarTurno, chamar, token };
})();
