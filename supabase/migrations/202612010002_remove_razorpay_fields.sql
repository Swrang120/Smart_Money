drop index if exists public.payment_requests_razorpay_payment_id_unique;
drop index if exists public.payment_requests_razorpay_order_id_unique;
alter table public.payment_requests
  drop column if exists razorpay_order_id,
  drop column if exists razorpay_payment_id;
