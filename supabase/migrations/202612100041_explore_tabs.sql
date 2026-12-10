-- Explore: more tabs (Old Money, Oversized / Baggy, Essentials, Gorpcore,
-- Smart Casual, Outerwear, Pants & Denim). Same signature and rules as 0040.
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
     when style_filter='Outerwear' then category='Jackets'
     when style_filter='Pants & Denim' then category in ('Bottoms','Denim')
     when style_filter='Oversized / Baggy' then category<>'Accessories'
       and name ~* '\y(oversized|baggy|boxy|relaxed|wide[- ]leg|slouchy|loose)\y'
     when style_filter='Essentials' then category in ('Tops','Shirts','Hoodies','Knitwear','Denim','Bottoms')
       and style in ('Minimal','Casual')
       and name ~* '\y(essentials?|basics?|classic|crew|tee|t-shirt|tank|hoodie|sweatshirt|jeans?)\y'
       and name !~* '\y(graphic|print|plaid|sequin|logo)\y'
     when style_filter='Gorpcore' then category<>'Accessories'
       and name ~* '\y(gore-?tex|ripstop|cargo|fleece jacket|puffer|windbreaker|shell|anorak|hik(e|ing)|trail|parka|utility)\y'
     when style_filter='Old Money' then category<>'Accessories' and style not in ('Y2K','Streetwear','Athleisure')
       and name ~* '\y(polo|oxford|cable[- ]knit|cashmere|linen|loafers?|blazer|trench|pleated trousers?|chinos?|merino|cardigan|rugby)\y'
     when style_filter='Smart Casual' then category<>'Accessories' and style in ('Casual','Minimal','Formal','Vintage')
       and name ~* '\y(blazer|chinos?|oxford|button[- ]down|polo|loafers?|trousers?|overshirt|derby)\y'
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
