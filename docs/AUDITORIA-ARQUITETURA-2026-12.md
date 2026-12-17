# Auditoria de arquitetura — MLG Bot

**Base examinada:** `main` em `d87f8ccdfab323d6ab55fafd202ef40dec103ff6`  
**Data da inspeção:** 04/12/2026  
**Escopo:** leitura do repositório, configuração Render, worker ativo, controles, migrações, documentação e estado de CI. Nenhuma conexão com banco de produção, sessão WhatsApp ou ambiente Render foi realizada.

## Resumo executivo

O repositório tem bons fundamentos: PostgreSQL, sessão WhatsApp cifrada, advisory lock para impedir duas instâncias da mesma conta, inbox idempotente, outbox persistente, auditoria, testes e separação de módulos.

O principal risco encontrado não é falta de funcionalidades no código, mas **divergência entre o que a documentação/painel promete e o que o processo atualmente iniciado pelo Render executa**. Antes de adicionar funcionalidades, é necessário consolidar um único caminho de runtime e validar migrações e comandos de ponta a ponta.

## Achados prioritários

### P0 — Caminho de inicialização e runtime precisam ser unificados

- O Blueprint `render.yaml` inicia `node scripts/migrate.ts && node src/worker.ts`.
- `src/worker.ts` importa `src/minicamp-worker.ts` diretamente.
- Há também `src/supervisor.ts` e `src/resenha-worker.ts`, com outra implementação de painel/controles.
- O processo definido no Blueprint não inicia `src/supervisor.ts`. Portanto, funcionalidades documentadas para o supervisor não devem ser consideradas ativas no serviço Render sem confirmar o processo realmente implantado.

**Ação antes de mexer:** decidir se o runtime oficial será o worker MiniCamp independente ou o supervisor multi-processo. Não executar os dois nem trocar o comando de inicialização sem ensaio de sessão, lock, shutdown e recuperação.

### P0 — O painel tem ações além das suportadas pelo worker ativo

- `src/infra/private-control.ts` aceita uma lista ampla de ações HTTP, como `settings`, `revoke`, `setadmins`, gestão de modelos, Copas, grupos e notícias.
- Essas ações são encaminhadas ao socket local.
- O socket criado em `src/minicamp-worker.ts` implementa somente `status`, `pair`, `reset-session`, `groups`, `participants` e `authorize`.
- As demais ações recebem uma resposta genérica de operação recusada.

Assim, a página do painel e o worker ativo não possuem contrato compatível para todas as operações anunciadas. A interface deve mostrar apenas controles realmente suportados pelo runtime escolhido. Para a operação pretendida, manter o painel operacional mínimo (status, ligar/desligar e reiniciar) e transferir configurações funcionais para o grupo administrativo somente depois de implementar e testar esses comandos no worker oficial.

### P0 — Migrações existentes não são executadas pelo runner atual

- `scripts/migrate.ts` aplica apenas `001_initial.sql` e `002_worker.sql`.
- O repositório contém migrações posteriores até `023_guest_hybrid.sql`, com alterações de permissões, controles, pools de clubes, campeonatos, checkpoints, bloqueios e empréstimos.
- O comando de inicialização do Render executa esse runner, mas não percorre as migrações 003–023.

Não adicionar um loop automático de migrações sem uma revisão de compatibilidade: algumas migrações alteram pools, constraints e dados existentes; a 016 faz backfill de chaves em Copas ativas. É necessário criar uma matriz de migrações, verificar o estado real do banco e testar cada migração em cópia descartável antes de qualquer atualização de produção.

### P1 — Controle de ligar/desligar precisa pertencer ao runtime oficial

Há uma implementação isolada de `whatsappControls` e testes unitários para `!acordarbot`, `!desligarbot`, `!reiniciarbot`, `!copas` e `!resenha`. No entanto, o worker iniciado por `src/worker.ts` não importa esse módulo nem demonstra um roteamento desses comandos.

O contrato desejado deve ser único:
- painel privado: status, ligar, desligar e reiniciar;
- grupo administrativo autorizado: configurações e comandos de operação;
- grupo de participantes: apenas comandos de Copa/MiniCamp e respostas próprias;
- mensagens comuns nunca são copiadas automaticamente para o grupo administrativo.

O estado ligado/desligado deve sobreviver a reinícios e ser aplicado ao recebimento e à entrega da fila. Reiniciar não pode reativar um bot pausado.

### P1 — CI sem execução efetiva

A PR #101 trata dois problemas relevantes: mensagens comuns espelhadas no grupo administrativo e remetentes WhatsApp identificados por LID/participantAlt. A execução atual do GitHub Actions falha antes de iniciar o job: `runner_id=0`, `steps=[]`. A segunda tentativa também terminou sem runner.

Isso não comprova falha nos testes do código; comprova que os testes ainda não foram executados. Não mesclar nem implantar a correção como validada até uma execução real de CI ou execução isolada equivalente.

### P1 — Plano gratuito e disponibilidade

O serviço está configurado no Render Free. A própria documentação do projeto reconhece suspensão por inatividade e ausência de garantia 24/7. Não usar pings artificiais para contornar limites do plano. Manter aviso operacional honesto e documentar recuperação após suspensão.

### P2 — Organização e manutenção

- Manter `minicamp`, `resenha`, `whatsapp` e `infra` como domínios separados, mas compartilhar um único contrato de runtime, identidade e controles.
- Criar testes de contrato entre painel HTTP e socket local, para que nenhuma ação apareça na interface sem handler correspondente.
- Criar teste que verifica a lista de migrações aplicadas e bloqueia inicialização quando a versão esperada do schema não está presente.
- Manter logs estruturados sem números de telefone, conteúdo privado, tokens, códigos de pareamento ou sessão.
- Documentar procedimento de backup cifrado e restauração. A documentação atual informa que backup externo ainda não está configurado.
- Não colocar credenciais, dados reais de membros ou sessão WhatsApp em fixtures.

## Arquitetura-alvo recomendada

```text
WhatsApp (Baileys)
      |
      v
Identidade e autorização
      |
      v
Router de comandos
      |
      +--> Grupo administrativo: configurações e operações
      |
      +--> Grupos MiniCamp: inscrições, confrontos e resultados
      |
      +--> Grupos Resenha: comandos e respostas da resenha
      |
      v
Serviços de domínio
      |
      v
PostgreSQL privado (inbox / outbox / auditoria / sessão cifrada)

Painel privado
      |
      +--> status / ligar / desligar / reiniciar
      |
      v
Contrato autenticado do runtime
```

A camada MLG Bet deve permanecer independente. Não compartilhar sessão WhatsApp, banco, credenciais ou processos entre bot e Bet.

## Plano de execução seguro

1. Confirmar qual serviço Render está ativo e qual processo/commit está implantado.
2. Definir o runtime oficial e retirar caminhos de inicialização/documentação obsoletos somente após testes de regressão.
3. Fazer inventário de migrações e conferir a versão do banco sem alterar dados.
4. Implementar o contrato mínimo do painel e os comandos do grupo administrativo no mesmo worker.
5. Adicionar testes de integração para painel ↔ socket ↔ worker, pausa/retomada, reinício e ausência de mensagens duplicadas.
6. Executar a suíte em PostgreSQL descartável e obter CI verde.
7. Só então preparar PR de código e plano de deploy/rollback.

## Limites desta auditoria

Esta é uma auditoria estática baseada no conteúdo do repositório. Não confirma estado do WhatsApp, conteúdo do banco Supabase, variáveis secretas, disponibilidade do serviço Render, nem comportamento de uma sessão real. Nenhuma migration, segredo, dado ou serviço de produção foi alterado.
