-- =============================================================================
-- Etapa 6f — Entrada sem liberação de aparelho, horário do caixa e trocar código
-- -----------------------------------------------------------------------------
-- Decisão do Samuel (2026-12-14): liberar aparelho com PIN complicava (o celular
-- "esquecia" e pedia de novo). A proteção fica em QUEM entra:
--   * Login da loja + Gestão (PIN do gerente) ou Caixa (código da vendedora).
--   * Aparelho continua existindo por baixo (venda única por aparelho), mas é
--     registrado SOZINHO na 1ª entrada (loja_estado), sem PIN. Loja com um caixa
--     só: o aparelho entra nele sozinho; com mais, o aparelho escolhe (escolher_caixa).
--   * Gestão > aparelhos conectados com "Desconectar" (desligar_aparelho agora
--     derruba o login da loja naquele aparelho).
--   * Horário do caixa (empresa.caixa_abre / caixa_fecha): fora dele não entra
--     código de vendedora nem abre venda. Sem horário = sem trava.
--   * Gerente troca o código da vendedora (trocar_codigo_vendedor); códigos fáceis
--     (1111, 1234, 9876...) não são sorteados.
-- =============================================================================

-- -----------------------------------------------------------------------------
-- 1. Aparelho e caixa sem gerente
-- -----------------------------------------------------------------------------
alter table public.aparelho alter column liberado_por drop not null;
alter table public.terminal alter column ativado_por drop not null;
comment on table public.aparelho is 'Aparelho (PC/celular/tablet) que entrou com o login da loja. Registrado sozinho na 1ª entrada (6f).';

alter table public.acesso_registro drop constraint if exists acesso_registro_tipo_check;
alter table public.acesso_registro add constraint acesso_registro_tipo_check check (tipo in (
    'conectou', 'liberar_aparelho', 'gestao', 'caixa', 'codigo_vendedor',
    'desligar_aparelho', 'senha_loja', 'sessao_trancada', 'novo_aparelho', 'trocar_codigo'));

-- Sem liberação, qualquer aparelho com o login da loja é registrado. Então o aparelho
-- só enxerga dados da loja depois de entrar num ambiente (Gestão com PIN ou Caixa).
create or replace function public.empresas_do_usuario()
returns setof uuid
language sql
stable
security definer
set search_path = public
as $$
    select ue.empresa_id
      from public.usuario_empresa ue
      join public.empresa e on e.id = ue.empresa_id and e.ativo
     where ue.user_id = auth.uid()
       and ue.ativo
    union
    select s.empresa_id from public.aparelho_sessao_atual() s where s.empresa_id is not null and s.modo is not null;
$$;

-- -----------------------------------------------------------------------------
-- 2. Horário do caixa
-- -----------------------------------------------------------------------------
alter table public.empresa add column caixa_abre  time;
alter table public.empresa add column caixa_fecha time;
alter table public.empresa add constraint empresa_caixa_horario_ck
    check ((caixa_abre is null) = (caixa_fecha is null) and (caixa_abre is null or caixa_abre <> caixa_fecha));
comment on column public.empresa.caixa_abre  is 'Horário em que o caixa começa a funcionar (São Paulo). Nulo = sem trava de horário.';
comment on column public.empresa.caixa_fecha is 'Horário em que o caixa para de abrir vendas (São Paulo). Pode passar da meia-noite.';

create or replace function public.caixa_no_horario(p_empresa_id uuid)
returns boolean
language sql
stable
security definer
set search_path = public
as $$
    select case
             when e.caixa_abre is null then true
             when e.caixa_abre < e.caixa_fecha then
                  (now() at time zone 'America/Sao_Paulo')::time >= e.caixa_abre
              and (now() at time zone 'America/Sao_Paulo')::time <  e.caixa_fecha
             else (now() at time zone 'America/Sao_Paulo')::time >= e.caixa_abre
               or (now() at time zone 'America/Sao_Paulo')::time <  e.caixa_fecha
           end
      from public.empresa e where e.id = p_empresa_id;
$$;

create or replace function public.mensagem_horario_caixa(p_empresa_id uuid)
returns text
language sql
stable
security definer
set search_path = public
as $$
    select 'Fora do horário do caixa (das ' || to_char(caixa_abre, 'HH24:MI') || ' às ' || to_char(caixa_fecha, 'HH24:MI')
           || '). Só o gerente muda o horário.'
      from public.empresa where id = p_empresa_id;
$$;

create or replace function public.definir_horario_caixa(p_empresa_id uuid, p_abre time, p_fecha time)
returns void
language plpgsql
security definer
set search_path = public
as $$
begin
    if not public.eh_gerente(p_empresa_id) then
        raise exception 'Somente gerente muda o horário do caixa.';
    end if;
    perform public.usuario_atual(p_empresa_id);
    if (p_abre is null) <> (p_fecha is null) then
        raise exception 'Informe o horário de abrir e o de fechar (ou deixe os dois em branco para não ter horário).';
    end if;
    if p_abre = p_fecha then
        raise exception 'O horário de abrir e o de fechar não podem ser iguais.';
    end if;
    update public.empresa set caixa_abre = p_abre, caixa_fecha = p_fecha where id = p_empresa_id;
end;
$$;

-- -----------------------------------------------------------------------------
-- 3. loja_estado: registra o aparelho sozinho e liga ao caixa único
-- -----------------------------------------------------------------------------
drop function if exists public.loja_estado(text);
create function public.loja_estado(p_token text, p_nome text default null)
returns jsonb
language plpgsql
security definer
set search_path = public
as $$
declare
    v_emp   public.empresa%rowtype;
    v_ap    public.aparelho%rowtype;
    v_sid   uuid := public.sessao_jwt();
    v_s     public.aparelho_sessao%rowtype;
    v_term  public.terminal%rowtype;
    v_token text;
    v_caixa uuid;
begin
    select * into v_emp from public.empresa where login_user_id = auth.uid() and ativo;
    if not found then
        raise exception 'Este login não é de uma loja.';
    end if;
    if v_sid is null or not exists (select 1 from auth.sessions where id = v_sid and user_id = auth.uid()) then
        raise exception 'Sessão inválida. Entre de novo.' using hint = 'sessao_invalida';
    end if;

    select * into v_ap from public.aparelho
     where empresa_id = v_emp.id and ativo
       and token_hash = encode(extensions.digest(coalesce(p_token, ''), 'sha256'), 'hex');

    if not found then
        -- 6f: aparelho novo é registrado sozinho (sem liberação do gerente).
        -- O app manda a chave que ele mesmo gerou (64 hex): duas chamadas ao mesmo tempo
        -- caem no mesmo aparelho. Sem chave válida, o banco gera e devolve.
        v_token := case when p_token ~ '^[0-9a-f]{64}$' then p_token else encode(extensions.gen_random_bytes(32), 'hex') end;
        insert into public.aparelho (empresa_id, nome, token_hash)
        values (v_emp.id, left(coalesce(nullif(trim(p_nome), ''), 'Aparelho novo'), 40), encode(extensions.digest(v_token, 'sha256'), 'hex'))
        on conflict (token_hash) do nothing
        returning * into v_ap;
        if v_ap.id is null then
            select * into v_ap from public.aparelho where token_hash = encode(extensions.digest(v_token, 'sha256'), 'hex');
            if not v_ap.ativo or v_ap.empresa_id <> v_emp.id then
                raise exception 'Chave de aparelho inválida. Entre de novo.' using hint = 'sessao_invalida';
            end if;
        else
            perform public.registrar_acesso(v_emp.id, v_ap.id, 'novo_aparelho', true, null, v_ap.nome);
        end if;
    end if;

    select * into v_s from public.aparelho_sessao where session_id = v_sid;
    if not found or v_s.aparelho_id <> v_ap.id then
        delete from public.aparelho_sessao where session_id = v_sid;
        insert into public.aparelho_sessao (session_id, user_id, empresa_id, aparelho_id)
        values (v_sid, auth.uid(), v_emp.id, v_ap.id)
        returning * into v_s;
        perform public.registrar_acesso(v_emp.id, v_ap.id, 'conectou', true);
    end if;
    update public.aparelho set ultimo_uso = now() where id = v_ap.id;

    select * into v_term from public.terminal where aparelho_id = v_ap.id and ativo;
    -- loja com um caixa só: o aparelho entra nele sozinho
    if v_term.id is null and (select count(*) from public.caixa where empresa_id = v_emp.id and ativo) = 1 then
        select id into v_caixa from public.caixa where empresa_id = v_emp.id and ativo;
        insert into public.terminal (empresa_id, caixa_id, aparelho_id) values (v_emp.id, v_caixa, v_ap.id)
        returning * into v_term;
    end if;

    return jsonb_build_object(
        'liberado', true,
        'empresa_id', v_emp.id,
        'empresa_nome', v_emp.nome,
        'aparelho_id', v_ap.id,
        'aparelho_nome', v_ap.nome,
        'modo', v_s.modo,
        'gestao_ate', case when v_s.modo = 'gestao' then v_s.gestao_ate end,
        'gerente', (select jsonb_build_object('id', ue.id, 'nome', ue.nome) from public.usuario_empresa ue
                     where ue.id = v_s.gerente_id and v_s.modo = 'gestao'),
        'caixa', case when v_term.id is null then null
                      else (select jsonb_build_object('caixa_id', c.id, 'caixa_nome', c.nome) from public.caixa c where c.id = v_term.caixa_id) end,
        'travado', public.acesso_travado(v_ap.id),
        'token', v_token,   -- só quando o aparelho acabou de ser registrado (o app guarda)
        'caixas', (select coalesce(jsonb_agg(jsonb_build_object('id', c.id, 'nome', c.nome) order by c.nome), '[]'::jsonb)
                     from public.caixa c where c.empresa_id = v_emp.id and c.ativo),
        'horario', jsonb_build_object('abre', to_char(v_emp.caixa_abre, 'HH24:MI'), 'fecha', to_char(v_emp.caixa_fecha, 'HH24:MI')),
        'gerentes', coalesce((select jsonb_agg(jsonb_build_object('id', ue.id, 'nome', ue.nome) order by ue.nome)
                                from public.usuario_empresa ue
                               where ue.empresa_id = v_emp.id and ue.perfil = 'gerente' and ue.ativo and not ue.eh_admin
                                 and exists (select 1 from public.usuario_pin p where p.usuario_empresa_id = ue.id)), '[]'::jsonb));
end;
$$;

-- Aparelho escolhe o caixa (loja com mais de um caixa). Sem gerente.
create or replace function public.escolher_caixa(p_caixa_id uuid)
returns jsonb
language plpgsql
security definer
set search_path = public
as $$
declare
    v_s  public.aparelho_sessao;
    v_cx public.caixa%rowtype;
begin
    v_s := public.aparelho_sessao_atual();
    if v_s.session_id is null then
        raise exception 'Entre com o login da loja.' using hint = 'sessao_invalida';
    end if;
    select * into v_cx from public.caixa where id = p_caixa_id and empresa_id = v_s.empresa_id and ativo;
    if not found then
        raise exception 'Caixa não encontrado.';
    end if;
    if not exists (select 1 from public.terminal where aparelho_id = v_s.aparelho_id and caixa_id = p_caixa_id and ativo) then
        update public.terminal
           set ativo = false, desativado_em = now(), operador_id = null, operador_desde = null
         where aparelho_id = v_s.aparelho_id and ativo;
        insert into public.terminal (empresa_id, caixa_id, aparelho_id) values (v_s.empresa_id, p_caixa_id, v_s.aparelho_id);
    end if;
    return public.entrar_caixa();
end;
$$;

-- -----------------------------------------------------------------------------
-- 4. Desconectar aparelho (Gestão)
-- -----------------------------------------------------------------------------
create or replace function public.desligar_aparelho(p_aparelho_id uuid)
returns void
language plpgsql
security definer
set search_path = public
as $$
declare
    v_ap public.aparelho%rowtype;
    v_eu uuid;
begin
    select * into v_ap from public.aparelho where id = p_aparelho_id;
    if not found or not public.eh_gerente(v_ap.empresa_id) then
        raise exception 'Somente gerente da loja desliga aparelhos.';
    end if;
    v_eu := public.usuario_atual(v_ap.empresa_id);
    if (public.aparelho_sessao_atual()).aparelho_id = p_aparelho_id then
        raise exception 'Você está usando este aparelho. Desligue-o a partir de outro.';
    end if;
    update public.aparelho set ativo = false, desligado_em = now(), desligado_por = v_eu where id = p_aparelho_id and ativo;
    -- desconecta: derruba o login da loja nesse aparelho (vai pedir usuário e senha da loja de novo)
    delete from auth.sessions where id in (select session_id from public.aparelho_sessao where aparelho_id = p_aparelho_id);
    delete from public.aparelho_sessao where aparelho_id = p_aparelho_id;
    update public.terminal
       set ativo = false, desativado_em = now(), desativado_por = v_eu, operador_id = null, operador_desde = null
     where aparelho_id = p_aparelho_id and ativo;
    perform public.registrar_acesso(v_ap.empresa_id, p_aparelho_id, 'desligar_aparelho', true, v_eu, v_ap.nome);
end;
$$;

-- -----------------------------------------------------------------------------
-- 5. Horário no código da vendedora e ao abrir venda
-- -----------------------------------------------------------------------------
create or replace function public.identificar_vendedor(p_codigo text)
returns jsonb
language plpgsql
security definer
set search_path = public
as $$
declare
    v_term public.terminal;
    v_ue   public.usuario_empresa%rowtype;
begin
    v_term := public.terminal_atual();
    if v_term.id is null then
        raise exception 'Só no aparelho do caixa.';
    end if;
    if public.acesso_travado(v_term.aparelho_id) then
        return jsonb_build_object('ok', false, 'mensagem', 'Muitas tentativas erradas neste aparelho. Aguarde 15 minutos ou chame o gerente.');
    end if;

    if not public.caixa_no_horario(v_term.empresa_id) then
        return jsonb_build_object('ok', false, 'mensagem', public.mensagem_horario_caixa(v_term.empresa_id));
    end if;

    select * into v_ue from public.usuario_empresa
     where empresa_id = v_term.empresa_id and codigo_vendedor = trim(p_codigo) and ativo;
    if not found then
        perform public.registrar_acesso(v_term.empresa_id, v_term.aparelho_id, 'codigo_vendedor', false, null,
                                        'código ' || left(coalesce(trim(p_codigo), ''), 4));
        return jsonb_build_object('ok', false, 'mensagem', 'Código não encontrado.');
    end if;

    update public.terminal set operador_id = v_ue.id, operador_desde = now() where id = v_term.id;
    return jsonb_build_object('ok', true, 'id', v_ue.id, 'nome', v_ue.nome, 'perfil', v_ue.perfil,
                              'desconto_max_pct', v_ue.desconto_max_pct);
end;
$$;

create or replace function public.abrir_venda(
    p_sessao_id   uuid,
    p_canal       text default 'loja',
    p_cliente_id  uuid default null
)
returns uuid
language plpgsql
security definer
set search_path = public
as $$
declare
    v_ses      public.caixa_sessao%rowtype;
    v_term     public.terminal;
    v_local    uuid;
    v_usuario  uuid;
    v_id       uuid;
begin
    select * into v_ses from public.caixa_sessao where id = p_sessao_id;
    if not found then
        raise exception 'Caixa não encontrado.';
    end if;
    v_usuario := public.usuario_atual(v_ses.empresa_id);
    perform public.validar_caixa_do_terminal(v_ses.caixa_id);
    v_term := public.terminal_atual();

    if v_ses.status <> 'aberta' then
        raise exception 'O caixa está fechado. Abra o caixa para vender.';
    end if;
    if not public.caixa_no_horario(v_ses.empresa_id) then
        raise exception '%', public.mensagem_horario_caixa(v_ses.empresa_id) using hint = 'fora_do_horario';
    end if;
    -- venda única: cada aparelho só tem uma venda em andamento por vez
    if exists (select 1 from public.venda
                where status = 'aberta'
                  and ((v_term.id is not null and terminal_id = v_term.id)
                    or (v_term.id is null and sessao_id = p_sessao_id and terminal_id is null))) then
        raise exception 'Já existe uma venda em andamento neste aparelho. Finalize ou cancele antes de começar outra.'
              using hint = 'venda_em_andamento';
    end if;
    if p_canal not in ('loja', 'instagram', 'whatsapp') then
        raise exception 'Canal inválido.';
    end if;
    if p_cliente_id is not null and not exists (
           select 1 from public.cliente where id = p_cliente_id and empresa_id = v_ses.empresa_id and ativo) then
        raise exception 'Cliente não encontrado.';
    end if;

    select local_id into v_local from public.caixa where id = v_ses.caixa_id;

    insert into public.venda (empresa_id, numero, sessao_id, local_id, canal, vendedor_id, cliente_id, terminal_id)
    values (v_ses.empresa_id, public.proximo_numero(v_ses.empresa_id, 'venda'), p_sessao_id, v_local,
            p_canal, v_usuario, p_cliente_id, v_term.id)
    returning id into v_id;

    return v_id;
end;
$$;

-- -----------------------------------------------------------------------------
-- 6. Código da vendedora: sem códigos fáceis e gerente pode trocar
-- -----------------------------------------------------------------------------
create or replace function public.novo_codigo_vendedor(p_empresa_id uuid)
returns text
language plpgsql
volatile
set search_path = public
as $$
declare
    v_codigo text;
    i        integer := 0;
begin
    -- trava por empresa para dois gerentes não gerarem o mesmo código ao mesmo tempo
    perform pg_advisory_xact_lock(hashtextextended('codigo_vendedor:' || p_empresa_id::text, 0));
    loop
        i := i + 1;
        if i > 500 then
            raise exception 'Não foi possível gerar um código livre. Fale com o suporte.';
        end if;
        v_codigo := (1000 + (('x' || encode(extensions.gen_random_bytes(2), 'hex'))::bit(16)::int % 9000))::text;
        -- fáceis de chutar: 1111, 1234, 9876...
        continue when v_codigo ~ '^(\d)\1{3}$'
                   or position(v_codigo in '0123456789') > 0
                   or position(v_codigo in '9876543210') > 0;
        exit when not exists (select 1 from public.usuario_empresa
                               where empresa_id = p_empresa_id and codigo_vendedor = v_codigo);
    end loop;
    return v_codigo;
end;
$$;

create or replace function public.trocar_codigo_vendedor(p_usuario_id uuid)
returns text
language plpgsql
security definer
set search_path = public
as $$
declare
    v_ue     public.usuario_empresa%rowtype;
    v_eu     uuid;
    v_codigo text;
begin
    select * into v_ue from public.usuario_empresa where id = p_usuario_id for update;
    if not found or not public.eh_gerente(v_ue.empresa_id) then
        raise exception 'Somente gerente troca o código.';
    end if;
    v_eu := public.usuario_atual(v_ue.empresa_id);
    if v_ue.eh_admin or not v_ue.ativo then
        raise exception 'Esta pessoa não pode ter o código trocado.';
    end if;
    v_codigo := public.novo_codigo_vendedor(v_ue.empresa_id);
    update public.usuario_empresa set codigo_vendedor = v_codigo, atualizado_em = now() where id = p_usuario_id;
    perform public.registrar_acesso(v_ue.empresa_id, (public.aparelho_sessao_atual()).aparelho_id, 'trocar_codigo', true, v_eu, v_ue.nome);
    return v_codigo;
end;
$$;

-- -----------------------------------------------------------------------------
-- 7. Permissões
-- -----------------------------------------------------------------------------
revoke execute on function public.caixa_no_horario(uuid)        from public, anon, authenticated;
revoke execute on function public.mensagem_horario_caixa(uuid)  from public, anon, authenticated;
revoke execute on function public.loja_estado(text, text)       from public, anon;
revoke execute on function public.escolher_caixa(uuid)          from public, anon;
revoke execute on function public.definir_horario_caixa(uuid, time, time) from public, anon;
revoke execute on function public.trocar_codigo_vendedor(uuid)  from public, anon;
grant  execute on function public.loja_estado(text, text)       to authenticated;
grant  execute on function public.escolher_caixa(uuid)          to authenticated;
grant  execute on function public.definir_horario_caixa(uuid, time, time) to authenticated;
grant  execute on function public.trocar_codigo_vendedor(uuid)  to authenticated;
