-- Billing: what is on sale, orders, manual confirmation, provider events, refunds, access.
begin;
select plan(44);

create function pg_temp.new_user(p_id uuid, p_email text) returns void language sql as $$
  insert into auth.users (id, instance_id, aud, role, email, encrypted_password,
                          raw_app_meta_data, raw_user_meta_data, created_at, updated_at)
  values (p_id, '00000000-0000-0000-0000-000000000000', 'authenticated', 'authenticated', p_email, '',
          '{"provider":"email"}', '{}', now(), now())
$$;
create function pg_temp.as_user(p_id uuid, p_aal text default 'aal2') returns void language sql as $$
  select set_config('role', 'authenticated', true),
         set_config('request.jwt.claims', json_build_object('sub', p_id, 'role', 'authenticated', 'aal', p_aal)::text, true)
$$;
create function pg_temp.reset() returns void language sql as $$
  select set_config('role', 'postgres', true), set_config('request.jwt.claims', '', true)
$$;
create function pg_temp.plan(p text) returns uuid language sql as $$ select id from public.plans where code = p $$;
create function pg_temp.buy(p_plan text, p_method text) returns public.orders language sql as $$
  select public.create_order('b1000000-0000-0000-0000-000000000001', 'b1000000-0000-0000-0000-000000000002', pg_temp.plan(p_plan), p_method, 'v1')
$$;

select pg_temp.new_user('b1000000-0000-0000-0000-000000000001', 'bp1@example.test');
select pg_temp.new_user('b1000000-0000-0000-0000-000000000002', 'bs1@student.invalid');
select public.register_student('b1000000-0000-0000-0000-000000000002', 'b1000000-0000-0000-0000-000000000001', 'bill.one', 8::smallint, 'Арман', 'dev-0');
select pg_temp.new_user('b1000000-0000-0000-0000-000000000003', 'bp2@example.test');
select pg_temp.new_user('b1000000-0000-0000-0000-000000000004', 'ba@example.test');
update public.profiles set role = 'admin' where id = 'b1000000-0000-0000-0000-000000000004';
-- Known starting point whatever the local database holds.
delete from public.legal_documents where type = 'offer';
update public.billing_settings set manual_enabled = false, manual_instructions = '';
update public.plans set is_active = false;
update public.plans set amount_kzt = null where code = 'pass_1y';

-- Nothing is on sale by default ----------------------------------------------------------------------
select pg_temp.as_user('b1000000-0000-0000-0000-000000000001', 'aal1');
select is((select count(*) from public.plans), 0::bigint, 'inactive plans are not visible');
select is((select count(*) from public.billing_settings), 0::bigint, 'settings are for admins');
select throws_ok($$ select public.save_plan(pg_temp.plan('pass_1m'), 1, true) $$, '42501', null, 'a parent cannot set prices');
select throws_ok($$ update public.orders set status = 'succeeded' $$, '42501', null, 'a parent cannot mark an order as paid');
select throws_ok($$ select public.create_order('b1000000-0000-0000-0000-000000000001', 'b1000000-0000-0000-0000-000000000002', gen_random_uuid(), 'manual', 'v1') $$, '42501', null, 'orders are created by the server');

select pg_temp.as_user('b1000000-0000-0000-0000-000000000004', 'aal1');
select throws_ok($$ select public.save_plan(gen_random_uuid(), 1990, true) $$, '42501', null, 'an admin needs a second factor');
select pg_temp.as_user('b1000000-0000-0000-0000-000000000004');
select throws_ok($$ select public.save_plan(pg_temp.plan('pass_1y'), null, true) $$, '23514', null, 'no sale without a price');
select lives_ok($$ select public.save_plan(pg_temp.plan('pass_1m'), 1990, true) $$, 'price and sale switched on');
select lives_ok($$ select public.save_plan(pg_temp.plan('pass_15d'), 990, true) $$, 'second plan');
select throws_ok($$ select public.save_billing_settings(true, ' ', 3) $$, '23514', null, 'transfers need instructions');
select lives_ok($$ select public.save_billing_settings(true, 'Счёт KZ00, в назначении — номер заказа', 3) $$, 'transfers are on');

-- Offer ------------------------------------------------------------------------------------------------
select pg_temp.reset();
insert into public.legal_documents (type, version, locale, title, body, is_draft, published_at) values ('offer', 'draft-1', 'ru', 'Черновик', 'т', true, now() - interval '1 hour');
select is(public.current_offer_version(), null, 'a draft offer is not a contract');
select throws_ok($$ select pg_temp.buy('pass_1m', 'manual') $$, '23514', null, 'no order without an offer');
select pg_temp.as_user('b1000000-0000-0000-0000-000000000004');
select throws_ok($$ select public.publish_legal_document('offer', 'v1', 'Оферта', 'коротко') $$, '23514', null, 'the full text is required');
select lives_ok($$ select public.publish_legal_document('offer', 'v1', 'Оферта', repeat('Текст юриста. ', 10)) $$, 'admin publishes the offer');
select throws_ok($$ select public.publish_legal_document('offer', 'v1', 'Оферта', repeat('Другой текст. ', 10)) $$, '23505', null, 'a published version is not replaced');

-- Orders -----------------------------------------------------------------------------------------------
select pg_temp.reset();
select is((pg_temp.buy('pass_1m', 'manual')).amount_kzt, 1990, 'the price comes from the plan');
select is((select count(*) from public.orders where parent_id = 'b1000000-0000-0000-0000-000000000001' and (pg_temp.buy('pass_1m', 'manual')).id = id), 1::bigint, 'a repeated click returns the same order');
select throws_ok($$ select public.create_order('b1000000-0000-0000-0000-000000000003', 'b1000000-0000-0000-0000-000000000002', pg_temp.plan('pass_1m'), 'manual', 'v1') $$, '42501', null, 'only for one''s own child');
select throws_ok($$ select pg_temp.buy('pass_1y', 'manual') $$, 'P0002', null, 'a plan off sale cannot be bought');
select is((select count(*) from public.consents where type = 'offer' and subject_profile_id = 'b1000000-0000-0000-0000-000000000001'), 1::bigint, 'acceptance of the offer is recorded');
select is(private.has_entitlement('b1000000-0000-0000-0000-000000000002'), false, 'an order opens nothing');
create temp table o1 as select id from public.orders where parent_id = 'b1000000-0000-0000-0000-000000000001' and status = 'pending';
grant select on o1 to authenticated;
select pg_temp.as_user('b1000000-0000-0000-0000-000000000003', 'aal1');
select is((select count(*) from public.orders), 0::bigint, 'another parent does not see the order');
select throws_ok($$ select public.cancel_order((select id from o1)) $$, 'P0002', null, 'nor cancels it');
select pg_temp.as_user('b1000000-0000-0000-0000-000000000001', 'aal1');
select is((select count(*) from public.orders), 1::bigint, 'the parent sees the order');
select throws_ok($$ select public.confirm_manual_order((select id from o1), 'я оплатил') $$, '42501', null, 'the parent cannot confirm the payment');
select pg_temp.as_user('b1000000-0000-0000-0000-000000000004');
select throws_ok($$ select public.confirm_manual_order((select id from o1), '') $$, '23514', null, 'a payment reference is required');
select lives_ok($$ select public.confirm_manual_order((select id from o1), 'выписка 15') $$, 'admin confirms the transfer');
select throws_ok($$ select public.confirm_manual_order((select id from o1), 'выписка 15') $$, 'P0002', null, 'once');
select pg_temp.reset();
select is((select round(extract(epoch from ends_at - starts_at) / 86400) from public.entitlements where order_id = (select id from o1)), 30::numeric, 'the pass is open for 30 days');

-- Provider events ----------------------------------------------------------------------------------------
create temp table o2 as select (pg_temp.buy('pass_15d', 'testpay')).id;
select is(public.apply_payment_event('testpay', 'e1', (select id from o2), 'p1', 'succeeded', 1), 'mismatch', 'a wrong amount opens nothing');
select is((select status::text || ':' || problem from public.orders where id = (select id from o2)), 'failed:amount_mismatch', 'and is visible to the admin');
select is(public.apply_payment_event('testpay', 'e2', (select id from o2), 'p1', 'succeeded', 990), 'applied', 'a verified payment opens the pass');
select is(public.apply_payment_event('testpay', 'e2', (select id from o2), 'p1', 'succeeded', 990), 'duplicate', 'a repeated event does nothing');
select is(public.apply_payment_event('testpay', 'e3', (select id from o2), 'p1', 'failed', 990), 'ignored', 'a late failure does not close a paid order');
select is(public.apply_payment_event('testpay', 'e4', gen_random_uuid(), 'p9', 'succeeded', 990), 'ignored', 'an unknown order is only logged');
select is((select a.starts_at = b.ends_at from public.entitlements a, public.entitlements b
            where a.order_id = (select id from o2) and b.order_id = (select id from o1)), true, 'the new pass continues the active one');

-- Refund ---------------------------------------------------------------------------------------------------
select pg_temp.as_user('b1000000-0000-0000-0000-000000000003', 'aal1');
select throws_ok($$ select public.request_refund((select id from o1), 'верните') $$, 'P0002', null, 'a refund only for one''s own order');
select pg_temp.as_user('b1000000-0000-0000-0000-000000000001', 'aal1');
select lives_ok($$ select public.request_refund((select id from o1), 'Ребёнок не пользуется') $$, 'the parent asks for a refund');
select pg_temp.as_user('b1000000-0000-0000-0000-000000000004');
select throws_ok($$ select public.resolve_refund((select id from public.refunds where status = 'requested' and order_id = (select id from o1)), true, 5000, '') $$, '23514', null, 'not more than was paid');
select lives_ok($$ select public.resolve_refund((select id from public.refunds where status = 'requested' and order_id = (select id from o1)), true, 1500, 'за неиспользованный срок') $$, 'partial refund');
select pg_temp.reset();
select is((select status::text from public.orders where id = (select id from o1)), 'partially_refunded', 'the order is closed');
select is((select starts_at <= now() and round(extract(epoch from ends_at - now()) / 86400) = 15 from public.entitlements where order_id = (select id from o2)), true, 'the queued pass moves forward');

-- Reminders ------------------------------------------------------------------------------------------------
update public.entitlements set ends_at = now() + interval '2 days', starts_at = now() - interval '13 days' where order_id = (select id from o2);
select is((select kind from public.due_pass_reminders() where student_id = 'b1000000-0000-0000-0000-000000000002'), 'soon', 'a reminder is due three days before the end');

select * from finish();
rollback;
