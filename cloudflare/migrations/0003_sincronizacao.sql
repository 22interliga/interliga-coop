-- CMD005-F — sincronização centralizada dos módulos operacionais e
-- credencial exclusiva do painel TV. Só tabelas novas: nada das tabelas do
-- piloto GPS (0001/0002) é alterado.

-- Documento atual de cada coleção sincronizada, isolado por cooperativa
-- (tenant). "version" sobe a cada gravação aceita (controle otimista de
-- concorrência); "seq" é a posição global no histórico, usada pelo
-- acompanhamento de mudanças de cada aparelho.
CREATE TABLE sync_docs (
  tenant TEXT NOT NULL REFERENCES tenants(id),
  col TEXT NOT NULL,
  id TEXT NOT NULL,
  data TEXT,
  version INTEGER NOT NULL,
  deleted INTEGER NOT NULL DEFAULT 0 CHECK(deleted IN (0,1)),
  seq INTEGER NOT NULL,
  updated INTEGER NOT NULL,
  updatedBy TEXT NOT NULL,
  opId TEXT NOT NULL,
  PRIMARY KEY(tenant,col,id)
);
CREATE INDEX sync_docs_seq ON sync_docs(tenant,seq);

-- Histórico imutável (auditoria): toda gravação aceita fica aqui, com quem,
-- papel, quando e o identificador da operação (reenvio = mesma opId, nunca
-- grava duas vezes).
CREATE TABLE sync_log (
  seq INTEGER PRIMARY KEY,
  tenant TEXT NOT NULL,
  col TEXT NOT NULL,
  id TEXT NOT NULL,
  version INTEGER NOT NULL,
  op TEXT NOT NULL CHECK(op IN ('gravar','excluir')),
  data TEXT,
  at INTEGER NOT NULL,
  by TEXT NOT NULL,
  role TEXT NOT NULL,
  opId TEXT NOT NULL,
  UNIQUE(tenant,opId)
);
CREATE INDEX sync_log_doc ON sync_log(tenant,col,id,seq);

-- Credencial exclusiva de aparelho do painel TV: somente leitura,
-- revogável, com validade configurável. Só o hash do token é guardado.
CREATE TABLE tv_devices (
  id TEXT PRIMARY KEY,
  tenant TEXT NOT NULL REFERENCES tenants(id),
  name TEXT NOT NULL,
  digest TEXT NOT NULL UNIQUE,
  created INTEGER NOT NULL,
  createdBy TEXT NOT NULL,
  expiry INTEGER NOT NULL,
  revoked INTEGER,
  revokedBy TEXT,
  lastSeen INTEGER
);
CREATE INDEX tv_devices_tenant ON tv_devices(tenant,created);
