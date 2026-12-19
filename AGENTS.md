# Instruções do projeto

Consulte o [README.md](README.md) para arquitetura, configuração e detalhes de desenvolvimento.

## Comandos locais

- Use Node.js 22.13+ na linha 22 ou Node.js 24, com suporte a `node:sqlite` e `stripTypeScriptTypes`.
- Instale as dependências com `bun install --frozen-lockfile` e `npm --prefix pabx-agent ci`. Enquanto houver divergência entre `bun.lock` e `package.json`, use `npm ci` na raiz para a validação local.
- Com o ambiente DEV configurado, inicie o agente com `npm --prefix pabx-agent start` (porta 8788) e o painel com `bun run start` (porta 8082).
- Valide o painel com `bun run build` e `bun run lint`. Para o agente, execute `node --test pabx-agent/services/access.test.js pabx-agent/middleware/hmac.test.js`.

## Validação e entrega

- Trabalhe em uma branch. Após publicar o commit, atualize o checkout DEV com `git pull --ff-only` e execute as verificações do componente alterado.
- Se o agente precisar ser recarregado, reinicie apenas `pabx-agent-dev.service` e confira seu estado e logs.
- Para mudanças de telefonia, valide no DEV o registro do ramal de teste, o áudio nos dois sentidos e o fluxo alterado. Em conferências, confira participantes, eventos do monitor e isolamento entre tenants.
- Solicite autorização explícita antes de qualquer alteração em produção, no Asterisk ou no Core.
