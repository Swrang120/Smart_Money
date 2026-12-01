-- JaduPe Pay-in integration. Credentials stay in Supabase Edge Function secrets.
create table if not exists public.jadupe_payment_intents (
  txn_id text primary key,
  full_name text not null,
  email text not null,
  mobile text not null,
  referral_id text not null,
  package_name text not null,
  amount numeric(12,2) not null,
  payment_link text not null,
  status text not null default 'initiated',
  payment_request_id integer null references public.payment_requests(id) on delete set null,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);
alter table public.jadupe_payment_intents enable row level security;
revoke all on table public.jadupe_payment_intents from anon, authenticated;
grant all on table public.jadupe_payment_intents to service_role;

alter table public.payment_requests
  add column if not exists jadupe_txn_id text;

create unique index if not exists payment_requests_jadupe_txn_id_unique
  on public.payment_requests (jadupe_txn_id)
  where jadupe_txn_id is not null;
