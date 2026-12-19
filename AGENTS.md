# Instruções do projeto

Consulte o [README.md](README.md) para arquitetura, configuração e detalhes de desenvolvimento.

## Comandos locais

- Use Node.js 22.13+ na linha 22 ou Node.js 24, com suporte a `node:sqlite` e `stripTypeScriptTypes`.
- Instale as dependências com `bun install --frozen-lockfile` e `npm --prefix pabx-agent ci`. Enquanto houver divergência entre `bun.lock` e `package.json`, use `npm ci` na raiz para a validação local.
- Com o ambiente DEV configurado, inicie o agente com `npm --prefix pabx-agent start` (porta 8788) e o painel com `bun run start` (porta 8082).
- Valide o painel com `bun run build` e `bun run lint`. Para o agente, execute `node --test pabx-agent/services/access.test.js pabx-agent/middleware/hmac.test.js`.

## Validação e entrega

- Edite, faça o build e execute os testes no clone local antes de publicar o commit. A branch do DEV é `feat/diagnostics-center`.
- No servidor, use exclusivamente o MCP do PABX Virtual para aplicar e verificar mudanças no checkout `call-commander-hub-dev`. Confirme a branch e o working tree limpo, execute `git fetch` e confira se a ponta remota corresponde ao SHA exato esperado. Aplique somente fast-forward e confirme o SHA do HEAD. Se alguma condição falhar, interrompa a atualização.
- Para alterações no painel, identifique como o DEV serve o frontend e qual etapa publica a mudança. Verifique os passos de build, instalação de dependências ou migração exigidos. Para README e `AGENTS.md`, dispense o restart.
- Quando houver autorização para publicar o frontend DEV, siga o procedimento verificado em [docs/deploy-dev.md](docs/deploy-dev.md).
- Se a alteração no agente exigir recarga e estiver pronta para rodar, reinicie apenas `pabx-agent-dev.service` via MCP. Confirme que o serviço está ativo e verifique os erros de inicialização nos logs recentes.
- Para mudanças de telefonia, valide no DEV o registro do ramal de teste, o áudio nos dois sentidos e o fluxo alterado. Em conferências, confira participantes, eventos do monitor e isolamento entre tenants.
- Solicite autorização explícita antes de qualquer alteração em produção, no Asterisk ou no Core.
