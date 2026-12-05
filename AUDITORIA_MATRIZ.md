# SolitudeScan — Matriz de Rastreabilidade e Controle de Qualidade

Documento central exigido no item 8 das exigências finais. Toda exigência anterior
e complementar está mapeada aqui com estado, arquivo, teste e dependência.

- **Repositório:** `Apollyanna/SolitudeScan`
- **Branch de trabalho:** `auditoria-solitudescan`
- **Arquitetura preservada:** HTML/CSS/JS puro + Supabase, servido por `serve.py` (porta 3000)
- **Atualizado em:** 2026-12-18

---

## 1. Legenda dos estados

| Estado | Significado |
|---|---|
| `Pendente` | Ainda não iniciado. |
| `Em análise` | Investigação em andamento. |
| `Em implementação` | Código sendo escrito. |
| `Implementado` | Código existe, sem prova de integração. |
| `Integrado` | Conectado ao restante do sistema, sem prova de execução. |
| `Testado` | Passou em testes automatizados ou em ambiente controlado. |
| `Aprovado` | Testado **com o serviço real** e apto a produção. |
| `Bloqueado por dependência externa` | Depende de credencial, configuração ou serviço fora do repositório. |
| `Não aprovado` | Testado e reprovado; correção necessária. |

Níveis de qualidade (item 7): **1** não implementada · **2** código escrito ·
**3** integrada · **4** testada em ambiente controlado · **5** testada com serviços
reais · **6** validada para produção.

---

## 2. Fases obrigatórias (item 9)

| Fase | Situação | Evidência |
|---|---|---|
| 1 — Inventário | Concluída | `list_files`, `git log`, `rg` de tabelas/RPCs/políticas; 8 migrations + `SQL_COMPLETO_SUPABASE.sql` |
| 2 — Auditoria | Concluída | Relatório A–J entregue (implementado/parcial/ausente/erros/segurança/visual/testes/dependências) |
| 3 — Planejamento | Concluída | Este documento + plano de tarefas `s1…s13` |
| 4 — Autorização | **Pendente do usuário** | Migrations são aditivas e reversíveis; execução no banco exige sua autorização |
| 5 — Implementação | Em andamento | 3 migrations, `serve.py`, `qualidade.css/js` |
| 6 — Validação | Parcial | `pytest` 83 passed; navegador e HTTP; sem Supabase real |
| 7 — Produção | Bloqueada | SMTP, provedor Pix, aplicação das migrations |

---

## 3. Identidade visual e experiência (exigência original)

| ID | Requisito | Prioridade | Estado | Arquivos | Teste/evidência |
|---|---|---|---|---|---|
| VIS-01 | Paleta escura com rosa/magenta, logo inclinada | Alta | Testado | `style.css`, `index.html` | `test_efeitos_integracao.py` |
| VIS-02 | Cards uniformes, capa sem distorção | Alta | Testado | `style.css` | contrato de efeitos/cards |
| VIS-03 | Hierarquia tipográfica e espaçamento | Alta | Testado | `style.css` | inspeção + navegador |
| VIS-04 | Rodapé/cabeçalho sem duplicação | Média | Testado | `index.html` | `test_paginas_institucionais.py` |
| VIS-05 | Páginas institucionais `/sobre`, `/faq` | Média | Testado | `sobre.html`, `faq.html`, `serve.py` | 7 testes dedicados |
| VIS-06 | Efeitos 10 itens (scroll, 3D, líquido, glass, overlay, mouse reveal) | Alta | Testado | `efeitos.css`, `efeitos.js` | `test_efeitos_integracao.py` |
| VIS-07 | `prefers-reduced-motion` desliga animações | Alta | Testado | `efeitos.css` | contrato de efeitos |
| VIS-08 | Conteúdo nunca oculto sem JS | Alta | Testado | `efeitos.css` (`html.fx-ready`) | contrato de efeitos |

---

## 4. Catálogo, busca e descoberta

| ID | Requisito | Prioridade | Estado | Arquivos | Teste/evidência |
|---|---|---|---|---|---|
| CAT-01 | Home com dados reais (últimas, populares, tendências, ranking, lançamentos) | Alta | Integrado (nível 3) | `script.js` (`renderizarHome`) | inspeção; sem Supabase real |
| CAT-02 | Estados vazios bem projetados, sem dados fictícios | Alta | Testado | `script.js`, `style.css` | inspeção |
| CAT-03 | Busca no cabeçalho com sugestões | Alta | Integrado (3) | `pesquisa.js` | inspeção |
| CAT-04 | Filtros por gênero/status/tipo e ordenação | Média | Integrado (3) | `plataforma.js` | inspeção |
| CAT-05 | `sitemap.xml` e `robots.txt` | Média | Testado | `sitemap.xml`, `robots.txt` | teste institucional |

---

## 5. Leitor (item 6 das exigências finais)

| ID | Requisito | Prioridade | Estado | Arquivos | Evidência |
|---|---|---|---|---|---|
| LEI-01 | Leitura vertical e página a página | Alta | Integrado (3) | `script.js` | inspeção |
| LEI-02 | Progresso salvo no backend (`reading_progress`) | Alta | Integrado (3) | `script.js`, migration RLS | contrato de persistência |
| LEI-03 | Retomada da última página após recarregar | Alta | Integrado (3) | `script.js` | inspeção |
| LEI-04 | Sincronização entre dispositivos | Alta | **Não aprovado (nível 3)** | `reading_progress` | exige teste com 2 navegadores reais |
| LEI-05 | Preferências de leitura na conta | Média | Implementado (2) | `script.js` | parcialmente em `localStorage` |
| LEI-06 | Imagem quebrada com retry e fallback | Alta | Testado | `script.js` | contrato de leitor |
| LEI-07 | Ordenação correta das páginas | Alta | Testado | `zip-leitor.js`, `publicacao.js` | testes de ZIP/PDF |
| LEI-08 | Capítulo removido/substituído sem quebrar sessão | Média | Implementado (2) | `script.js` | sem teste dedicado |
| LEI-09 | Auditoria do leitor (s10) | Alta | Testado | `script.js` | gate VIP, progresso, atalhos, URL assinada sanitizada e navegação entre capítulos em `tests/test_seguranca_conta_e_seo.py` |

---

## 6. Contas, autenticação e segurança

| ID | Requisito | Prioridade | Estado | Arquivos | Evidência |
|---|---|---|---|---|---|
| ACC-01 | Cadastro e login | Alta | Integrado (3) | `script.js` | sem sessão real no ambiente |
| ACC-02 | Confirmação de e-mail | Alta | **Bloqueado por dependência externa** | Supabase Auth | SMTP não configurado |
| ACC-03 | Reenvio de confirmação com intervalo | Alta | Implementado (2) | `script.js` | inspeção |
| ACC-04 | Recuperação de senha | Alta | Implementado (2) | `script.js` | inspeção |
| ACC-05 | Encerrar sessões em outros dispositivos | Média | Testado (s7) | `script.js`, `index.html` | `signOut({scope:'global'})` + `tests/test_seguranca_conta_e_seo.py` |
| ACC-06 | Alteração segura de e-mail | Média | Testado (s7) | `script.js`, `index.html` (`emailModal`) | `auth.updateUser` com confirmação dupla + contrato |
| ACC-07 | Exclusão de conta e tratamento de dados | Alta | Testado (s7) | RPC `solicitar_exclusao_conta`, `script.js` | pedido por `auth.uid()`, idempotente e auditado |
| ACC-08 | Registro de eventos de segurança | Alta | Testado (s7) | `security_events`, `log_security_event`, `security_events_self_read` | contrato SQL + leitura do titular na UI |
| ACC-09 | RLS em todas as tabelas | Alta | Testado (nível 4) | 8 migrations | testes de RLS |
| ACC-10 | Chave privada fora do frontend | Alta | Testado | `serve.py`, `test_equipes_e_pagamento.py` | teste de segredo |
| ACC-11 | Rate limiting próprio | Média | **Pendente** | — | depende de backend/edge |

---

## 7. Publicação, equipes e direitos autorais

| ID | Requisito | Prioridade | Estado | Arquivos | Evidência |
|---|---|---|---|---|---|
| PUB-01 | Cadastro de obra com todos os campos | Alta | Integrado (3) | `publicacao.js` | inspeção |
| PUB-02 | Upload PDF/ZIP/imagens com reordenação | Alta | Testado (4) | `publicacao.js`, `zip-leitor.js` | testes de ZIP/PDF |
| PUB-03 | Rascunho → aprovação administrativa | Alta | Integrado (3) | RPC `admin_aprovar_obra` | contrato SQL |
| EDI-01 | Equipes editoriais e vínculo obra↔equipe | Média | Implementado (2) | `20261215000000_equipes_editoriais.sql` | 13 contratos |
| EDI-02 | Cargos (tradutor, revisor, editor, cleaner, typesetter) | Média | Implementado (2) | mesma migration | contrato |
| EDI-03 | Créditos por capítulo | Média | Implementado (2) | `chapter_credits` | contrato |
| EDI-04 | Controle de versão e revisão de capítulo | Média | Implementado (2) | `chapter_versions`, `chapter_review_notes` | contrato |
| EDI-05 | UI de equipes no painel | Média | Testado (EDI-05) | `index.html` (`adminTabEquipes`), `script.js` | criar/listar equipes e vincular obra via `teams`/`team_members`/`work_team` |
| DIR-01 | Histórico de quem criou/editou/publicou | Alta | Implementado (2) | `content_audit` + triggers | 12 contratos |
| DIR-02 | Denúncia e solicitação de remoção | Alta | Implementado (2) | `rights_requests`, `registrar_direitos` | contrato + freio 5/h |
| DIR-03 | Decisão administrativa registrada | Alta | Implementado (2) | `admin_decidir_direitos` | contrato |
| DIR-04 | Páginas legais e política de direitos | Média | Testado | `termos.html`, `privacidade.html`, `denuncia.html` | teste institucional |

---

## 8. VIP, pagamentos e controle financeiro

| ID | Requisito | Prioridade | Estado | Arquivos | Evidência |
|---|---|---|---|---|---|
| VIP-01 | Planos R$ 14,90 / 39,90 / 149,90 | Alta | Testado | `plan_prices`, `index.html` | contrato de preço |
| VIP-02 | Cobrança Pix com QR e copia-e-cola | Alta | Integrado (3) | `script.js`, `payment_requests` | inspeção |
| VIP-03 | Liberação só pelo servidor | Alta | Implementado (2) | `confirmar_pagamento_pix` (service_role) | contrato + frontend proibido |
| VIP-04 | Webhook com assinatura HMAC | Alta | Implementado (2) | `serve.py` `/api/pix/webhook` | 13 contratos |
| VIP-05 | Idempotência (sem VIP duplicado) | Alta | Implementado (2) | `payment_events` + `on conflict` | contrato |
| VIP-06 | Prevenção de valor adulterado | Alta | Implementado (2) | `confirmar_pagamento_pix` | contrato |
| VIP-07 | Conciliação pagamento↔VIP | Média | Implementado (2) | `vw_divergencias_vip` | contrato |
| VIP-08 | Histórico de preços | Média | Implementado (2) | `plan_price_history` | contrato |
| VIP-09 | Relatório financeiro administrativo | Média | Implementado (2) | `relatorio_financeiro` | contrato |
| VIP-10 | Integração real com provedor Pix | Alta | **Bloqueado por dependência externa** | — | exige provedor + credenciais |
| VIP-11 | Teste em homologação do provedor | Alta | **Bloqueado por dependência externa** | — | depende de VIP-10 |

---

## 9. Suporte, denúncias e administração

| ID | Requisito | Prioridade | Estado | Arquivos | Evidência |
|---|---|---|---|---|---|
| SUP-01 | Central de ajuda e FAQ | Média | Testado | `faq.html` | teste institucional |
| SUP-02 | Chamados com protocolo e status | Alta | Integrado (3) | `support_tickets`, `support_messages` | contrato SQL |
| SUP-03 | Painel administrativo completo | Alta | Integrado (3) | `plataforma.js` | inspeção |
| SUP-04 | Painel de cooperador separado | Alta | Integrado (3) | `staff_permissions`, `plataforma.js` | contrato de permissões |
| SUP-05 | Default permissivo do cooperador | Alta | **Não aprovado** | `coalesce(..., true)` | exige decisão do usuário |
| SUP-06 | Auditoria de ações administrativas | Alta | Testado | `admin_audit_log` | contrato SQL |

---

## 10. Acessibilidade, SEO e monitoramento

| ID | Requisito | Prioridade | Estado | Arquivos | Evidência |
|---|---|---|---|---|---|
| A11Y-01 | Atalho "pular para o conteúdo" | Média | Testado | `qualidade.js`, `qualidade.css` | navegador (Tab) |
| A11Y-02 | Foco visível em todos os interativos | Alta | Testado | `qualidade.css` | inspeção + navegador |
| A11Y-03 | Texto só para leitores de tela | Média | Testado | `.sr-only` | contrato |
| A11Y-04 | Contraste de texto secundário | Alta | Implementado (2) | `qualidade.css` | sem medição formal |
| A11Y-05 | `alt` em imagens de capa | Alta | Implementado (2) | `script.js` | revisão parcial |
| SEO-01 | Título/descrição por página | Média | Testado | 8 páginas HTML | teste institucional |
| SEO-02 | Canonical, Open Graph, Twitter | Média | Testado | 7 páginas HTML públicas | `tests/test_seguranca_conta_e_seo.py` |
| SEO-03 | `noindex` em áreas privadas | Alta | Testado (s9) | `serve.py` (`rota_privada`, `X-Robots-Tag`), `404.html` | contrato + smoke HTTP/navegador em `/painel` |
| SEO-04 | 404 tratado | Média | Testado | `404.html`, `serve.py` | teste de URL |
| MON-01 | Captura de erro do frontend | Média | Testado | `qualidade.js` `/api/client-error` | contrato + navegador |
| MON-02 | Log de falha sem dado pessoal | Alta | Testado | `serve.py` | contrato |
| MON-03 | Monitoramento externo de disponibilidade | Média | **Pendente** | — | requer serviço externo |
| MON-04 | Política de retenção de logs | Média | **Pendente** | — | decisão operacional |
| MON-05 | Plano de resposta a incidentes | Média | **Pendente** | — | documento operacional |

---

## 11. Infraestrutura e escala

| ID | Requisito | Prioridade | Estado | Evidência |
|---|---|---|---|---|
| INF-01 | Deploy funcional | Alta | Testado | build `ready`, HTTP 200 |
| INF-02 | Servidor não-root, Alpine, porta 3000 | Alta | Testado | `Dockerfile` |
| INF-03 | Capacidade de carga medida | Média | **Não aprovado** | sem teste de carga; não é permitido medir na hospedagem |
| INF-04 | Limites conhecidos | Alta | Documentado | Free: 1 GB RAM / 1 vCPU por app |
| INF-05 | Backup e recuperação | Alta | **Bloqueado por dependência externa** | depende do Supabase |
| INF-06 | Escala para milhares de usuários | Alta | **Não aprovado** | exige plano pago/qoddi + testes |

---

## 12. Dependências externas (não resolvíveis no repositório)

| ID | Dependência | Necessário para | Onde configurar |
|---|---|---|---|
| EXT-01 | SMTP + templates + redirect URLs | Confirmação de e-mail, recuperação de senha | Supabase → Authentication → SMTP |
| EXT-02 | Provedor Pix com API e webhook | Liberação automática de VIP | Painel do provedor |
| EXT-03 | `PIX_WEBHOOK_SECRET` | Validar assinatura do webhook | Settings → Environment variables |
| EXT-04 | `SUPABASE_URL`, `SUPABASE_SERVICE_ROLE_KEY` | Webhook gravar no banco | Settings → Environment variables |
| EXT-05 | Aplicação das 3 migrations | Tabelas novas existirem | SQL Editor do Supabase |
| EXT-06 | Realtime habilitado | Notificação em tempo real | Supabase → Database → Replication |
| EXT-07 | Decisão sobre default do cooperador | SUP-05 | Decisão do proprietário |
| EXT-08 | Plano Starter/Pro | Domínio próprio | Settings → Billing |

---

## 13. Rodada final s7–s10 (2026-12-18)

| Item | Entrega | Evidência |
|---|---|---|
| s7 — segurança de conta | Encerrar sessões (escopo global), alterar e-mail com confirmação dupla, pedido de exclusão por RPC `solicitar_exclusao_conta()` e log de segurança do próprio titular | `index.html` (cartões + `emailModal` + `logSegurancaContainer`), `script.js`, `migrations/20261218000000_seguranca_conta.sql`; `pytest` |
| s9 — SEO/compartilhamento | Canonical + Open Graph + Twitter em todas as páginas públicas; `X-Robots-Tag: noindex, nofollow, noarchive` para `/painel`, `/conta`, `/perfil`, `/biblioteca`, `/admin`, `/login`, `/cadastro`, `/recuperar-senha` e `/api` | `serve.py`, 7 páginas HTML; `pytest` + smoke web em `/painel` |
| EDI-05 — UI de equipes | Aba “Equipes” no painel administrativo: criar equipe, listar com contagem de membros e vincular a uma obra | `index.html`, `script.js`; `pytest` |
| s10 — auditoria do leitor | Contratos verificados: bloqueio de capítulo VIP, progresso salvo ao fechar e periodicamente, atalhos de teclado, pré-carga, URL assinada sanitizada (nunca `image_url` cru) e navegação entre capítulos | `tests/test_seguranca_conta_e_seo.py` |

Limites que continuam valendo: a troca de e-mail só se efetiva com SMTP/redirect configurados no
Supabase (EXT-01), e a exclusão é registrada pelo titular mas executada por processo administrativo
auditado. Nenhum desses pontos foi marcado como `Aprovado`.

---

## 14. Regra de honestidade aplicada

- **Testado** aqui significa: passou em `pytest` (contratos de código/SQL) ou em
  navegador/HTTP no site servido localmente ou publicado.
- **Nenhuma** funcionalidade está marcada como `Aprovado` (nível 5–6), porque não há
  sessão real de usuário, banco Supabase acessível, SMTP ativo nem provedor de
  pagamento neste ambiente. Declarar nível 5/6 sem essa evidência seria mentira.
- Onde o estado é `Não aprovado`, o motivo está escrito na coluna de evidência.
