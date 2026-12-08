-- Explore price sort and range filter.
-- price_value is the first number in price_label ("USD 1,185.00" -> 1185); null when there is none.
alter table public.explore_outfits add column if not exists price_value numeric
  generated always as (
    replace(substring(price_label from '[0-9][0-9,]*(?:\.[0-9]+)?'), ',', '')::numeric
  ) stored;

-- Same feed, plus optional price sort/range. Older app builds pass only the first four
-- arguments and get the old behaviour. Sorted pages use an offset; unpriced items go last.
drop function if exists public.explore_page(text,text,integer,integer);
create function public.explore_page(
  search_text text default '', style_filter text default '',
  after_rank integer default -1, page_size integer default 12,
  price_sort text default '', min_price numeric default null,
  max_price numeric default null, page_offset integer default 0
) returns setof public.explore_outfits
language sql stable security invoker set search_path='' as $$
 select * from public.explore_outfits
 where published and rank > after_rank
   and (style_filter='' or style=style_filter or category=style_filter)
   and (trim(search_text)='' or strpos(
     lower(name || ' ' || brand || ' ' || tags || ' ' || category),
     lower(left(trim(search_text),100))
   )>0)
   and (min_price is null or price_value >= min_price)
   and (max_price is null or price_value < max_price)
 order by
   case when price_sort='asc' then price_value end asc nulls last,
   case when price_sort='desc' then price_value end desc nulls last,
   rank
 limit greatest(1,least(page_size,40))
 offset greatest(0,least(page_offset,10000))
$$;
revoke all on function public.explore_page(text,text,integer,integer,text,numeric,numeric,integer) from public;
grant execute on function public.explore_page(text,text,integer,integer,text,numeric,numeric,integer) to anon,authenticated;
notify pgrst, 'reload schema';
