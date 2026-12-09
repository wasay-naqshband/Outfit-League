-- Explore: hide non-fashion items and keep Minimal genuinely minimal.
-- Mirrors NON_WEARABLE / classifyStyle in scripts/catalog-classify.cjs.
update public.explore_outfits set published = false
where published and (name || ' ' || tags) ~* '\y(mystery (bag|box)|blind (bag|box)|figurines?|collectibles?|take back bag|plush|toys?|dog (sweater|coat)|key ?chains?|stickers?|posters?|mailer)\y';

update public.explore_outfits set style = 'Streetwear'
where style = 'Minimal' and (
  name ~* '\y(leather|suede)\y.*\y(jackets?|bombers?|anorak|coats?|parka|vest|pants|trousers?|shorts|overshirt|skirt)\y'
  or name ~* '\y(jackets?|bombers?|anorak|coats?|parka|vest|pants|trousers?|shorts|overshirt|skirt)\y.*\y(leather|suede)\y'
  or name ~* '\y(biker|rider|moto|motorcycle) (leather )?jackets?\y|\ystudded\y|\yspiked\y');

update public.explore_outfits set style = 'Casual'
where style = 'Minimal' and name ~* '\y(plaid|flannel|tartan|buffalo check|gingham|bear|bunny|dog|cat|bird|skull|alien|dino(saur)?|monkey|shark)\y';

-- 0039 replaced the feed rules from 0035 (garment tabs exact, no accessories in
-- Trending or style tabs without explicit evidence), letting bags leak into every tab.
-- Same signature as 0039: the 0035 rules plus price sort/range, all combined with AND.
create or replace function public.explore_page(
  search_text text default '', style_filter text default '',
  after_rank integer default -1, page_size integer default 12,
  price_sort text default '', min_price numeric default null,
  max_price numeric default null, page_offset integer default 0
) returns setof public.explore_outfits
language sql stable security invoker set search_path='' as $$
 select * from public.explore_outfits
 where published and rank > after_rank
   and (case
     when style_filter='' then trim(search_text)<>'' or category<>'Accessories'
     when style_filter in ('Tops','Shirts','Knitwear','Hoodies','Jackets','Denim','Bottoms','Dresses','Skirts','Shorts','Shoes','Accessories','Swimwear')
       then category=style_filter
     else style=style_filter and category<>'Accessories'
       or (style=style_filter and style_explicit)
     end)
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
notify pgrst, 'reload schema';
