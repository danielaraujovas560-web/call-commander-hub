# V9.11 · Cobertura de auditoria das rotas

Inventário inicial em `684747e`. O inventário cobre 101 declarações explícitas de POST, PUT e DELETE nos 40 módulos de rotas. Inclui o prefixo de mobile push e as rotas internas de conferência. A contagem exclui GET, o atendimento genérico de SIP Trace, WebSocket e rotinas em segundo plano.

**Transacional** indica que a mutação administrativa e o evento usam a mesma transação no MariaDB. **Observacional** identifica eventos de sessão ou de diagnóstico fora dessa transação. As demais classificações separam comandos externos, registros legados e estado operacional. A classificação descreve a implementação e não garante homologação.

| Operação | Módulo | Auditoria | Efeito principal |
|---|---|---|---|
| `PUT /admin/audit/retention` | admin-audit.js | Transacional via serviço | MariaDB |
| `POST /admin/tenant-links` | admin-tenants.js | Transacional | MariaDB |
| `DELETE /admin/tenant-links` | admin-tenants.js | Transacional | MariaDB |
| `POST /admin/users` | admin-users.js | Transacional | MariaDB |
| `POST /admin/users/:id/delete` | admin-users.js | Transacional | MariaDB |
| `POST /admin/users/:id/role` | admin-users.js | Transacional | MariaDB |
| `PUT /admin/users/:id` | admin-users.js | Transacional | MariaDB |
| `POST /audios/:tipo` | audios.js | Transacional | MariaDB e arquivos |
| `PUT /audios/:audio_identifier` | audios.js | Transacional | MariaDB |
| `DELETE /audios/:audio_identifier` | audios.js | Transacional | MariaDB e arquivos |
| `POST /audit-log` | audit.js | Registro legado | Sessão ou registro legado |
| `POST /ramal-auth/login` | auth-web.js | Sessão do ramal | Sessão ou registro legado |
| `POST /ramal-auth/refresh` | auth-web.js | Sessão do ramal | Sessão ou registro legado |
| `POST /ramal-auth/logout` | auth-web.js | Sessão do ramal | Sessão ou registro legado |
| `POST /auth/login` | auth.js | Observacional | Sessão ou registro legado |
| `POST /auth/logout` | auth.js | Observacional | Sessão ou registro legado |
| `POST /blacklist` | blacklist.js | Transacional | MariaDB |
| `PUT /blacklist/:destino/:regra/:tipo` | blacklist.js | Transacional | MariaDB |
| `DELETE /blacklist/:destino/:regra/:tipo` | blacklist.js | Transacional | MariaDB |
| `POST /clientes` | clientes.js | Transacional | MariaDB |
| `PUT /clientes/:id` | clientes.js | Transacional | MariaDB e AMI |
| `PUT /clientes/:id/configuracoes` | clientes.js | Transacional | MariaDB |
| `DELETE /clientes/:id` | clientes.js | Transacional | MariaDB e AMI |
| `POST /conferencias-controle/:tipo/:id/mute` | confbridge-controle.js | Comando externo ou interno | Operação de telefonia ou integração |
| `POST /api/internal/conferencias/temporaria` | conferencia-internal.routes.js | Comando externo ou interno | Operação de telefonia ou integração |
| `POST /conferencias-softphone/mute` | conferencia-softphone.js | Comando externo ou interno | Operação de telefonia ou integração |
| `POST /conferencias-softphone/convidar` | conferencia-softphone.js | Comando externo ou interno | Operação de telefonia ou integração |
| `POST /conferencias-softphone/temporaria` | conferencia-softphone.js | Comando externo ou interno | Operação de telefonia ou integração |
| `POST /conferencias` | conferencia.js | Transacional | MariaDB |
| `PUT /conferencias/:id` | conferencia.js | Transacional | MariaDB |
| `DELETE /conferencias/:id` | conferencia.js | Transacional | MariaDB |
| `PUT /config-geral/:chave` | config-geral.js | Transacional | MariaDB |
| `POST /admin/diagnostics/alerts/:id/ack` | diagnostics.js | Observacional | Diagnóstico, estado local ou canal externo |
| `PUT /admin/diagnostics/notification-settings` | diagnostics.js | Transacional | MariaDB e estado local |
| `POST /admin/diagnostics/notifications/:id/read` | diagnostics.js | Observacional | Diagnóstico, estado local ou canal externo |
| `POST /admin/diagnostics/notifications/test` | diagnostics.js | Observacional | Diagnóstico, estado local ou canal externo |
| `POST /admin/diagnostics/notification-baileys/connect` | diagnostics.js | Observacional | Diagnóstico, estado local ou canal externo |
| `POST /admin/diagnostics/notification-baileys/disconnect` | diagnostics.js | Observacional | Diagnóstico, estado local ou canal externo |
| `POST /filas/:name/agentes` | fila-agente.js | Transacional | MariaDB e verificação AMI separada |
| `DELETE /filas/agentes/:id` | fila-agente.js | Transacional | MariaDB e verificação AMI separada |
| `PUT /filas/agentes/:id` | fila-agente.js | Transacional | MariaDB e verificação AMI separada |
| `POST /filas` | fila.js | Transacional | MariaDB e AMI |
| `PUT /filas/:name` | fila.js | Transacional | MariaDB e AMI |
| `DELETE /filas/:name` | fila.js | Transacional | MariaDB e AMI |
| `PUT /filas/:name/ativo` | fila.js | Transacional | MariaDB e AMI |
| `POST /firewall` | firewall.js | Transacional | MariaDB e firewall |
| `DELETE /firewall/:id` | firewall.js | Transacional | MariaDB e firewall |
| `PUT /horario-ramais/:regra/membros` | horario-ramais-membros.js | Transacional | MariaDB |
| `POST /horario-ramais` | horario-ramais.js | Transacional | MariaDB |
| `PUT /horario-ramais/:regra` | horario-ramais.js | Transacional | MariaDB |
| `DELETE /horario-ramais/:regra` | horario-ramais.js | Transacional | MariaDB |
| `POST /ia` | ia.js | Transacional | MariaDB |
| `PUT /ia/:id` | ia.js | Transacional | MariaDB |
| `DELETE /ia/:id` | ia.js | Transacional | MariaDB |
| `POST /ia-voices` | ia.js | Transacional | MariaDB |
| `PUT /ia-voices/:id` | ia.js | Transacional | MariaDB |
| `DELETE /ia-voices/:id` | ia.js | Transacional | MariaDB |
| `POST /integracoes` | integracoes.js | Transacional | MariaDB |
| `PUT /integracoes/:id` | integracoes.js | Transacional | MariaDB e possível encerramento Baileys |
| `DELETE /integracoes/:id` | integracoes.js | Transacional | MariaDB e possível encerramento Baileys |
| `POST /integracoes/:id/baileys/conectar` | integracoes.js | Comando externo ou interno | Sessão ou envio externo |
| `POST /integracoes/:id/baileys/desconectar` | integracoes.js | Comando externo ou interno | Sessão ou envio externo |
| `POST /integracoes/:id/baileys/testar` | integracoes.js | Comando externo ou interno | Sessão ou envio externo |
| `POST /api/internal/cdr-updated` | interno.js | Comando externo ou interno | Operação de telefonia ou integração |
| `POST /api/internal/fallback-whatsapp` | interno.js | Comando externo ou interno | Operação de telefonia ou integração |
| `POST /api/internal/web-hook-whatsapp` | interno.js | Comando externo ou interno | Operação de telefonia ou integração |
| `POST /api/internal/mobile-push/test-call` | interno.js | Comando externo ou interno | Operação de telefonia ou integração |
| `POST /api/internal/conferencias/convidar` | interno.js | Comando externo ou interno | Operação de telefonia ou integração |
| `PUT /api/mobile-push/devices` | mobilePush.js | Dispositivo operacional | MariaDB |
| `DELETE /api/mobile-push/devices/:deviceId` | mobilePush.js | Dispositivo operacional | MariaDB |
| `POST /pesquisa-satisfacao` | pesquisa-satisfacao.js | Transacional | MariaDB |
| `PUT /pesquisa-satisfacao/:id` | pesquisa-satisfacao.js | Transacional | MariaDB |
| `DELETE /pesquisa-satisfacao/:id` | pesquisa-satisfacao.js | Transacional | MariaDB |
| `POST /ramais` | ramal.js | Transacional | MariaDB e AMI |
| `POST /ramais/lote` | ramal.js | Transacional | MariaDB e AMI |
| `PUT /ramais/:endpoint_id` | ramal.js | Transacional | MariaDB |
| `DELETE /ramais/lote` | ramal.js | Transacional | MariaDB e AMI |
| `DELETE /ramais/:endpoint_id` | ramal.js | Transacional | MariaDB e AMI |
| `POST /ramais/generate-password` | ramal.js | Transacional | MariaDB |
| `POST /regra-horario` | regra-horario.js | Transacional | MariaDB |
| `PUT /regra-horario/:regra_identifier` | regra-horario.js | Transacional | MariaDB |
| `DELETE /regra-horario/:regra_identifier` | regra-horario.js | Transacional | MariaDB |
| `POST /regras` | regras.js | Transacional | MariaDB |
| `POST /regras/predefinidas` | regras.js | Transacional | MariaDB |
| `PUT /regras/:id` | regras.js | Transacional | MariaDB |
| `DELETE /regras/lote` | regras.js | Transacional | MariaDB |
| `DELETE /regras/:id` | regras.js | Transacional | MariaDB |
| `POST /roteamento` | roteamento.js | Transacional | MariaDB |
| `PUT /roteamento/:numero` | roteamento.js | Transacional | MariaDB |
| `DELETE /roteamento/:numero` | roteamento.js | Transacional | MariaDB |
| `POST /tenants` | tenant.js | Transacional | MariaDB |
| `POST /troncos` | tronco.js | Transacional | MariaDB e AMI |
| `PUT /troncos/:pjsip` | tronco.js | Transacional | MariaDB e AMI |
| `DELETE /troncos/:pjsip` | tronco.js | Transacional | MariaDB e AMI |
| `POST /uras/:ura_identifier/opcoes` | ura-opcoes.js | Transacional | MariaDB |
| `PUT /uras/:ura_identifier/opcoes/:id` | ura-opcoes.js | Transacional | MariaDB |
| `DELETE /uras/:ura_identifier/opcoes/:id` | ura-opcoes.js | Transacional | MariaDB |
| `POST /uras` | ura.js | Transacional | MariaDB |
| `PUT /uras/:ura_identifier` | ura.js | Transacional | MariaDB |
| `DELETE /uras/:ura_identifier` | ura.js | Transacional | MariaDB |
| `PUT /uras/:ura_identifier/ativo` | ura.js | Transacional | MariaDB |

## Pontos de homologação

- Horários de ramais usam uma transação por envio do formulário. Omitir a coleção na edição preserva vínculos. Enviar uma lista vazia os remove. Testar renomeação, substituição sem mudar a quantidade e remoção no tenant de teste. Validar rollback e concorrência em MariaDB isolado. Testar o bloqueio de exclusão individual e em lote de ramais vinculados a horários ou agentes (409).
- Agentes de fila têm chave única por cliente, fila e interface. A inclusão, a remoção e a prioridade geram um evento transacional referente ao MariaDB. Após o commit, uma consulta QueueStatus com ActionID próprio verifica presença e prioridade ou ausência. Um segundo evento `queue_members.verify` registra a confirmação ou o resultado não verificado em regime de melhor esforço. Se a consulta completa divergir, há uma tentativa de correção condicionada à releitura do banco. Timeout não confirma remoção. A serialização é local ao processo e não há fila durável de novas tentativas. Homologar com fila isolada, incluindo reconexão, prioridade zero e falha parcial.
- O CRUD de integrações compara a configuração do provedor sem gravar os valores ou o resumo criptográfico na auditoria. O encerramento local do Baileys ocorre após o commit e pode falhar separadamente. Validar preservação de credenciais e vínculos de DIDs em ambiente isolado. Não enviar mensagens durante testes sem destinatário autorizado.
- As operações com AMI, arquivos, firewall e canais externos precisam de tratamento próprio para falhas depois do commit. Uma confirmação da transação cobre apenas o banco.

## Fechamento técnico V9.11 no DEV

- O painel já mostrou criação, alteração e exclusão de horários de ramais e agentes de fila, além de criação e exclusão de horários de atendimento.
- A suíte de rotas usa SQLite em memória e simula AMI, arquivos e firewall. Ela verifica, entre outros casos, falha de auditoria, isolamento de clientes e efeitos após o commit. O teste das notificações confere rollback, ordem do commit e preservação de segredos.
- Em MariaDB isolado, confirmar concorrência, rollback e releitura com as chaves e tipos reais. Usar um cliente descartável no painel para conferir regras predefinidas, perguntas, integrações, criação de recursos de telefonia, usuários, clientes e vínculos. Conferir autor, cliente, campos alterados e ausência de segredos.
- Validar separadamente arquivos de áudio, firewall e notificações em ambiente controlado. A exclusão de áudio verifica referências antes de remover o arquivo. O bloqueio administrativo por iptables aceita IPv4. A pesquisa aceita até 1.000 perguntas.
- A homologação desses cenários e a revisão de segurança V9.12 permanecem pendentes. Este inventário não autoriza publicação em produção.
