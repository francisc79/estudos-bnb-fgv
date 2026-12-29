-- Estudos BNB FGV — sincronização gratuita entre aparelhos
-- Rodar uma vez no painel do Supabase: SQL Editor > New query > colar tudo > Run.
-- Projeto: wuvchbnmgiqkgusctofi (o mesmo do PersonalAI, plano gratuito).
--
-- Segurança: o código de sincronização nunca é gravado em texto puro.
-- A tabela guarda só o hash SHA-256 do código. RLS ligado e nenhum acesso
-- público direto à tabela: o app só fala com as duas RPCs abaixo.

create table if not exists public.estudos_sync (
  code_hash text primary key,
  state jsonb not null,
  updated_at timestamptz not null default now()
);

alter table public.estudos_sync enable row level security;

-- Sem policies = ninguém acessa a tabela direto pela API pública.
revoke all on table public.estudos_sync from anon, authenticated;

-- Buscar o estado salvo de um código.
create or replace function public.estudos_sync_get(p_code text)
returns table (state jsonb, updated_at timestamptz)
language plpgsql
security definer
set search_path = public
as $$
begin
  if p_code is null or length(trim(p_code)) < 8 or length(p_code) > 64 then
    raise exception 'codigo invalido';
  end if;
  return query
    select s.state, s.updated_at
    from public.estudos_sync s
    where s.code_hash = encode(sha256(convert_to(upper(trim(p_code)), 'UTF8')), 'hex');
end;
$$;

-- Salvar (criar ou atualizar) o estado de um código.
create or replace function public.estudos_sync_put(p_code text, p_state jsonb)
returns timestamptz
language plpgsql
security definer
set search_path = public
as $$
declare
  v_hash text;
  v_now timestamptz := now();
begin
  if p_code is null or length(trim(p_code)) < 8 or length(p_code) > 64 then
    raise exception 'codigo invalido';
  end if;
  if p_state is null or jsonb_typeof(p_state) <> 'object' then
    raise exception 'estado invalido';
  end if;
  -- Teto de 512 KB por estado (o estado real do app tem poucos KB).
  if pg_column_size(p_state) > 512 * 1024 then
    raise exception 'estado grande demais';
  end if;
  v_hash := encode(sha256(convert_to(upper(trim(p_code)), 'UTF8')), 'hex');
  insert into public.estudos_sync (code_hash, state, updated_at)
  values (v_hash, p_state, v_now)
  on conflict (code_hash) do update
    set state = excluded.state,
        updated_at = excluded.updated_at;
  return v_now;
end;
$$;

revoke all on function public.estudos_sync_get(text) from public;
revoke all on function public.estudos_sync_put(text, jsonb) from public;
grant execute on function public.estudos_sync_get(text) to anon, authenticated;
grant execute on function public.estudos_sync_put(text, jsonb) to anon, authenticated;
