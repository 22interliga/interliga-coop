const perfis = [
  ["Administrador", "admin", "Cadastros e gestão da cooperativa", "index.html"],
  ["Presidente", "presidente", "Indicadores e visão da operação", "presidente.html"],
  ["Supervisor", "operacao", "Operação, filas e partidas", "operacao.html", "Operação"],
  ["Fiscal", "fiscal", "Fiscalização e registro de passagens", "fiscal.html"],
  ["Proprietário", "key", "Veículos, motoristas e turnos", "proprietario.html"],
  ["Motorista", "bus", "Minha escala e viagens", "motorista.html"],
];

async function iniciarAcesso() {
  $$("[data-icon]").forEach(el => { el.innerHTML = icon(el.dataset.icon); });
  const user = getUser();
  const painel = perfis.find(([perfil]) => perfil === user?.tipo);
  if (painel) {
    location.replace(painel[3]);
    return;
  }
  await seedIfEmpty();
  const pessoas = await DB.all("pessoas");
  const roles = $("#roleSelect");
  const selection = $("#personSelect");
  let ultimoPerfil;
  for (const [perfil, simbolo, descricao, url, nome = perfil] of perfis) {
    const btn = document.createElement("button");
    btn.type = "button";
    btn.className = "access-role";
    btn.innerHTML = `<span class="access-icon">${icon(simbolo)}</span><span><strong>${nome}</strong><small>${descricao}</small></span>`;
    btn.onclick = () => {
      const lista = $("#peopleList");
      lista.replaceChildren();
      for (const pessoa of pessoas.filter(p => p.tipo === perfil)) {
        const pessoaBtn = document.createElement("button");
        pessoaBtn.type = "button";
        pessoaBtn.className = "btn ghost";
        pessoaBtn.textContent = pessoa.nome;
        pessoaBtn.onclick = () => {
          setUser({id:pessoa.id, nome:pessoa.nome, tipo:perfil});
          location.assign(url);
        };
        lista.append(pessoaBtn);
      }
      if (!lista.children.length) lista.textContent = "Nenhuma pessoa disponível neste perfil.";
      ultimoPerfil = btn;
      const busca = $("#buscaPessoa");
      busca.value = "";
      $("#filtroPessoa").hidden = !["Proprietário","Motorista"].includes(perfil);
      busca.oninput = () => {
        const normalizar = valor => valor.toLowerCase().normalize("NFD").replace(/\p{Diacritic}/gu,"");
        const termo = normalizar(busca.value.trim());
        for(const item of lista.children) item.hidden = !normalizar(item.textContent).includes(termo);
      };
      $("#selRole").textContent = nome;
      roles.hidden = true;
      selection.hidden = false;
      $("#selRole").focus();
    };
    roles.append(btn);
  }
  $("#backBtn").onclick = () => {
    selection.hidden = true;
    roles.hidden = false;
    ultimoPerfil.focus();
  };
}
iniciarAcesso().catch(error => {
  console.error(error);
  $("#roleSelect").textContent = "Não foi possível carregar os perfis demonstrativos.";
});
