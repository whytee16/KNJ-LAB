-- Stage 7: plans, orders, payment events, refunds, manual confirmation, publishing legal texts.
-- See DATABASE.md §8, ADR-0004 (fixed-term passes) and ADR-0021 (orders without a provider).
--
-- Rules:
--   * A pass is created only by a confirmed payment: a verified provider event or an admin's
--     confirmation of a bank transfer. Nothing the buyer's browser sends can open access.
--   * The price and the period are copied into the order; later price changes do not touch it.
--   * Card data never reaches this database.
--   * Nothing is on sale until an admin sets prices, switches the sale on and publishes the offer.

create type public.payment_status as enum ('pending', 'succeeded', 'failed', 'canceled', 'refunded', 'partially_refunded');
create type public.refund_status as enum ('requested', 'approved', 'rejected');

create table public.plans (
  id uuid primary key default gen_random_uuid(),
  code text not null unique check (code ~ '^[a-z0-9_]{2,40}$'),
  duration_days integer not null check (duration_days between 1 and 400),
  amount_kzt integer check (amount_kzt between 1 and 10000000),
  is_active boolean not null default false,
  sort smallint not null default 0,
  updated_at timestamptz not null default now(),
  check (not is_active or amount_kzt is not null)
);
create trigger plans_touch before update on public.plans
  for each row execute function private.touch_updated_at();
create table public.plan_translations (
  plan_id uuid not null references public.plans (id) on delete cascade,
  locale public.app_locale not null,
  name text not null check (char_length(name) between 1 and 60),
  primary key (plan_id, locale)
);
-- Starting prices of ADR-0004; the year is still the owner's decision, so it has no price.
insert into public.plans (code, duration_days, amount_kzt, sort) values
  ('pass_15d', 15, 990, 1), ('pass_1m', 30, 1990, 2), ('pass_1y', 365, null, 3);
insert into public.plan_translations (plan_id, locale, name)
select p.id, l.locale, case p.code when 'pass_15d' then l.d15 when 'pass_1m' then l.m1 else l.y1 end
  from public.plans p
  cross join (values ('ru'::public.app_locale, '15 дней', '1 месяц', '1 год'), ('kk'::public.app_locale, '15 күн', '1 ай', '1 жыл')) as l (locale, d15, m1, y1);

create table public.billing_settings (
  id boolean primary key default true check (id),
  manual_enabled boolean not null default false,
  -- What the parent sees after ordering: payee, account, how to write the order number.
  manual_instructions text not null default '' check (char_length(manual_instructions) <= 2000),
  free_tests_per_day smallint not null default 3 check (free_tests_per_day between 0 and 100),
  updated_at timestamptz not null default now(),
  check (not manual_enabled or btrim(manual_instructions) <> '')
);
insert into public.billing_settings default values;
create trigger billing_settings_touch before update on public.billing_settings
  for each row execute function private.touch_updated_at();

create table public.orders (
  id uuid primary key default gen_random_uuid(),
  -- Short number for the parent and the bank transfer.
  number bigint generated always as identity (start with 1001) unique,
  -- set null: payment records outlive a deleted account, without personal data in them
  parent_id uuid references public.profiles (id) on delete set null,
  student_id uuid references public.profiles (id) on delete set null,
  plan_id uuid not null references public.plans (id) on delete restrict,
  duration_days integer not null,
  amount_kzt integer not null check (amount_kzt > 0),
  -- 'manual' (transfer confirmed by an admin) or the code of a payment provider
  method text not null check (method ~ '^[a-z0-9_]{2,40}$'),
  status public.payment_status not null default 'pending',
  provider_payment_id text,
  offer_version text not null,
  reference text check (char_length(reference) <= 200),
  problem text,
  refunded_kzt integer not null default 0 check (refunded_kzt between 0 and amount_kzt),
  created_at timestamptz not null default now(),
  paid_at timestamptz,
  closed_at timestamptz,
  unique (method, provider_payment_id)
);
create index orders_parent on public.orders (parent_id, created_at desc);
create index orders_status on public.orders (status, created_at desc);
-- A second click on «buy» returns the same order.
create unique index orders_one_pending on public.orders (parent_id, student_id, plan_id, method) where status = 'pending';

alter table public.entitlements add column order_id uuid unique references public.orders (id) on delete set null;

create table public.payment_events (
  id bigint generated always as identity primary key,
  provider text not null,
  event_id text not null check (char_length(event_id) between 1 and 200),
  order_id uuid references public.orders (id) on delete set null,
  status public.payment_status not null,
  amount_kzt integer,
  error text,
  received_at timestamptz not null default now(),
  unique (provider, event_id)
);

create table public.refunds (
  id uuid primary key default gen_random_uuid(),
  order_id uuid not null references public.orders (id) on delete cascade,
  reason text not null check (char_length(btrim(reason)) between 3 and 1000),
  status public.refund_status not null default 'requested',
  amount_kzt integer check (amount_kzt > 0),
  note text check (char_length(note) <= 500),
  created_at timestamptz not null default now(),
  resolved_at timestamptz,
  check ((status = 'approved') = (amount_kzt is not null)),
  check ((status = 'requested') = (resolved_at is null))
);
create unique index refunds_one_open on public.refunds (order_id) where status = 'requested';

create table public.entitlement_reminders (
  entitlement_id uuid not null references public.entitlements (id) on delete cascade,
  kind text not null check (kind in ('soon', 'last_day')),
  sent_at timestamptz not null default now(),
  primary key (entitlement_id, kind)
);

-- ---------------------------------------------------------------------------------------------
-- Private steps
-- ---------------------------------------------------------------------------------------------
create function private.require_admin()
returns void language plpgsql stable security definer set search_path = ''
as $$
begin
  if not (private.is_admin() and private.has_aal2()) then
    raise exception 'admin with a second factor required' using errcode = 'insufficient_privilege';
  end if;
end $$;

/** Marks a locked pending order as paid and opens the pass after any active one. */
create function private.complete_order(p_order uuid, p_actor uuid)
returns uuid language plpgsql security definer set search_path = ''
as $$
declare
  o public.orders;
  v_start timestamptz;
  v_id uuid;
begin
  select * into o from public.orders where id = p_order for update;
  if o.status = 'succeeded' then
    return (select id from public.entitlements where order_id = p_order);
  end if;
  -- One student at a time, so two payments cannot open overlapping passes.
  perform pg_advisory_xact_lock(hashtextextended(o.student_id::text, 0));
  update public.orders set status = 'succeeded', paid_at = now(), problem = null where id = p_order;
  if o.student_id is null then
    update public.orders set problem = 'student_deleted' where id = p_order;
    return null;
  end if;
  select greatest(now(), coalesce(max(ends_at), now())) into v_start
    from public.entitlements where student_id = o.student_id and revoked_at is null and ends_at > now();
  insert into public.entitlements (student_id, starts_at, ends_at, source, order_id, reason)
  values (o.student_id, v_start, v_start + make_interval(days => o.duration_days), 'order', p_order, 'order ' || o.number)
  returning id into v_id;
  perform public.write_audit(p_actor, 'order.paid', 'order', p_order::text,
    jsonb_build_object('number', o.number, 'amount', o.amount_kzt, 'method', o.method, 'entitlement', v_id));
  return v_id;
end $$;

/** Closes the pass of a refunded order; passes queued after it move forward, without a gap. */
create function private.revoke_order_pass(p_order uuid)
returns void language plpgsql security definer set search_path = ''
as $$
declare
  e public.entitlements;
  v_unused interval;
begin
  select * into e from public.entitlements where order_id = p_order and revoked_at is null for update;
  if e.id is null then return; end if;
  update public.entitlements set revoked_at = now() where id = e.id;
  v_unused := e.ends_at - greatest(now(), e.starts_at);
  if v_unused > interval '0' then
    update public.entitlements set starts_at = starts_at - v_unused, ends_at = ends_at - v_unused
     where student_id = e.student_id and revoked_at is null and starts_at >= e.ends_at;
  end if;
end $$;
revoke all on function private.require_admin() from public;
revoke all on function private.complete_order(uuid, uuid) from public;
revoke all on function private.revoke_order_pass(uuid) from public;

-- ---------------------------------------------------------------------------------------------
-- Parent
-- ---------------------------------------------------------------------------------------------
/** Version of the current offer, or null: a draft text cannot be a contract. */
create function public.current_offer_version()
returns text language sql stable security definer set search_path = ''
as $$
  select version from (
    select version, is_draft from public.legal_documents
     where type = 'offer' and published_at <= now() order by published_at desc limit 1
  ) d where not is_draft
$$;

/** Service-only: the server passes the parent after its own check; everything is re-checked here. */
create function public.create_order(p_parent uuid, p_student uuid, p_plan uuid, p_method text, p_offer_version text, p_ip_hash text default null)
returns public.orders language plpgsql security definer set search_path = ''
as $$
declare
  v_plan public.plans;
  o public.orders;
begin
  if not exists (select 1 from public.parent_student_links
                  where parent_id = p_parent and student_id = p_student and status = 'active') then
    raise exception 'not a child of this parent' using errcode = 'insufficient_privilege';
  end if;
  if p_offer_version is distinct from public.current_offer_version() or p_offer_version is null then
    raise exception 'the current offer must be accepted' using errcode = 'check_violation';
  end if;
  select * into v_plan from public.plans where id = p_plan and is_active;
  if v_plan.id is null then
    raise exception 'plan is not on sale' using errcode = 'no_data_found';
  end if;
  if p_method = 'manual' and not (select manual_enabled from public.billing_settings) then
    raise exception 'manual payment is off' using errcode = 'check_violation';
  end if;
  select * into o from public.orders
   where parent_id = p_parent and student_id = p_student and plan_id = p_plan and method = p_method and status = 'pending'
     for update;
  if o.id is not null then
    if o.amount_kzt = v_plan.amount_kzt and o.duration_days = v_plan.duration_days then return o; end if;
    -- The price has changed since: the old order is closed, the new one has the new price.
    update public.orders set status = 'canceled', closed_at = now() where id = o.id;
  end if;
  insert into public.consents (subject_profile_id, given_by_profile_id, type, document_version, ip_hash)
  values (p_parent, p_parent, 'offer', p_offer_version, p_ip_hash);
  insert into public.orders (parent_id, student_id, plan_id, duration_days, amount_kzt, method, offer_version)
  values (p_parent, p_student, p_plan, v_plan.duration_days, v_plan.amount_kzt, p_method, p_offer_version)
  returning * into o;
  return o;
end $$;

create function public.cancel_order(p_order uuid)
returns void language plpgsql security definer set search_path = ''
as $$
begin
  update public.orders set status = 'canceled', closed_at = now()
   where id = p_order and status = 'pending'
     and (parent_id = auth.uid() or (private.is_admin() and private.has_aal2()));
  if not found then
    raise exception 'no pending order' using errcode = 'no_data_found';
  end if;
  perform public.write_audit(auth.uid(), 'order.canceled', 'order', p_order::text, '{}');
end $$;

create function public.request_refund(p_order uuid, p_reason text)
returns uuid language plpgsql security definer set search_path = ''
as $$
declare
  v_id uuid;
begin
  if not exists (select 1 from public.orders where id = p_order and parent_id = auth.uid() and status = 'succeeded') then
    raise exception 'no paid order' using errcode = 'no_data_found';
  end if;
  insert into public.refunds (order_id, reason) values (p_order, btrim(p_reason)) returning id into v_id;
  return v_id;
end $$;

-- ---------------------------------------------------------------------------------------------
-- Admin
-- ---------------------------------------------------------------------------------------------
create function public.confirm_manual_order(p_order uuid, p_reference text)
returns uuid language plpgsql security definer set search_path = ''
as $$
declare
  o public.orders;
begin
  perform private.require_admin();
  if char_length(btrim(coalesce(p_reference, ''))) < 3 then
    raise exception 'payment reference is required' using errcode = 'check_violation';
  end if;
  select * into o from public.orders where id = p_order for update;
  if o.id is null or o.method <> 'manual' or o.status <> 'pending' then
    raise exception 'no pending manual order' using errcode = 'no_data_found';
  end if;
  update public.orders set reference = left(btrim(p_reference), 200) where id = p_order;
  return private.complete_order(p_order, auth.uid());
end $$;

/** Approving closes the pass. The money itself is returned by the admin at the bank or provider. */
create function public.resolve_refund(p_refund uuid, p_approve boolean, p_amount integer, p_note text)
returns void language plpgsql security definer set search_path = ''
as $$
declare
  r public.refunds;
  o public.orders;
begin
  perform private.require_admin();
  select * into r from public.refunds where id = p_refund and status = 'requested' for update;
  if r.id is null then
    raise exception 'no open refund request' using errcode = 'no_data_found';
  end if;
  select * into o from public.orders where id = r.order_id for update;
  if not p_approve then
    update public.refunds set status = 'rejected', note = left(btrim(p_note), 500), resolved_at = now() where id = p_refund;
  else
    if p_amount is null or p_amount not between 1 and o.amount_kzt or o.status <> 'succeeded' then
      raise exception 'wrong refund amount' using errcode = 'check_violation';
    end if;
    update public.refunds set status = 'approved', amount_kzt = p_amount, note = left(btrim(p_note), 500), resolved_at = now() where id = p_refund;
    update public.orders set refunded_kzt = p_amount, closed_at = now(),
           status = case when p_amount = amount_kzt then 'refunded' else 'partially_refunded' end::public.payment_status
     where id = o.id;
    perform private.revoke_order_pass(o.id);
  end if;
  perform public.write_audit(auth.uid(), 'refund.' || case when p_approve then 'approved' else 'rejected' end, 'order', o.id::text,
    jsonb_build_object('refund', p_refund, 'amount', p_amount));
end $$;

create function public.save_plan(p_plan uuid, p_amount integer, p_active boolean)
returns void language plpgsql security definer set search_path = ''
as $$
begin
  perform private.require_admin();
  update public.plans set amount_kzt = p_amount, is_active = p_active where id = p_plan;
  if not found then raise exception 'no plan' using errcode = 'no_data_found'; end if;
  perform public.write_audit(auth.uid(), 'plan.saved', 'plan', p_plan::text, jsonb_build_object('amount', p_amount, 'active', p_active));
end $$;

create function public.save_billing_settings(p_manual boolean, p_instructions text, p_free_tests integer)
returns void language plpgsql security definer set search_path = ''
as $$
begin
  perform private.require_admin();
  update public.billing_settings set manual_enabled = p_manual, manual_instructions = btrim(p_instructions), free_tests_per_day = p_free_tests where id;
  perform public.write_audit(auth.uid(), 'billing.settings', 'billing_settings', null, jsonb_build_object('manual', p_manual, 'freeTests', p_free_tests));
end $$;

/** Publishes a lawyer's text as a new version. Published versions are never edited: people agreed to them. */
create function public.publish_legal_document(p_type public.legal_document_type, p_version text, p_ru_title text, p_ru_body text, p_kk_title text default null, p_kk_body text default null)
returns void language plpgsql security definer set search_path = ''
as $$
begin
  perform private.require_admin();
  if btrim(coalesce(p_ru_title, '')) = '' or char_length(btrim(coalesce(p_ru_body, ''))) < 50 then
    raise exception 'title and full text are required' using errcode = 'check_violation';
  end if;
  insert into public.legal_documents (type, version, locale, title, body, is_draft, published_at)
  values (p_type, p_version, 'ru', btrim(p_ru_title), btrim(p_ru_body), false, now());
  if btrim(coalesce(p_kk_body, '')) <> '' and btrim(coalesce(p_kk_title, '')) <> '' then
    insert into public.legal_documents (type, version, locale, title, body, is_draft, published_at)
    values (p_type, p_version, 'kk', btrim(p_kk_title), btrim(p_kk_body), false, now());
  end if;
  perform public.write_audit(auth.uid(), 'legal.published', 'legal_document', p_type::text, jsonb_build_object('version', p_version));
end $$;

-- ---------------------------------------------------------------------------------------------
-- Provider (service role, after the adapter has verified the signature)
-- ---------------------------------------------------------------------------------------------
/** Remembers the provider's payment id of a new order (needed for reconciliation). */
create function public.attach_provider_payment(p_order uuid, p_payment text)
returns void language sql security definer set search_path = ''
as $$ update public.orders set provider_payment_id = p_payment where id = p_order and status = 'pending' $$;

/**
 * Applies a verified event exactly once. Returns 'applied', 'duplicate', 'ignored' or 'mismatch'.
 * A late failure never closes a paid order; a success after a failure still opens the pass,
 * because the money has arrived.
 */
create function public.apply_payment_event(p_provider text, p_event_id text, p_order uuid, p_payment text, p_status public.payment_status, p_amount integer)
returns text language plpgsql security definer set search_path = ''
as $$
declare
  o public.orders;
  v_event bigint;
begin
  select * into o from public.orders where id = p_order and method = p_provider for update;
  insert into public.payment_events (provider, event_id, order_id, status, amount_kzt)
  values (p_provider, p_event_id, o.id, p_status, p_amount) on conflict (provider, event_id) do nothing returning id into v_event;
  if v_event is null then return 'duplicate'; end if;
  if o.id is null then
    update public.payment_events set error = 'unknown_order' where id = v_event;
    return 'ignored';
  end if;
  if p_status = 'succeeded' then
    if o.status not in ('pending', 'failed', 'canceled') then return 'ignored'; end if;
    if p_amount is distinct from o.amount_kzt or (o.provider_payment_id is not null and o.provider_payment_id <> p_payment) then
      update public.payment_events set error = 'mismatch' where id = v_event;
      update public.orders set status = 'failed', problem = 'amount_mismatch' where id = o.id;
      return 'mismatch';
    end if;
    update public.orders set provider_payment_id = p_payment, status = 'pending', closed_at = null where id = o.id;
    perform private.complete_order(o.id, null);
    return 'applied';
  elsif p_status in ('failed', 'canceled') then
    if o.status <> 'pending' then return 'ignored'; end if;
    update public.orders set status = p_status, closed_at = now() where id = o.id;
    return 'applied';
  elsif p_status in ('refunded', 'partially_refunded') then
    if o.status not in ('succeeded') or p_amount is null or p_amount not between 1 and o.amount_kzt then
      update public.payment_events set error = 'refund_ignored' where id = v_event;
      return 'ignored';
    end if;
    update public.orders set refunded_kzt = p_amount, closed_at = now(),
           status = case when p_amount = amount_kzt then 'refunded' else 'partially_refunded' end::public.payment_status where id = o.id;
    update public.refunds set status = 'approved', amount_kzt = p_amount, resolved_at = now() where order_id = o.id and status = 'requested';
    perform private.revoke_order_pass(o.id);
    return 'applied';
  end if;
  return 'ignored';
end $$;

/** Passes ending in three days or today that have no reminder yet and no continuation. */
create function public.due_pass_reminders()
returns table (entitlement_id uuid, student_id uuid, kind text)
language sql stable security definer set search_path = ''
as $$
  with e as (
    select x.id, x.student_id,
           (x.ends_at at time zone 'Asia/Almaty')::date - (now() at time zone 'Asia/Almaty')::date as days
      from public.entitlements x
     where x.revoked_at is null and x.ends_at > now() and x.starts_at <= now()
       and not exists (select 1 from public.entitlements n where n.student_id = x.student_id and n.revoked_at is null and n.ends_at > x.ends_at)
  ), k as (
    select id, e.student_id, case when days <= 0 then 'last_day' when days <= 3 then 'soon' end as kind from e
  )
  select k.id, k.student_id, k.kind from k
   where k.kind is not null
     and not exists (select 1 from public.entitlement_reminders r where r.entitlement_id = k.id and r.kind = k.kind)
$$;

revoke all on function public.current_offer_version() from public;
revoke all on function public.create_order(uuid, uuid, uuid, text, text, text) from public, anon, authenticated;
revoke all on function public.cancel_order(uuid) from public, anon;
revoke all on function public.request_refund(uuid, text) from public, anon;
revoke all on function public.confirm_manual_order(uuid, text) from public, anon;
revoke all on function public.resolve_refund(uuid, boolean, integer, text) from public, anon;
revoke all on function public.save_plan(uuid, integer, boolean) from public, anon;
revoke all on function public.save_billing_settings(boolean, text, integer) from public, anon;
revoke all on function public.publish_legal_document(public.legal_document_type, text, text, text, text, text) from public, anon;
revoke all on function public.attach_provider_payment(uuid, text) from public, anon, authenticated;
revoke all on function public.apply_payment_event(text, text, uuid, text, public.payment_status, integer) from public, anon, authenticated;
revoke all on function public.due_pass_reminders() from public, anon, authenticated;
grant execute on function public.current_offer_version() to anon, authenticated, service_role;
grant execute on function public.create_order(uuid, uuid, uuid, text, text, text) to service_role;
grant execute on function public.attach_provider_payment(uuid, text) to service_role;
grant execute on function public.apply_payment_event(text, text, uuid, text, public.payment_status, integer) to service_role;
grant execute on function public.due_pass_reminders() to service_role;
grant execute on function public.cancel_order(uuid) to authenticated;
grant execute on function public.request_refund(uuid, text) to authenticated;
grant execute on function public.confirm_manual_order(uuid, text) to authenticated;
grant execute on function public.resolve_refund(uuid, boolean, integer, text) to authenticated;
grant execute on function public.save_plan(uuid, integer, boolean) to authenticated;
grant execute on function public.save_billing_settings(boolean, text, integer) to authenticated;
grant execute on function public.publish_legal_document(public.legal_document_type, text, text, text, text, text) to authenticated;

-- ---------------------------------------------------------------------------------------------
-- Grants and row level security: clients only read, all writes go through the functions above
-- ---------------------------------------------------------------------------------------------
revoke all on public.plans, public.plan_translations, public.billing_settings, public.orders,
  public.payment_events, public.refunds, public.entitlement_reminders from anon, authenticated;
grant select on public.plans, public.plan_translations to anon, authenticated;
grant select on public.billing_settings, public.orders, public.refunds, public.payment_events to authenticated;

alter table public.plans enable row level security;
alter table public.plan_translations enable row level security;
alter table public.billing_settings enable row level security;
alter table public.orders enable row level security;
alter table public.payment_events enable row level security;
alter table public.refunds enable row level security;
alter table public.entitlement_reminders enable row level security;

create policy plans_read on public.plans for select to anon, authenticated using (is_active);
create policy plans_admin_read on public.plans for select to authenticated using (private.is_admin());
-- A parent's own order keeps its plan name after the plan leaves the sale.
create policy plan_translations_read on public.plan_translations for select to anon, authenticated using (true);
create policy billing_settings_admin on public.billing_settings for select to authenticated using (private.is_admin());
create policy orders_read on public.orders for select to authenticated
  using (parent_id = (select auth.uid()) or private.is_admin());
create policy payment_events_admin on public.payment_events for select to authenticated using (private.is_admin());
create policy refunds_read on public.refunds for select to authenticated
  using (private.is_admin() or exists (select 1 from public.orders o where o.id = order_id and o.parent_id = (select auth.uid())));
