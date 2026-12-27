-- A lodge is identified by its QR/link rather than a public directory search.
-- The private Guest ID lookup and exact-lodge catalog remain available.
drop function if exists public.guest_find_lodges(text);
