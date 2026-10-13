-- FIX 1.3: DB-level rate limit — max 5 support tickets per user per 24 hours
create or replace function enforce_ticket_rate_limit()
returns trigger language plpgsql security definer as $$
declare v_count int;
begin
  if NEW.user_id is not null then
    select count(*) into v_count from support_tickets
     where user_id = NEW.user_id and created_at >= now() - interval '24 hours';
    if v_count >= 5 then
      raise exception 'Too many support tickets submitted today. Please wait 24 hours.';
    end if;
  end if;
  return NEW;
end;
$$;

drop trigger if exists trg_ticket_rate_limit on support_tickets;
create trigger trg_ticket_rate_limit
  before insert on support_tickets
  for each row execute function enforce_ticket_rate_limit();
