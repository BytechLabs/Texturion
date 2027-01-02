-- The website button was nearly black and sat bottom right on every website. Its colour and
-- its side are the business's own now. Null is what it always was.
alter table public.companies
  add column widget_color text,
  add column widget_side text,
  add constraint companies_widget_color_ck check (widget_color ~ '^#[0-9a-f]{6}$'),
  add constraint companies_widget_side_ck check (widget_side in ('left', 'right'));

comment on column public.companies.widget_color is
  'The website button''s colour, #rrggbb. Null is our own near black.';
comment on column public.companies.widget_side is
  'The corner the website button stands in. Null is the right one.';
